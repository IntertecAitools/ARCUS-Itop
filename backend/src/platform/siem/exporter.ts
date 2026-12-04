import { currentTenant } from "../../core/request-context.js";
import type { Logger } from "../../itop/client.js";
import type { SignInAudit, SignInAuditEntry } from "../auth/sign-in-audit.js";
import { fromSignInEntry } from "./events.js";
import { toCef, toRfc5424, type FormatOptions, type SecurityEvent } from "./formats.js";
import { createSender, type LineSender, type SenderStats } from "./sender.js";
import type { SiemConfig, SiemDestination } from "./siem.config.js";

interface Route {
  dest: SiemDestination;
  sender: LineSender;
}

/**
 * Sends each security event to the deployment's SIEM (every event) and to
 * the SIEM of the tenant it belongs to (that tenant's events only).
 */
export class SiemExporter {
  private readonly deployment?: Route;
  private readonly tenants = new Map<string, Route>();
  private readonly options: FormatOptions;

  constructor(
    config: SiemConfig,
    log?: Logger,
    makeSender: (dest: SiemDestination) => LineSender = (dest) => createSender(dest, config.queueLimit, log),
  ) {
    this.options = {
      hostname: config.hostname,
      appName: config.appName,
      vendor: config.vendor,
      version: config.version,
      facility: config.facility,
      enterpriseId: config.enterpriseId,
    };
    if (config.deployment) this.deployment = { dest: config.deployment, sender: makeSender(config.deployment) };
    for (const [id, dest] of Object.entries(config.tenants)) this.tenants.set(id, { dest, sender: makeSender(dest) });
  }

  export(event: SecurityEvent): void {
    const routes = [this.deployment, event.tenant ? this.tenants.get(event.tenant) : undefined];
    for (const route of routes) {
      if (!route) continue;
      route.sender.send(route.dest.format === "cef" ? toCef(event, this.options) : toRfc5424(event, this.options));
    }
  }

  stats(): Record<string, SenderStats> {
    const out: Record<string, SenderStats> = {};
    if (this.deployment) out.deployment = this.deployment.sender.stats();
    for (const [id, route] of this.tenants) out[`tenant:${id}`] = route.sender.stats();
    return out;
  }

  async close(): Promise<void> {
    await Promise.all([this.deployment, ...this.tenants.values()].map((r) => r?.sender.close()));
  }
}

/**
 * The sign-in audit log, with every entry also handed to the SIEM export
 * once it is stored. The tenant is the one the request was for (none for a
 * platform operator or with tenancy off).
 */
export class ForwardingSignInAudit implements SignInAudit {
  constructor(
    private readonly inner: SignInAudit,
    private readonly exporter: SiemExporter,
    private readonly now: () => number = Date.now,
  ) {}

  async record(entry: Omit<SignInAuditEntry, "at">): Promise<void> {
    const at = this.now();
    const tenant = currentTenant()?.id;
    try {
      await this.inner.record(entry);
    } finally {
      // Exported even when the store failed: the SIEM is the copy that must not miss it.
      this.exporter.export(fromSignInEntry({ at, ...entry }, tenant));
    }
  }

  list(options: { limit: number; before?: number; login?: string }): Promise<SignInAuditEntry[]> {
    return this.inner.list(options);
  }

  ready(): Promise<void> {
    return this.inner.ready();
  }
}
