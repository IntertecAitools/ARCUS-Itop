/**
 * Request counts and response times of the BFF's own API, for the internal
 * SLOs (readiness HA-10, docs/operations/slo.md): one bucket per minute,
 * the last hour kept in memory. The server's arcus-slo job reads the last
 * minute from /health/slo and sends it to CloudWatch, where the SLOs are
 * measured over 28 days.
 *
 * Counted: every /api/ request. Not counted: health checks, and the bulk
 * export/import routes in the latency figures (they run for minutes by design).
 */

/** Upper bounds of the latency buckets, in ms; the last bucket is open. */
export const LATENCY_BOUNDS_MS = [100, 250, 500, 1_000, 2_000, 3_000, 5_000, 10_000, 30_000] as const;

interface Bucket {
  minute: number;
  requests: number;
  errors: number;
  /** Requests counted in the latency figures. */
  timed: number;
  histogram: number[];
}

export interface SloSummary {
  /** Whole minutes summarised, ending with the last complete one. */
  minutes: number;
  requests: number;
  /** Answers with a 5xx status: the service failed the request. */
  errors5xx: number;
  /** Share of requests not failed, 0-1; 1 when there were none. */
  successRatio: number;
  timed: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  /** Share of timed requests answered within 1 s and 3 s, 0-1. */
  within1s: number;
  within3s: number;
}

const KEEP_MINUTES = 60;
const UNTIMED = /^\/api\/objects\/[^/]+\/(export|import)$/;

export class SloRecorder {
  private readonly buckets: Bucket[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  /** One finished request: its route as registered (not the raw URL), status and duration. */
  record(route: string | undefined, status: number, durationMs: number): void {
    if (!route || !route.startsWith("/api/")) return;
    const bucket = this.current();
    bucket.requests++;
    if (status >= 500) bucket.errors++;
    if (UNTIMED.test(route)) return;
    bucket.timed++;
    const index = LATENCY_BOUNDS_MS.findIndex((bound) => durationMs <= bound);
    bucket.histogram[index === -1 ? LATENCY_BOUNDS_MS.length : index]!++;
  }

  private current(): Bucket {
    const minute = Math.floor(this.now() / 60_000);
    const last = this.buckets[this.buckets.length - 1];
    if (last && last.minute === minute) return last;
    const bucket: Bucket = {
      minute,
      requests: 0,
      errors: 0,
      timed: 0,
      histogram: new Array<number>(LATENCY_BOUNDS_MS.length + 1).fill(0),
    };
    this.buckets.push(bucket);
    while (this.buckets.length > 0 && this.buckets[0]!.minute <= minute - KEEP_MINUTES) this.buckets.shift();
    return bucket;
  }

  /** The last `minutes` complete minutes (the current, unfinished one left out). */
  summary(minutes: number): SloSummary {
    const thisMinute = Math.floor(this.now() / 60_000);
    const from = thisMinute - minutes;
    const picked = this.buckets.filter((b) => b.minute >= from && b.minute < thisMinute);
    const histogram = new Array<number>(LATENCY_BOUNDS_MS.length + 1).fill(0);
    let requests = 0;
    let errors = 0;
    let timed = 0;
    for (const b of picked) {
      requests += b.requests;
      errors += b.errors;
      timed += b.timed;
      b.histogram.forEach((n, i) => (histogram[i]! += n));
    }
    const within = (bound: number) => {
      if (timed === 0) return 1;
      const upTo = LATENCY_BOUNDS_MS.indexOf(bound as (typeof LATENCY_BOUNDS_MS)[number]);
      return histogram.slice(0, upTo + 1).reduce((a, n) => a + n, 0) / timed;
    };
    return {
      minutes,
      requests,
      errors5xx: errors,
      successRatio: requests === 0 ? 1 : (requests - errors) / requests,
      timed,
      p50Ms: percentile(histogram, timed, 0.5),
      p95Ms: percentile(histogram, timed, 0.95),
      p99Ms: percentile(histogram, timed, 0.99),
      within1s: within(1_000),
      within3s: within(3_000),
    };
  }
}

/**
 * The q-th percentile from the histogram, interpolated inside its bucket
 * (an estimate; the bucket bounds make it accurate to the bucket). The open
 * last bucket reports its lower bound.
 */
export function percentile(histogram: number[], total: number, q: number): number {
  if (total === 0) return 0;
  const rank = q * total;
  let seen = 0;
  for (let i = 0; i < histogram.length; i++) {
    const n = histogram[i]!;
    if (n > 0 && seen + n >= rank) {
      const low = i === 0 ? 0 : LATENCY_BOUNDS_MS[i - 1]!;
      if (i >= LATENCY_BOUNDS_MS.length) return low;
      const high = LATENCY_BOUNDS_MS[i]!;
      return Math.round(low + ((rank - seen) / n) * (high - low));
    }
    seen += n;
  }
  return LATENCY_BOUNDS_MS[LATENCY_BOUNDS_MS.length - 1]!;
}

/** `name value` lines, for shell scripts without a JSON parser. */
export function summaryLines(s: SloSummary): string {
  return (
    Object.entries(s)
      .map(([k, v]) => `${k} ${Number.isInteger(v) ? v : (v as number).toFixed(4)}`)
      .join("\n") + "\n"
  );
}
