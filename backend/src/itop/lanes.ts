/**
 * Lanes: separate pools of engine calls, so one kind of work cannot take the
 * slots another needs (PRF-06, ARC-17).
 *
 *   interactive  what an agent or portal user is waiting for: lists, records,
 *                writes, sign-in. Everything not listed below.
 *   reporting    dashboards, dashlets, saved-query results and exports: few
 *                calls, each heavy. With ITOP_REPORTING_BASE_URL set, their
 *                reads go to a second engine pointed at the database's read
 *                replica; without it, to the same engine through their own
 *                cap (ITOP_REPORTING_MAX_CONCURRENCY).
 *   background   the event-intake worker and other jobs nobody waits for
 *                (ITOP_BACKGROUND_MAX_CONCURRENCY).
 *
 * Each lane has its own CallGate. A slow 90-day dashboard or an alert storm
 * fills its own lane's queue; agents' calls never wait behind it in the BFF.
 * The engine's cores are still shared when there is one engine: size the
 * caps so their sum is about the engine's cores (docs/performance-reporting.md).
 */
export type Lane = "interactive" | "reporting" | "background";

export const LANES: readonly Lane[] = ["interactive", "reporting", "background"];

/**
 * The requests that are reporting. Matched on method and path (query string
 * ignored). Kept as a list here rather than per route so the whole policy can
 * be read in one place.
 */
const REPORTING_ROUTES: ReadonlyArray<{ method: string; path: RegExp }> = [
  { method: "GET", path: /^\/api\/dashboard\/overview$/ },
  { method: "GET", path: /^\/api\/dashboards\/[^/]+\/dashlets\/[^/]+$/ },
  { method: "GET", path: /^\/api\/objects\/[^/]+\/export$/ },
  { method: "GET", path: /^\/api\/queries\/[^/]+\/results$/ },
  { method: "GET", path: /^\/api\/queries\/[^/]+\/export$/ },
  { method: "POST", path: /^\/api\/queries\/run$/ },
];

export function laneOfRequest(method: string, url: string): Lane {
  const path = url.split("?")[0] ?? url;
  return REPORTING_ROUTES.some((r) => r.method === method.toUpperCase() && r.path.test(path)) ? "reporting" : "interactive";
}
