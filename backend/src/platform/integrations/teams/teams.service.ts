import { randomInt } from "node:crypto";

import { AppError } from "../../../core/errors.js";
import { RateLimiter } from "../../../core/rate-limiter.js";
import { runAs, runAsServiceAccount, runUnscoped, type Caller, type TenantScope } from "../../../core/request-context.js";
import type { ItopClient, Logger } from "../../../itop/client.js";
import { normalizeObjects } from "../../../itop/normalize.js";
import type { ApprovalsService } from "../../approvals/approvals.service.js";
import type { SignInAudit } from "../../auth/sign-in-audit.js";
import type { PortalService } from "../../portal/portal.service.js";
import { scopeOf } from "../../tenancy/resolve.js";
import type { TenantStore } from "../../tenancy/tenant.store.js";
import type { DocStore } from "../../../shared/doc-store.js";
import { CLIENT_PARTITION } from "../clients.js";
import { approvalCard, helpCard, raiseForm } from "./cards.js";
import type { BotConnector, OutgoingMessage, TeamsActivity } from "./connector.js";

const LINK = "teams_link";
const CODE = "teams_code";
const CODE_TTL_MS = 10 * 60_000;
/** Letters and digits that cannot be misread. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** A Teams user connected to a service desk account. */
export interface TeamsLink {
  /** The Entra tenant and object id of the Teams user. */
  aadTenantId: string;
  aadObjectId: string;
  teamsName: string;
  /** Our tenant ("" without tenancy) and account. */
  tenantId: string;
  userId: number;
  login: string;
  contactId: number;
  orgId: number;
  name: string;
  kind: Caller["kind"];
  linkedAt: string;
}

type LinkTarget = Omit<TeamsLink, "aadTenantId" | "aadObjectId" | "teamsName" | "linkedAt">;

interface PendingCode extends LinkTarget {
  expires: number;
}

/**
 * The Teams bot (FUN-09): approve or reject approvals, raise a request,
 * and connect a Teams user to their account. Connecting is started in the
 * service desk, signed in, which shows a short code the user then sends to
 * the bot: a code someone else sends cannot connect their Teams identity
 * to your account.
 *
 * Every action runs as the linked account's person, held to its tenant,
 * after checking the account is still enabled.
 */
export class TeamsService {
  private readonly codeAttempts = new RateLimiter(5, 10 * 60_000, Date.now, "teams-link-code");

  constructor(
    readonly appId: string,
    private readonly store: DocStore,
    private readonly connector: BotConnector,
    private readonly deps: {
      client: ItopClient;
      approvals: ApprovalsService;
      portal: PortalService;
      tenants: TenantStore;
      tenancyEnabled: boolean;
      audit: SignInAudit;
      productName: string;
      logger?: Logger;
      now?: () => number;
    },
  ) {}

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  // ── Linking, from the service desk ─────────────────────────────────────────

  /** A one-time code the signed-in user sends to the bot ("link <code>"). */
  async startLink(caller: Caller, tenantId: string): Promise<{ code: string; expiresAt: string }> {
    if (caller.userId <= 0) throw new AppError("forbidden", "Only a person's own account can be connected to Teams.");
    const code = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    const expires = this.now() + CODE_TTL_MS;
    const pending: PendingCode = {
      tenantId,
      userId: caller.userId,
      login: caller.login,
      contactId: caller.contactId,
      orgId: caller.orgId,
      name: caller.name,
      kind: caller.kind,
      expires,
    };
    await this.store.put(CLIENT_PARTITION, CODE, code, pending, caller.login);
    return { code, expiresAt: new Date(expires).toISOString() };
  }

  /** The Teams identities connected to an account. */
  async linksOf(tenantId: string, userId: number): Promise<TeamsLink[]> {
    return (await this.store.list<TeamsLink>(CLIENT_PARTITION, LINK))
      .map((d) => d.body)
      .filter((l) => l.tenantId === tenantId && l.userId === userId);
  }

  async unlinkUser(tenantId: string, userId: number): Promise<number> {
    const mine = await this.linksOf(tenantId, userId);
    for (const l of mine) await this.store.delete(CLIENT_PARTITION, LINK, `${l.aadTenantId}:${l.aadObjectId}`);
    return mine.length;
  }

  // ── Activities from Teams ──────────────────────────────────────────────────

  /** Handles one activity the Bot Framework delivered (already authenticated). */
  async handle(activity: TeamsActivity): Promise<void> {
    try {
      // Awaited here, so a failed reply anywhere inside lands in the catch.
      await this.dispatch(activity);
    } catch (error) {
      this.deps.logger?.error({ err: error, type: activity.type }, "Teams activity failed");
      await this.connector
        .reply(activity, { text: "Something went wrong on our side. Please try again in a moment." })
        .catch(() => undefined);
    }
  }

  private async dispatch(activity: TeamsActivity): Promise<void> {
    const reply = (message: OutgoingMessage) => this.connector.reply(activity, message);
    const say = (text: string) => reply({ text });
    {
      if (activity.type === "conversationUpdate") {
        const botAdded = activity.membersAdded?.some((m) => m.id === activity.recipient?.id);
        if (botAdded) await reply({ attachments: [helpCard(this.deps.productName)] });
        return;
      }
      if (activity.type !== "message") return;
      const aadObjectId = activity.from?.aadObjectId ?? "";
      const aadTenantId = activity.conversation?.tenantId ?? activity.channelData?.tenant?.id ?? "";
      if (!aadObjectId || !aadTenantId) return say("I can only work with members of a Microsoft Entra organisation.");

      const value = (activity.value ?? null) as Record<string, unknown> | null;
      const words = (activity.text ?? "").replace(/<at>.*?<\/at>/g, " ").trim();
      const [command = "", ...rest] = words.split(/\s+/);
      const verb = value && typeof value["action"] === "string" ? value["action"] : command.toLowerCase();

      if (verb === "link") return say(await this.completeLink(aadTenantId, aadObjectId, activity.from?.name ?? "", rest[0] ?? ""));
      if (verb === "help" || verb === "") return reply({ attachments: [helpCard(this.deps.productName)] });

      const link = (await this.store.get<TeamsLink>(CLIENT_PARTITION, LINK, `${aadTenantId}:${aadObjectId}`))?.body;
      if (!link) {
        return say("Your Teams account is not connected yet. In the service desk, open your profile, choose Microsoft Teams, and send me **link** followed by the code it shows.");
      }
      if (verb === "unlink") {
        await this.store.delete(CLIENT_PARTITION, LINK, `${aadTenantId}:${aadObjectId}`);
        return say("Disconnected. Send **link <code>** to connect again.");
      }
      const acting = await this.actingAs(link);
      if (!acting) return say("Your service desk account is disabled or no longer exists, so I cannot act for you.");
      const { caller, tenant } = acting;
      const as = <T>(fn: () => Promise<T>) => runAs(caller, () => runAsServiceAccount(fn), tenant);

      switch (verb) {
        case "approvals": {
          const { items } = await as(() => this.deps.approvals.list("pending"));
          if (items.length === 0) return say("Nothing is waiting for your approval.");
          return reply({
            text: `${items.length} request(s) waiting for your approval:`,
            attachments: items.slice(0, 10).map(approvalCard),
          });
        }
        case "approve":
        case "reject": {
          const id = Number(value?.["approvalId"]);
          if (!Number.isInteger(id) || id <= 0) return say("Which approval? Send **approvals** to see them.");
          const comment = typeof value?.["comment"] === "string" ? value["comment"] : "";
          try {
            const done = await as(() => this.deps.approvals.answer(id, verb === "approve" ? "approved" : "rejected", comment));
            return say(`${verb === "approve" ? "Approved" : "Rejected"}: ${done.request.ref} ${done.request.title}.`);
          } catch (error) {
            if (error instanceof AppError && error.status < 500) return say(error.message);
            throw error;
          }
        }
        case "new":
        case "raise": {
          const title = value ? String(value["title"] ?? "").trim() : rest.join(" ").trim();
          const description = value ? String(value["description"] ?? "").trim() : "";
          if (!value || !title || !description) return reply({ attachments: [raiseForm(title)] });
          const urgency = typeof value["urgency"] === "string" ? value["urgency"] : "4";
          try {
            const ticket = await as(() =>
              this.deps.portal.createRequest(caller, { title: title.slice(0, 200), description: description.slice(0, 4000), urgency }, "Microsoft Teams"),
            );
            return say(`Raised ${ticket.ref}: ${ticket.title}. You will hear about it by email as usual.`);
          } catch (error) {
            if (error instanceof AppError && error.status < 500) return say(error.message);
            throw error;
          }
        }
        default:
          return reply({ text: "I did not understand that.", attachments: [helpCard(this.deps.productName)] });
      }
    }
  }

  private async completeLink(aadTenantId: string, aadObjectId: string, teamsName: string, raw: string): Promise<string> {
    const who = `${aadTenantId}:${aadObjectId}`;
    if (!(await this.codeAttempts.allow(who))) return "Too many attempts. Wait a few minutes, then get a new code.";
    const code = raw.trim().toUpperCase();
    if (!/^[A-Z0-9]{8}$/.test(code)) return "Send **link** followed by the 8-character code from your profile in the service desk.";
    const pending = (await this.store.get<PendingCode>(CLIENT_PARTITION, CODE, code))?.body;
    if (!pending || pending.expires < this.now()) return "That code is not valid or has expired. Get a new one in the service desk.";
    await this.store.delete(CLIENT_PARTITION, CODE, code);
    const { expires: _expires, ...target } = pending;
    const link: TeamsLink = { ...target, aadTenantId, aadObjectId, teamsName: teamsName.slice(0, 200), linkedAt: new Date(this.now()).toISOString() };
    await this.store.put(CLIENT_PARTITION, LINK, who, link, pending.login);
    await this.codeAttempts.clear(who);
    await this.deps.audit.record({
      event: "teams_linked",
      login: pending.login,
      userId: pending.userId,
      method: "teams",
      detail: `Connected to Teams user ${teamsName.slice(0, 100)} (${aadObjectId})`,
    });
    return `Connected: you are ${pending.name} (${pending.login}). Send **approvals** or **new <title>**.`;
  }

  /** The account a link acts as, re-read: undefined once the account or its tenant is disabled. */
  private async actingAs(link: TeamsLink): Promise<{ caller: Caller; tenant?: TenantScope } | undefined> {
    let tenant: TenantScope | undefined;
    if (this.deps.tenancyEnabled) {
      const t = (await this.deps.tenants.list()).find((x) => x.id === link.tenantId);
      if (!t || t.status !== "active") return undefined;
      tenant = scopeOf(t);
    }
    const result = await runUnscoped(() =>
      this.deps.client.call(
        "core/get",
        { class: "User", key: `SELECT User WHERE id = ${Number(link.userId)}`, output_fields: "status,contactid" },
        { asService: true },
      ),
    );
    const user = normalizeObjects(result.objects)[0];
    if (!user || user.fields["status"] !== "enabled" || Number(user.fields["contactid"]) !== link.contactId) return undefined;
    const caller: Caller = {
      userId: link.userId,
      login: link.login,
      contactId: link.contactId,
      name: link.name,
      email: "",
      kind: link.kind,
      profiles: [],
      isAdmin: false,
      allowedOrgIds: [],
      orgId: link.orgId,
    };
    return { caller, ...(tenant ? { tenant } : {}) };
  }
}
