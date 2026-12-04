import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { runInLane } from "../src/core/request-context.js";
import { ItopClient } from "../src/itop/client.js";
import { laneOfRequest } from "../src/itop/lanes.js";
import { FakeItopClient, getResponse, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

/** A stand-in engine that holds every call until released, and counts what it saw. */
async function engine(name: string) {
  const seen: string[] = [];
  const held: Array<() => void> = [];
  let hold = false;
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const form = new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
      const op = (JSON.parse(form.get("json_data") ?? "{}") as { operation?: string }).operation ?? "";
      seen.push(op);
      const answer = () =>
        res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ code: 0, message: name, objects: null }));
      if (hold) held.push(answer);
      else answer();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  after(() => new Promise<void>((r) => {
    server.closeAllConnections();
    server.close(() => r());
  }));
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    hold: (on: boolean) => (hold = on),
    releaseAll: () => held.splice(0).forEach((f) => f()),
    get held() {
      return held.length;
    },
  };
}

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
/** Waits for a condition (the host may be slow), failing after `ms`. */
async function until(cond: () => boolean, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("condition not met in time");
    await tick(10);
  }
}

describe("lanes (PRF-06)", () => {
  it("classifies dashboards, dashlets, exports and saved-query results as reporting", () => {
    assert.equal(laneOfRequest("GET", "/api/dashboard/overview?range=90d"), "reporting");
    assert.equal(laneOfRequest("GET", "/api/dashboards/Server:Overview/dashlets/1"), "reporting");
    assert.equal(laneOfRequest("GET", "/api/objects/UserRequest/export?format=csv"), "reporting");
    assert.equal(laneOfRequest("GET", "/api/queries/abc/results"), "reporting");
    assert.equal(laneOfRequest("POST", "/api/queries/run"), "reporting");
    assert.equal(laneOfRequest("GET", "/api/objects/UserRequest?limit=25"), "interactive");
    assert.equal(laneOfRequest("GET", "/api/objects/UserRequest/42"), "interactive");
    assert.equal(laneOfRequest("POST", "/api/objects/UserRequest/export"), "interactive");
    assert.equal(laneOfRequest("GET", "/api/nav/counts"), "interactive");
  });

  it("sends reporting reads to the replica engine and writes to the primary", async () => {
    const primary = await engine("primary");
    const replica = await engine("replica");
    const config = testConfig();
    config.itop = { ...config.itop, baseUrl: primary.url, endpoint: `${primary.url}/webservices/rest.php`, reportingBaseUrl: replica.url };
    const client = new ItopClient(config);

    await client.call("core/get", { class: "Server", key: 1 });
    await runInLane("reporting", () => client.call("core/get", { class: "Server", key: 1 }));
    await runInLane("reporting", () => client.call("core/update", { class: "Server", key: 1, fields: {} }));

    assert.deepEqual(primary.seen, ["core/get", "core/update"]);
    assert.deepEqual(replica.seen, ["core/get"]);
    assert.equal(client.laneStats().reporting.engine, "reporting");
  });

  it("keeps a full reporting lane from holding agents' calls", async () => {
    const primary = await engine("primary");
    const config = testConfig();
    config.itop = {
      ...config.itop,
      baseUrl: primary.url,
      endpoint: `${primary.url}/webservices/rest.php`,
      timeoutMs: 5_000,
      maxConcurrency: 2,
      reportingMaxConcurrency: 1,
    };
    const client = new ItopClient(config);
    primary.hold(true);
    // Five heavy reports: one runs, four wait in the reporting lane.
    const reports = Array.from({ length: 5 }, () => runInLane("reporting", () => client.call("core/get", { class: "Ticket", key: "SELECT Ticket" })));
    await until(() => client.laneStats().reporting.queued === 4 && primary.held === 1);
    assert.equal(client.laneStats().reporting.active, 1);
    // An agent's read still gets a slot straight away.
    const agent = client.call("core/get", { class: "UserRequest", key: 7 });
    await until(() => primary.held === 2);
    assert.equal(client.laneStats().interactive.active, 1);
    assert.equal(client.laneStats().interactive.queued, 0);
    assert.equal(client.laneStats().reporting.queued, 4);
    primary.hold(false);
    primary.releaseAll();
    await agent;
    // Let the queued reports through as each one finishes.
    while (client.laneStats().reporting.queued > 0 || primary.held > 0) {
      primary.releaseAll();
      await tick(5);
    }
    await Promise.all(reports);
  });

  it("puts a dashlet request in the reporting lane, and a list in the interactive one", async () => {
    const fake = new FakeItopClient().on("core/get", getResponse([{ class: "Server", id: 1, fields: { id: "1" } }], 5));
    const schema = sampleSchema();
    const { app } = buildApp(testConfig(), {
      client: fake.asClient(),
      schema,
      navigation: sampleNavigation(schema),
      dashboards: sampleDashboards(fake.asClient(), schema),
    });
    after(() => app.close());
    const dashlet = await app.inject({ method: "GET", url: "/api/dashboards/Server:Overview/dashlets/1" });
    assert.equal(dashlet.statusCode, 200);
    assert.ok(fake.lanes.length > 0);
    assert.ok(fake.lanes.every((l): boolean => l === "reporting"), fake.lanes.join());
    const before = fake.lanes.length;
    const list = await app.inject({ method: "GET", url: "/api/objects/Server?limit=5" });
    assert.equal(list.statusCode, 200);
    assert.ok(fake.lanes.slice(before).every((l) => l === "interactive"));

    const health = await app.inject({ method: "GET", url: "/health/lanes" });
    assert.equal(health.statusCode, 200, health.body);
    assert.ok((JSON.parse(health.body) as { lanes: Record<string, unknown> }).lanes["reporting"]);
  });
});
