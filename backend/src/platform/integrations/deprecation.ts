import type { FastifyInstance } from "fastify";

import { AppError } from "../../core/errors.js";

/**
 * The public API's deprecation policy, in code (docs/api/deprecation-policy.md):
 * a deprecated endpoint keeps working for at least 12 months, and every
 * answer from it says so with the `Deprecation` (RFC 9745) and `Sunset`
 * (RFC 8594) headers and a `Link` to the notice. After its sunset it
 * answers 410 Gone.
 */
export interface Deprecation {
  /** Route as registered ("/api/public/v1/knowledge/:id"), or a prefix ending in "/" for a whole version. */
  path: string;
  /** Only this method; absent: every method. */
  method?: string;
  deprecatedAt: Date;
  sunsetAt: Date;
  /** The public notice: changelog entry or migration guide. */
  link: string;
}

/** At least this long between the announcement and the sunset. */
export const MIN_NOTICE_MONTHS = 12;

/** The register. Empty: nothing in v1 is deprecated yet. */
export const DEPRECATIONS: Deprecation[] = [];

function addMonths(date: Date, months: number): Date {
  const out = new Date(date.getTime());
  out.setUTCMonth(out.getUTCMonth() + months);
  return out;
}

/** Throws when an entry gives less than the promised notice; checked at start-up and in the tests. */
export function assertPolicy(entries: Deprecation[]): void {
  for (const entry of entries) {
    if (entry.sunsetAt < addMonths(entry.deprecatedAt, MIN_NOTICE_MONTHS)) {
      throw new Error(`Deprecation of ${entry.path} gives less than ${MIN_NOTICE_MONTHS} months' notice before its sunset.`);
    }
  }
}

function matches(entry: Deprecation, method: string, path: string): boolean {
  if (entry.method && entry.method.toUpperCase() !== method) return false;
  return entry.path.endsWith("/") ? path.startsWith(entry.path) : entry.path === path;
}

/** Adds the headers to deprecated endpoints and retires sunset ones. */
export function registerDeprecations(
  app: FastifyInstance,
  entries: Deprecation[] = DEPRECATIONS,
  now: () => number = Date.now,
): void {
  assertPolicy(entries);
  if (entries.length === 0) return;
  app.addHook("onRequest", (request, reply, done) => {
    const path = request.routeOptions.url;
    const entry = path?.startsWith("/api/public/") ? entries.find((e) => matches(e, request.method, path)) : undefined;
    if (!entry) return done();
    reply.header("Deprecation", `@${Math.floor(entry.deprecatedAt.getTime() / 1000)}`);
    reply.header("Sunset", entry.sunsetAt.toUTCString());
    reply.header("Link", `<${entry.link}>; rel="deprecation"; type="text/html"`);
    if (now() >= entry.sunsetAt.getTime()) {
      return done(new AppError("gone", `This endpoint was retired on ${entry.sunsetAt.toISOString().slice(0, 10)}. See ${entry.link}.`));
    }
    done();
  });
}
