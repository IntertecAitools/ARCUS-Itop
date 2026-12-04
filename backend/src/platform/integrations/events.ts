import { runAsServiceAccount, runUnscoped } from "../../core/request-context.js";
import type { Logger } from "../../itop/client.js";
import type { ObjectsService } from "../objects/objects.service.js";
import type { TenantResolver } from "../tenancy/resolve.js";
import type { WriteEvent } from "../tenancy/scoped-client.js";
import type { CmdbSchema } from "../../schema/load.js";
import { resourceOfClass } from "./resources.js";
import type { WebhookService } from "./webhooks.js";

type Action = "created" | "updated" | "status_changed";

interface Pending {
  className: string;
  id: number;
  actions: Set<Action>;
  stimulus?: string;
}

/**
 * Turns the writes the BFF makes (any screen, the portal, the mailbox, the
 * public API) into webhook events. Writes to one record within `delayMs`
 * are coalesced: a new ticket the assignment rules then route is one
 * `created`, not a `created` and an `updated`.
 *
 * Only changes made through the service desk are seen; work the system of
 * record does by itself (time-outs, its own jobs) is not.
 */
export class EventSource {
  private readonly pending = new Map<string, Pending>();
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly schema: CmdbSchema,
    private readonly objects: ObjectsService,
    private readonly tenancy: TenantResolver,
    private readonly webhooks: WebhookService,
    private readonly delayMs: number,
    private readonly logger?: Logger,
  ) {}

  onWrite(event: WriteEvent): void {
    if (!this.schema.get(event.className)) return;
    const resource = resourceOfClass(this.schema.lineage(event.className));
    if (!resource?.event) return;
    const key = `${event.className}:${event.id}`;
    const entry = this.pending.get(key) ?? { className: event.className, id: event.id, actions: new Set<Action>() };
    if (event.verb === "core/create") entry.actions.add("created");
    else if (event.verb === "core/apply_stimulus") {
      entry.actions.add("status_changed");
      if (event.stimulus) entry.stimulus = event.stimulus;
    } else entry.actions.add("updated");
    this.pending.set(key, entry);
    if (this.delayMs > 0 && !this.timer) {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        void this.flush().catch((error: unknown) => this.logger?.error({ err: error }, "Webhook events failed"));
      }, this.delayMs);
      this.timer.unref();
    }
  }

  /** Emits everything pending. Called by the timer; tests call it directly. */
  async flush(): Promise<void> {
    const batch = [...this.pending.values()];
    this.pending.clear();
    for (const entry of batch) {
      await this.emitOne(entry).catch((error: unknown) =>
        this.logger?.error({ err: error, className: entry.className, id: entry.id }, "Webhook event could not be built"),
      );
    }
  }

  private async emitOne(entry: Pending): Promise<void> {
    const resource = resourceOfClass(this.schema.lineage(entry.className))!;
    // Read as the platform: the event goes to the record's own tenant,
    // whoever made the change.
    const object = await runUnscoped(() => runAsServiceAccount(() => this.objects.get(entry.className, entry.id)));
    let tenantId = "";
    if (this.tenancy.enabled) {
      const orgId = Number(object.fields["org_id"] ?? 0);
      const tenant = orgId > 0 ? await this.tenancy.tenantOfOrg(orgId) : undefined;
      if (!tenant) return;
      tenantId = tenant.id;
    }
    // A record made and changed at once is only "created".
    const actions: Action[] = entry.actions.has("created")
      ? ["created"]
      : (["updated", "status_changed"] as Action[]).filter((a) => entry.actions.has(a));
    for (const action of actions) {
      await this.webhooks.emit(tenantId, `${resource.event}.${action}`, {
        resource: resource.path,
        id: object.id,
        type: object.class,
        label: object.label,
        ...(action === "status_changed" && entry.stimulus ? { action: entry.stimulus } : {}),
        fields: object.fields,
      });
    }
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}
