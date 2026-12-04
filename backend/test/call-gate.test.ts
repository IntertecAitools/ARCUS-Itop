import assert from "node:assert/strict";
import { createServer } from "node:http";
import { describe, it } from "node:test";

import { AppError } from "../src/core/errors.js";
import { CallGate } from "../src/itop/call-gate.js";
import { ItopClient } from "../src/itop/client.js";
import { testConfig } from "./helpers.js";

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("CallGate (ITOP_MAX_CONCURRENCY)", () => {
  it("runs at most `max` jobs at once and queues the rest in order", async () => {
    const gate = new CallGate(2);
    const order: number[] = [];
    let peak = 0;
    let running = 0;
    const releases: Array<() => void> = [];
    const job = (n: number) =>
      gate.run(async () => {
        running += 1;
        peak = Math.max(peak, running);
        order.push(n);
        await new Promise<void>((r) => releases.push(r));
        running -= 1;
        return n;
      });
    const all = Promise.all([job(1), job(2), job(3), job(4)]);
    await tick();
    assert.equal(gate.active, 2);
    assert.equal(gate.queued, 2);
    while (releases.length) {
      releases.shift()!();
      await tick();
    }
    assert.deepEqual(await all, [1, 2, 3, 4]);
    assert.deepEqual(order, [1, 2, 3, 4]);
    assert.equal(peak, 2);
    assert.equal(gate.active, 0);
  });

  it("frees the slot when a job throws", async () => {
    const gate = new CallGate(1);
    await assert.rejects(gate.run(async () => Promise.reject(new Error("boom"))), /boom/);
    assert.equal(await gate.run(async () => "next"), "next");
    assert.equal(gate.active, 0);
  });

  it("drops a queued job whose caller aborts, without taking a slot", async () => {
    const gate = new CallGate(1);
    let release!: () => void;
    const first = gate.run(() => new Promise<string>((r) => (release = () => r("first"))));
    const controller = new AbortController();
    const second = gate.run(async () => "second", controller.signal);
    await tick();
    controller.abort();
    await assert.rejects(second, (e: unknown) => e instanceof AppError && e.code === "upstream_timeout");
    assert.equal(gate.queued, 0);
    release();
    assert.equal(await first, "first");
    assert.equal(gate.active, 0);
  });

  it("is a pass-through with no cap (0)", async () => {
    const gate = new CallGate(0);
    const results = await Promise.all(Array.from({ length: 50 }, (_, i) => gate.run(async () => i)));
    assert.equal(results.length, 50);
    assert.equal(gate.active, 0);
  });

  it("caps the iTop client's calls in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    const server = createServer((request, response) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      request.resume();
      request.on("end", () =>
        setTimeout(() => {
          inFlight -= 1;
          response.writeHead(200, { "Content-Type": "application/json" });
          response.end(JSON.stringify({ code: 0, message: "Found: 0", objects: null }));
        }, 20),
      );
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("no port");
    const config = testConfig();
    const baseUrl = `http://127.0.0.1:${address.port}`;
    config.itop = { ...config.itop, baseUrl, endpoint: `${baseUrl}/webservices/rest.php`, maxConcurrency: 3 };
    try {
      const client = new ItopClient(config);
      await Promise.all(
        Array.from({ length: 12 }, () => client.call("core/get", { class: "Person", key: "SELECT Person", output_fields: "id" })),
      );
      assert.equal(peak, 3);
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
