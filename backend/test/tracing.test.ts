import assert from "node:assert/strict";
import { describe, it } from "node:test";

import Fastify from "fastify";

import { buildApp } from "../src/app.js";
import { formatTraceparent, parseTraceparent, registerTracing, traceClient, Tracer, type TracingConfig } from "../src/core/tracing.js";
import { FakeItopClient, getResponse, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

const CONFIG: TracingConfig = { endpoint: "http://collector.test/v1/traces", serviceName: "arcus-bff", serviceVersion: "1.2.3", sampleRatio: 1, headers: { "x-key": "k" } };

/** A collector that keeps what it is sent. */
function collector(status = 200) {
  const bodies: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    bodies.push({ url, headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    return new Response("{}", { status });
  }) as typeof fetch;
  const spans = () => bodies.flatMap((b) => b.body.resourceSpans[0].scopeSpans[0].spans as any[]);
  return { bodies, fetchFn, spans };
}

describe("OpenTelemetry tracing (OPS-01)", () => {
  it("reads and writes W3C traceparent headers", () => {
    const p = parseTraceparent("00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
    assert.deepEqual(p, { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7", sampled: true });
    assert.equal(formatTraceparent(p!), "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01");
    assert.equal(parseTraceparent("00-00000000000000000000000000000000-00f067aa0ba902b7-01"), undefined);
    assert.equal(parseTraceparent("garbage"), undefined);
    assert.equal(parseTraceparent(undefined), undefined);
  });

  it("one SERVER span per request, by route template, continuing the caller's trace; CLIENT spans under it", async () => {
    const c = collector();
    const tracer = new Tracer(CONFIG, c.fetchFn);
    const app = Fastify();
    registerTracing(app, tracer);
    app.get("/api/things/:id", async () => traceClient("engine core/get", { "rpc.method": "core/get" }, async () => ({ ok: true })));
    await app.ready();
    const res = await app.inject({ method: "GET", url: "/api/things/42?secret=x", headers: { traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01" } });
    assert.equal(res.headers["x-trace-id"], "4bf92f3577b34da6a3ce929d0e0e4736");
    await tracer.flush();
    const spans = c.spans();
    const server = spans.find((s) => s.kind === 2);
    const client = spans.find((s) => s.kind === 3);
    assert.equal(server.name, "GET /api/things/:id", "the route template, never the URL");
    assert.equal(server.traceId, "4bf92f3577b34da6a3ce929d0e0e4736");
    assert.equal(server.parentSpanId, "00f067aa0ba902b7");
    assert.equal(client.parentSpanId, server.spanId);
    assert.equal(client.name, "engine core/get");
    assert.ok(!JSON.stringify(spans).includes("secret"), "no query strings on spans");
    assert.equal(c.bodies[0]!.url, CONFIG.endpoint);
    assert.equal(c.bodies[0]!.headers["x-key"], "k");
    const resource = c.bodies[0]!.body.resourceSpans[0].resource.attributes;
    assert.ok(resource.some((a: any) => a.key === "service.name" && a.value.stringValue === "arcus-bff"));
    await app.close();
  });

  it("5xx answers mark the span failed; a down collector never fails a request", async () => {
    const c = collector(503);
    const tracer = new Tracer(CONFIG, c.fetchFn);
    const app = Fastify();
    registerTracing(app, tracer);
    app.get("/boom", async () => {
      throw new Error("x");
    });
    await app.ready();
    assert.equal((await app.inject({ method: "GET", url: "/boom" })).statusCode, 500);
    await tracer.flush();
    assert.equal(c.spans()[0].status.code, 2);
    assert.equal(tracer.stats.failures, 1);
    assert.equal(tracer.stats.dropped, 1);
    await app.close();
  });

  it("sampling: unsampled traces send nothing; a sampled parent is followed", async () => {
    const c = collector();
    const tracer = new Tracer({ ...CONFIG, sampleRatio: 0 }, c.fetchFn);
    tracer.startSpan("a", "SERVER").end();
    tracer.startSpan("b", "SERVER", { parent: { traceId: "4bf92f3577b34da6a3ce929d0e0e4736", spanId: "00f067aa0ba902b7", sampled: true } }).end();
    await tracer.flush();
    assert.deepEqual(c.spans().map((s) => s.name), ["b"]);
  });

  it("off by default; TRACING=on wires the BFF and its engine calls", async () => {
    const s0 = sampleSchema();
    const f0 = new FakeItopClient();
    const plain = buildApp(testConfig(), { client: f0.asClient(), schema: s0, navigation: sampleNavigation(s0), dashboards: sampleDashboards(f0.asClient(), s0) });
    await plain.app.ready();
    assert.equal((await plain.app.inject({ method: "GET", url: "/health" })).headers["x-trace-id"], undefined);
    await plain.app.close();

    const c = collector();
    const fake = new FakeItopClient();
    fake.on("core/get", () => getResponse([{ class: "Organization", id: 1, fields: { name: "HQ" } }]));
    const schema = sampleSchema();
    const { app } = buildApp(
      { ...testConfig(), tracing: CONFIG },
      { client: fake.asClient(), schema, navigation: sampleNavigation(schema), dashboards: sampleDashboards(fake.asClient(), schema), tracingFetch: c.fetchFn },
    );
    await app.ready();
    const res = await app.inject({ method: "GET", url: "/health" });
    assert.match(String(res.headers["x-trace-id"]), /^[0-9a-f]{32}$/);
    await app.close(); // flushes
    assert.ok(c.spans().some((s) => s.name === "GET /health" && s.kind === 2));
  });
});
