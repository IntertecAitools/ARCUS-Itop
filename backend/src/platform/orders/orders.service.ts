import { AppError, badRequest, notFound } from "../../core/errors.js";
import { currentCaller, runAsServiceAccount, runUnscoped } from "../../core/request-context.js";
import type { ItopClient, Logger } from "../../itop/client.js";
import { normalizeObjects } from "../../itop/normalize.js";
import { quoteString } from "../../itop/oql.js";
import type { Mailer } from "../auth/mailer.js";
import type { FeatureFlags } from "../feature-flags/feature-flags.js";
import { validateTenants, type Tenant, type TenantStore } from "../tenancy/tenant.store.js";
import type { DocStore } from "../../shared/doc-store.js";
import {
  dueReminder,
  formatDay,
  formatMoney,
  invoiceSchedule,
  termEnd,
  type Billing,
  type Order,
} from "./orders.js";

const ORDER_KIND = "order";

/** Issues and installs a licence; what the licence desk does, injected so orders work without it in tests. */
export interface LicenceIssuer {
  issue(input: {
    customer: string;
    orderRef: string;
    tenantId: string;
    edition: string;
    agents: number;
    termYears: number;
    validFrom: string;
    type: "subscription" | "evaluation";
    by: string;
  }): Promise<{ licenceId: string; expiresAt: string | null }>;
}

export interface OrderInput {
  customer: string;
  orderRef: string;
  tenant: { id: string; name?: string; domains: string[]; orgIds?: number[] };
  edition: string;
  agents: number;
  termYears: number;
  startDate: string;
  currency: string;
  totalMinor: number;
  billing: Billing;
  billingEmail: string;
}

export interface ReminderRun {
  dryRun: boolean;
  today: string;
  sent: { orderId: string; customer: string; days: number; to: string[] }[];
  failed: { orderId: string; error: string }[];
}

/**
 * Orders on the platform (SAS-03). One call turns an order into a customer:
 * the iTop organisation (unless the order names existing ones), the tenant,
 * the subscription licence, installed, and the invoice schedule. Then
 * renewal reminders go to the customer's billing contact at 90, 60 and 30
 * days before the end, with a copy to ORDERS_NOTIFY_EMAIL.
 *
 * Kept in the BFF's own database (platform row "", kind order). This is the
 * schedule an accounting system raises invoices from; it does not send
 * invoices or take payment.
 */
export class OrdersService {
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly deps: {
      store: DocStore;
      tenants: TenantStore;
      client: ItopClient;
      flags: FeatureFlags;
      tenancy: boolean;
      issuer?: LicenceIssuer;
      mailer?: Mailer;
      notifyEmail?: string;
      productName: string;
      logger?: Logger;
      now?: () => Date;
    },
  ) {}

  private today(): string {
    return formatDay(this.deps.now?.() ?? new Date());
  }

  async list(): Promise<Order[]> {
    return (await this.deps.store.list<Order>("", ORDER_KIND)).map((d) => d.body).reverse();
  }

  async get(id: string): Promise<Order> {
    const doc = await this.deps.store.get<Order>("", ORDER_KIND, id);
    if (!doc) throw notFound(`No order ${id}.`);
    return doc.body;
  }

  private async nextId(): Promise<string> {
    const year = this.today().slice(0, 4);
    const all = await this.deps.store.list<Order>("", ORDER_KIND, `ORD-${year}-`);
    const n = all.reduce((max, d) => Math.max(max, Number(d.key.slice(9)) || 0), 0) + 1;
    return `ORD-${year}-${String(n).padStart(4, "0")}`;
  }

  /** An organisation in iTop for a new customer, as the service account (the operator is on no tenant). */
  private async createOrganization(name: string): Promise<number> {
    return runUnscoped(() =>
      runAsServiceAccount(async () => {
        const found = normalizeObjects(
          (await this.deps.client.call("core/get", { class: "Organization", key: `SELECT Organization WHERE name = ${quoteString(name)}`, output_fields: "id" })).objects,
        );
        if (found.length) throw new AppError("conflict", `An organisation called "${name}" already exists; give its id in the order instead.`);
        const created = await this.deps.client.call("core/create", {
          class: "Organization",
          fields: { name, status: "active" },
          comment: "New customer (order)",
          output_fields: "id",
        });
        return normalizeObjects(created.objects)[0]!.id;
      }),
    );
  }

  async create(input: OrderInput): Promise<Order> {
    if (!this.deps.tenancy) throw new AppError("conflict", "Orders create tenants: turn TENANCY on first.");
    if (![1, 3, 5].includes(input.termYears)) throw badRequest("A subscription is for 1, 3 or 5 years.");
    const invoices = (() => {
      try {
        return invoiceSchedule(input.startDate, input.termYears, input.billing, input.totalMinor);
      } catch (err) {
        throw badRequest((err as Error).message);
      }
    })();
    const all = await this.deps.tenants.list();
    if (all.some((t) => t.id === input.tenant.id)) throw new AppError("conflict", `Tenant ${input.tenant.id} already exists.`);
    const by = currentCaller()?.login ?? "";
    // Checked before anything is written: the tenant as it would be saved.
    const draft: Tenant = {
      id: input.tenant.id,
      name: input.tenant.name || input.customer,
      status: "active",
      domains: input.tenant.domains.map((d) => d.toLowerCase()),
      orgIds: input.tenant.orgIds?.length ? input.tenant.orgIds : [999_999_999],
    };
    try {
      validateTenants([...all, draft]);
    } catch (err) {
      throw badRequest((err as Error).message);
    }
    const orgIds = input.tenant.orgIds?.length ? input.tenant.orgIds : [await this.createOrganization(draft.name)];
    const tenant: Tenant = { ...draft, orgIds };
    await this.deps.tenants.save(tenant);

    const id = await this.nextId();
    let licenceId: string | undefined;
    let licencePending: string | undefined;
    if (this.deps.issuer) {
      try {
        licenceId = (
          await this.deps.issuer.issue({
            customer: input.customer,
            orderRef: input.orderRef || id,
            tenantId: tenant.id,
            edition: input.edition,
            agents: input.agents,
            termYears: input.termYears,
            validFrom: input.startDate,
            type: "subscription",
            by,
          })
        ).licenceId;
      } catch (err) {
        // All or nothing: no licence, no tenant (the organisation stays, it may hold the customer's data already).
        await this.deps.tenants.remove(tenant.id).catch(() => undefined);
        throw badRequest(`The licence could not be issued: ${(err as Error).message}`);
      }
    } else {
      licencePending = "This server cannot issue licences (licensing off or no signer): issue it with the licence desk or CLI.";
    }
    const order: Order = {
      id,
      customer: input.customer,
      orderRef: input.orderRef,
      tenantId: tenant.id,
      edition: input.edition,
      agents: input.agents,
      termYears: input.termYears,
      startDate: input.startDate,
      endDate: termEnd(input.startDate, input.termYears),
      currency: input.currency,
      totalMinor: input.totalMinor,
      billing: input.billing,
      billingEmail: input.billingEmail,
      ...(licenceId ? { licenceId } : {}),
      ...(licencePending ? { licencePending } : {}),
      invoices,
      reminders: [],
      status: "active",
      createdAt: new Date().toISOString(),
      createdBy: by,
    };
    await this.deps.store.put("", ORDER_KIND, id, order, by);
    return order;
  }

  /** A renewal: a new order for the next term of the same tenant; the old one stops reminding. */
  async renew(id: string, input: { termYears: number; totalMinor: number; billing?: Billing; orderRef?: string; agents?: number; edition?: string }): Promise<Order> {
    const old = await this.get(id);
    if (old.status !== "active") throw new AppError("conflict", `Order ${id} is ${old.status}.`);
    if (![1, 3, 5].includes(input.termYears)) throw badRequest("A subscription is for 1, 3 or 5 years.");
    const by = currentCaller()?.login ?? "";
    const startDate = formatDay(new Date(Date.parse(`${old.endDate}T00:00:00Z`) + 86_400_000));
    const nextId = await this.nextId();
    const edition = input.edition ?? old.edition;
    const agents = input.agents ?? old.agents;
    let licenceId: string | undefined;
    let licencePending: string | undefined;
    if (this.deps.issuer) {
      licenceId = (
        await this.deps.issuer.issue({ customer: old.customer, orderRef: input.orderRef || nextId, tenantId: old.tenantId, edition, agents, termYears: input.termYears, validFrom: startDate, type: "subscription", by })
      ).licenceId;
    } else licencePending = "Issue the renewal licence with the licence desk or CLI.";
    const billing = input.billing ?? old.billing;
    const order: Order = {
      ...old,
      id: nextId,
      orderRef: input.orderRef ?? "",
      edition,
      agents,
      termYears: input.termYears,
      startDate,
      endDate: termEnd(startDate, input.termYears),
      totalMinor: input.totalMinor,
      billing,
      invoices: invoiceSchedule(startDate, input.termYears, billing, input.totalMinor),
      reminders: [],
      status: "active",
      createdAt: new Date().toISOString(),
      createdBy: by,
      ...(licenceId ? { licenceId } : { licenceId: undefined }),
      ...(licencePending ? { licencePending } : { licencePending: undefined }),
    };
    delete order.renewedBy;
    await this.deps.store.put("", ORDER_KIND, nextId, order, by);
    await this.deps.store.put("", ORDER_KIND, id, { ...old, status: "renewed", renewedBy: nextId }, by);
    return order;
  }

  /** Sends the renewal reminders due today. A dry run lists them and sends nothing. */
  async runReminders(dryRun: boolean): Promise<ReminderRun> {
    const today = this.today();
    const run: ReminderRun = { dryRun, today, sent: [], failed: [] };
    for (const order of await this.list()) {
      const days = dueReminder(order, today);
      if (days === undefined) continue;
      const to = [order.billingEmail, ...(this.deps.notifyEmail ? [this.deps.notifyEmail] : [])];
      if (!dryRun) {
        try {
          if (!this.deps.mailer) throw new Error("No mail server is configured.");
          const mail = reminderMail(order, days, this.deps.productName);
          for (const address of to) await this.deps.mailer.send({ ...mail, to: address });
          order.reminders.push({ days, sentAt: new Date().toISOString(), to });
          await this.deps.store.put("", ORDER_KIND, order.id, order, "renewal-reminders");
        } catch (err) {
          run.failed.push({ orderId: order.id, error: (err as Error).message });
          continue;
        }
      }
      run.sent.push({ orderId: order.id, customer: order.customer, days, to });
    }
    return run;
  }

  /** The daily check, when ORDERS_CHECK_HOURS is set and the order_to_cash flag is on. */
  start(intervalMs: number): void {
    if (!intervalMs || this.timer) return;
    this.timer = setInterval(() => {
      void (async () => {
        if (!(await this.deps.flags.isEnabled("order_to_cash", ""))) return;
        const run = await this.runReminders(false);
        if (run.sent.length || run.failed.length) this.deps.logger?.warn({ run }, "renewal reminders");
      })().catch((err: unknown) => this.deps.logger?.error({ err }, "renewal reminders failed"));
    }, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}

export function reminderMail(order: Order, days: number, product: string): { subject: string; text: string; html: string } {
  const subject = `${product}: your subscription ends on ${order.endDate} (${days} days)`;
  const lines = [
    `Hello,`,
    ``,
    `The ${product} subscription for ${order.customer} (order ${order.orderRef || order.id}) ends on ${order.endDate}, in ${days} days or less.`,
    `Edition ${order.edition}, ${order.agents} agents. Last term: ${formatMoney(order.totalMinor, order.currency)}.`,
    ``,
    `To renew, reply to this email or contact your account manager. If nothing is renewed, the service becomes read-only after the grace period.`,
  ];
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return { subject, text: lines.join("\n"), html: lines.map((l) => (l ? `<p>${esc(l)}</p>` : "")).join("") };
}
