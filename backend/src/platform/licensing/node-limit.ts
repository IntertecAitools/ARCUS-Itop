import { AppError } from "../../core/errors.js";
import type { LicenceService } from "./licence.service.js";
import { hardCap } from "./usage.service.js";

/** A node not heard from for this long no longer counts. */
export const NODE_WINDOW_MS = 30 * 86_400_000;

/**
 * Monitored nodes (LIC-08): the licence's `node_limit` is the number of
 * hosts or devices event management may watch. A node is an event's
 * `resource` (the host, device or service the alert is about); events
 * without one count as their `source`.
 *
 * Events from nodes already counted always pass. A new node beyond the
 * limit (plus the same overage allowance as the other limits) is refused
 * with LICENSING=enforce, and recorded once ("would refuse") with warn. A
 * licence with node_limit 0 sold no node add-on and is not limited.
 *
 * Counted per server process over a rolling 30 days; with several BFF
 * replicas each counts the nodes it receives events for (docs/licensing-go-live.md).
 */
export class NodeLimit {
  private readonly seen = new Map<string, Map<string, number>>();

  constructor(
    private readonly licensing: LicenceService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The nodes currently counted for `scope`. */
  count(scope: string): number {
    this.prune(scope);
    return this.seen.get(scope)?.size ?? 0;
  }

  private prune(scope: string): void {
    const nodes = this.seen.get(scope);
    if (!nodes) return;
    const cutoff = this.now().getTime() - NODE_WINDOW_MS;
    for (const [n, at] of nodes) if (at < cutoff) nodes.delete(n);
  }

  /**
   * Keeps the events whose node may be watched and counts the new ones.
   * Throws 403 LICENCE_LIMIT when every event is from a refused node.
   */
  async admit<E extends { source: string; resource?: string }>(scope: string | null, events: E[]): Promise<{ events: E[]; refusedNodes: string[] }> {
    if (scope === null) return { events, refusedNodes: [] };
    const status = await this.licensing.statusOf(scope);
    const limit = status.licence?.entitlements.node_limit ?? 0;
    const nodes = this.seen.get(scope) ?? new Map<string, number>();
    this.seen.set(scope, nodes);
    this.prune(scope);
    const at = this.now().getTime();
    const cap = limit > 0 ? hardCap(limit) : Infinity;
    const refused = new Set<string>();
    const kept: E[] = [];
    for (const e of events) {
      const node = (e.resource ?? e.source).trim().toLowerCase();
      if (nodes.has(node) || nodes.size < cap) {
        nodes.set(node, at);
        kept.push(e);
        continue;
      }
      if (this.licensing.mode !== "enforce") {
        await this.licensing.recordOnce(scope, "would_refuse", `node:${node}`, `Events from monitored node ${node} although ${nodes.size} of ${limit} nodes are in use.`, null);
        nodes.set(node, at);
        kept.push(e);
        continue;
      }
      if (!refused.has(node)) {
        refused.add(node);
        await this.licensing.recordOnce(scope, "refused", `node:${node}`, `Refused events from monitored node ${node}: the licence allows ${limit} nodes.`, null);
      }
    }
    if (kept.length === 0 && refused.size > 0) {
      throw new AppError("LICENCE_LIMIT", `The monitored node limit is reached (${limit} nodes). Events from new nodes are refused until the licence allows more.`, {
        details: { metric: "nodes", used: nodes.size, limit, refused: [...refused] },
      });
    }
    return { events: kept, refusedNodes: [...refused] };
  }
}
