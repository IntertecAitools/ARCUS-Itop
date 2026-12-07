import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";

/**
 * OpenTelemetry tracing (OPS-01), off by default.
 *
 * TRACING=on makes one SERVER span per request (named by its route, as
 * registered: `GET /api/objects/:class/:id`) and one CLIENT span per engine
 * call under it, and sends them in OTLP/HTTP JSON to any OpenTelemetry
 * collector (OTEL_EXPORTER_OTLP_ENDPOINT, `/v1/traces` is added; or
 * OTEL_EXPORTER_OTLP_TRACES_ENDPOINT in full). A W3C `traceparent` header
 * from the load balancer or browser is continued; the answer carries the
 * trace id in `x-trace-id` so support can find a slow request.
 *
 * No SDK dependency: the wire format is small and stable, and a failing
 * collector must never slow or break a request. Spans are batched, sent
 * every few seconds, and dropped (counted) when the collector is away.
 * No personal data is put on spans: route templates, not URLs; no bodies,
 * no logins, no query strings.
 */

export interface TracingConfig {
  /** Full OTLP traces URL, e.g. http://otel-collector:4318/v1/traces. */
  endpoint: string;
  serviceName: string;
  serviceVersion: string;
  /** 0..1: the share of new traces recorded (a parent's decision is followed). */
  sampleRatio: number;
  /** Extra headers for the collector (OTEL_EXPORTER_OTLP_HEADERS: k=v,k2=v2). */
  headers: Record<string, string>;
  /** deployment.environment resource attribute. */
  environment?: string;
}

export type SpanKind = "SERVER" | "CLIENT" | "INTERNAL";
const KIND_CODE: Record<SpanKind, number> = { INTERNAL: 1, SERVER: 2, CLIENT: 3 };

type AttrValue = string | number | boolean;

export interface Span {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly sampled: boolean;
  name: string;
  setAttribute(key: string, value: AttrValue | undefined): void;
  /** status: error marks the span failed (OTLP status code 2). */
  end(status?: { error?: boolean; message?: string }): void;
}

interface FinishedSpan {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: SpanKind;
  startNs: bigint;
  endNs: bigint;
  attributes: Record<string, AttrValue>;
  error: boolean;
  message?: string;
}

const hex = (bytes: number) => randomBytes(bytes).toString("hex");
const nowNs = () => BigInt(Math.round((performance.timeOrigin + performance.now()) * 1_000_000));

/** Parses a W3C traceparent header: version-traceid-spanid-flags. */
export function parseTraceparent(header: unknown): { traceId: string; spanId: string; sampled: boolean } | undefined {
  if (typeof header !== "string") return undefined;
  const m = /^([0-9a-f]{2})-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(header.trim().toLowerCase());
  if (!m || m[1] === "ff" || /^0+$/.test(m[2]!) || /^0+$/.test(m[3]!)) return undefined;
  return { traceId: m[2]!, spanId: m[3]!, sampled: (parseInt(m[4]!, 16) & 1) === 1 };
}

export const formatTraceparent = (s: Pick<Span, "traceId" | "spanId" | "sampled">) => `00-${s.traceId}-${s.spanId}-${s.sampled ? "01" : "00"}`;

const MAX_QUEUE = 2048;
const BATCH = 512;

export class Tracer {
  private queue: FinishedSpan[] = [];
  private timer?: NodeJS.Timeout;
  private readonly storage = new AsyncLocalStorage<Span>();
  /** Spans sent, and dropped (queue full or collector unreachable). */
  readonly stats = { exported: 0, dropped: 0, failures: 0 };

  constructor(
    readonly config: TracingConfig,
    private readonly doFetch: typeof fetch = fetch,
    private readonly random: () => number = Math.random,
  ) {}

  current(): Span | undefined {
    return this.storage.getStore();
  }

  /** Starts a span under `parent` (default: the current one). */
  startSpan(name: string, kind: SpanKind, options: { parent?: { traceId: string; spanId: string; sampled: boolean }; attributes?: Record<string, AttrValue> } = {}): Span {
    const parent = options.parent ?? this.current();
    const traceId = parent?.traceId ?? hex(16);
    const sampled = parent ? parent.sampled : this.random() < this.config.sampleRatio;
    const spanId = hex(8);
    const startNs = nowNs();
    const attributes: Record<string, AttrValue> = { ...options.attributes };
    let ended = false;
    const span: Span = {
      traceId,
      spanId,
      ...(parent ? { parentSpanId: parent.spanId } : {}),
      sampled,
      name,
      setAttribute: (k, v) => {
        if (v !== undefined) attributes[k] = v;
      },
      end: (status = {}) => {
        if (ended) return;
        ended = true;
        if (!sampled) return;
        this.push({
          traceId,
          spanId,
          ...(parent ? { parentSpanId: parent.spanId } : {}),
          name: span.name,
          kind,
          startNs,
          endNs: nowNs(),
          attributes,
          error: status.error === true,
          ...(status.message ? { message: status.message.slice(0, 256) } : {}),
        });
      },
    };
    return span;
  }

  /** Runs `fn` inside a new span, ending it when `fn` settles. */
  async inSpan<T>(name: string, kind: SpanKind, attributes: Record<string, AttrValue>, fn: (span: Span) => Promise<T>): Promise<T> {
    const span = this.startSpan(name, kind, { attributes });
    try {
      const result = await this.storage.run(span, () => fn(span));
      span.end();
      return result;
    } catch (err) {
      span.end({ error: true, message: (err as Error)?.message });
      throw err;
    }
  }

  /** Makes `span` the current one for the rest of this async context (a Fastify hook). */
  enter(span: Span): void {
    this.storage.enterWith(span);
  }

  private push(s: FinishedSpan): void {
    if (this.queue.length >= MAX_QUEUE) {
      this.stats.dropped += 1;
      return;
    }
    this.queue.push(s);
    if (this.queue.length >= BATCH) void this.flush();
  }

  start(intervalMs = 5_000): void {
    this.timer ??= setInterval(() => void this.flush(), intervalMs);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.flush();
  }

  /** Sends what is queued. Never throws. */
  async flush(): Promise<void> {
    while (this.queue.length > 0) {
      const batch = this.queue.splice(0, BATCH);
      try {
        const res = await this.doFetch(this.config.endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", ...this.config.headers },
          body: JSON.stringify(this.otlp(batch)),
          signal: AbortSignal.timeout(5_000),
        });
        if (!res.ok) throw new Error(`collector answered ${res.status}`);
        this.stats.exported += batch.length;
      } catch {
        this.stats.failures += 1;
        this.stats.dropped += batch.length;
        return;
      }
    }
  }

  /** The OTLP/HTTP JSON body (opentelemetry-proto, ExportTraceServiceRequest). */
  otlp(spans: FinishedSpan[]) {
    const attr = (o: Record<string, AttrValue>) =>
      Object.entries(o).map(([key, v]) => ({
        key,
        value: typeof v === "boolean" ? { boolValue: v } : typeof v === "number" ? (Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v }) : { stringValue: v },
      }));
    return {
      resourceSpans: [
        {
          resource: {
            attributes: attr({
              "service.name": this.config.serviceName,
              "service.version": this.config.serviceVersion,
              "telemetry.sdk.language": "nodejs",
              "telemetry.sdk.name": "arcus-bff",
              ...(this.config.environment ? { "deployment.environment": this.config.environment } : {}),
            }),
          },
          scopeSpans: [
            {
              scope: { name: "arcus-bff", version: this.config.serviceVersion },
              spans: spans.map((s) => ({
                traceId: s.traceId,
                spanId: s.spanId,
                ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
                name: s.name,
                kind: KIND_CODE[s.kind],
                startTimeUnixNano: s.startNs.toString(),
                endTimeUnixNano: s.endNs.toString(),
                attributes: attr(s.attributes),
                status: s.error ? { code: 2, ...(s.message ? { message: s.message } : {}) } : { code: 1 },
              })),
            },
          ],
        },
      ],
    };
  }
}

/** The process's tracer; undefined with TRACING=off. Set once by buildApp. */
let active: Tracer | undefined;
export const activeTracer = () => active;
export function setActiveTracer(t: Tracer | undefined): void {
  active = t;
}

/** A CLIENT span around an outbound call, when tracing is on; otherwise just the call. */
export function traceClient<T>(name: string, attributes: Record<string, AttrValue>, fn: () => Promise<T>): Promise<T> {
  const t = active;
  if (!t || !t.current()) return fn();
  return t.inSpan(name, "CLIENT", attributes, () => fn());
}

const SPAN = Symbol("arcus.span");

/** The request hooks: a SERVER span per request, continued from `traceparent`. */
export function registerTracing(app: FastifyInstance, tracer: Tracer): void {
  setActiveTracer(tracer);
  app.addHook("onRequest", (request: FastifyRequest, reply, done) => {
    const parent = parseTraceparent(request.headers.traceparent);
    const route = request.routeOptions.url ?? "unmatched";
    const span = tracer.startSpan(`${request.method} ${route}`, "SERVER", {
      ...(parent ? { parent } : {}),
      attributes: { "http.request.method": request.method, "http.route": route, "url.scheme": request.protocol },
    });
    (request as unknown as Record<symbol, Span>)[SPAN] = span;
    tracer.enter(span);
    reply.header("x-trace-id", span.traceId);
    done();
  });
  app.addHook("onResponse", async (request, reply) => {
    const span = (request as unknown as Record<symbol, Span | undefined>)[SPAN];
    if (!span) return;
    span.setAttribute("http.response.status_code", reply.statusCode);
    span.end(reply.statusCode >= 500 ? { error: true } : {});
  });
  app.addHook("onReady", async () => tracer.start());
  app.addHook("onClose", async () => {
    await tracer.stop();
    if (active === tracer) setActiveTracer(undefined);
  });
}
