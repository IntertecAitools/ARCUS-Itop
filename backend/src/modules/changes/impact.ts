import { span } from "./calendar.js";
import type { CalendarChange, ImpactClash, ImpactReach, NamedRef } from "./changes.types.js";

/** iTop classes the impact view lists on their own. */
export const APPLICATION_CLASS = "ApplicationSolution";
export const BUSINESS_PROCESS_CLASS = "BusinessProcess";

export interface ReachInput {
  cis: number;
  affected: number;
  services: number;
  applications: number;
  businessProcesses: number;
  customers: number;
}

/**
 * The answer to the risk question "If it goes wrong, what is affected?" that
 * the real impact points to. The option ids are those of the default risk
 * model (risk.ts); an administrator who renamed them simply gets no hint.
 *
 * - a business process, or two customers or more: the whole business or customers;
 * - two services or applications or more: several services;
 * - one service or application: one business service;
 * - otherwise (CIs only, no service): one team or a single CI.
 */
export function reachOf(n: ReachInput): { reach: ImpactReach; reason: string } {
  const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
  const offerings = n.services + n.applications;
  if (n.businessProcesses > 0 || n.customers >= 2) {
    const parts = [
      n.businessProcesses > 0 ? plural(n.businessProcesses, "business process", "business processes") : "",
      n.customers > 0 ? plural(n.customers, "customer") : "",
    ].filter(Boolean);
    return { reach: "business", reason: `It reaches ${parts.join(" and ")}.` };
  }
  if (offerings >= 2) {
    return { reach: "several", reason: `It reaches ${plural(offerings, "service or application", "services or applications")}.` };
  }
  if (offerings === 1) {
    return {
      reach: "one-service",
      reason: n.customers === 1 ? "It reaches one service, used by one customer." : "It reaches one service.",
    };
  }
  return {
    reach: "one-team",
    reason:
      n.affected > 0
        ? `It reaches ${plural(n.affected, "other CI")}, but no service.`
        : n.cis > 0
          ? "Nothing else depends on its CIs."
          : "It has no CIs yet.",
  };
}

/**
 * The other changes in the calendar that clash with `self`: the calendar's
 * own clashes (same CI or same service, overlapping in time) plus changes
 * that work, at an overlapping time, on a CI this change affects.
 *
 * `items` is the calendar over `self`'s planned span, `self` included, with
 * clashes already marked.
 */
export function impactClashes(self: CalendarChange, items: CalendarChange[], affected: NamedRef[]): ImpactClash[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out = new Map<string, ImpactClash>();
  const entry = (other: CalendarChange): ImpactClash => {
    let clash = out.get(other.id);
    if (!clash) {
      clash = {
        changeId: other.id,
        ref: other.ref,
        title: other.title,
        type: other.type,
        status: other.status,
        start: other.start,
        end: other.end,
        on: [],
      };
      out.set(other.id, clash);
    }
    return clash;
  };

  for (const c of self.clashes) {
    const other = byId.get(c.changeId);
    if (other) entry(other).on.push(...c.on);
  }

  if (self.start && !INACTIVE.has(self.status)) {
    const affectedIds = new Map(affected.map((a) => [a.id, a.name]));
    const mine = new Set(self.cis.map((c) => c.id));
    const mySpan = span(self.start, self.end);
    for (const other of items) {
      if (other.id === self.id || !other.start || INACTIVE.has(other.status)) continue;
      const theirs = span(other.start, other.end);
      if (!(mySpan[0] < theirs[1] && theirs[0] < mySpan[1])) continue;
      const names = other.cis.filter((c) => affectedIds.has(c.id) && !mine.has(c.id)).map((c) => c.name);
      if (names.length === 0) continue;
      const clash = entry(other);
      for (const name of names) {
        if (!clash.on.some((o) => o.kind === "affected" && o.name === name)) clash.on.push({ kind: "affected", name });
      }
    }
  }

  return [...out.values()].sort((a, b) => a.start.localeCompare(b.start) || a.ref.localeCompare(b.ref));
}

const INACTIVE = new Set<string>(["rejected", "not_approved"]);
