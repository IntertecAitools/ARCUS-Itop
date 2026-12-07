import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import Fastify from "fastify";

import {
  activate,
  FileActivationOrders,
  INSTALLATION_SCOPE,
  installationsAllowed,
  MemoryActivationOrders,
  NodeLimit,
  NODE_WINDOW_MS,
  readActivationRequest,
  registerActivationService,
  type ActivationOrder,
  type ActivationRequest,
  type ActivationResponse,
} from "../src/platform/licensing/index.js";
import { activationRequest } from "../src/platform/licensing/activation.js";
import { MemoryRegisterStore } from "../src/platform/licensing/issuer/register.store.js";
import { generateSigningKeyPair, type SignedDocument } from "../src/platform/licensing/sdk/index.js";
import { AppError } from "../src/core/errors.js";
import { testSigner } from "./licence-helpers.js";
import { licenceApp } from "./licence-app.js";

const ORDER: ActivationOrder = {
  orderRef: "SO-77001",
  customer: "Example Co",
  type: "subscription",
  termYears: 1,
  validFrom: "2026-12-01",
  order: { edition: "PRO", deployment: "deployed", agents: 25 },
  installations: 2,
};

/** A signed activation request from a made-up installation (its own key pair). */
async function requestFrom(id: string, extra: { orderRef?: string; clusterId?: string } = {}): Promise<SignedDocument<ActivationRequest>> {
  const keys = generateSigningKeyPair("Ed25519");
  return activationRequest(
    { id, reportPublicKeyPem: keys.publicKeyPem, reportPrivateKeyPem: keys.privateKeyPem, createdAt: new Date() } as never,
    { version: "1.0.0", orderRef: extra.orderRef ?? "SO-77001", now: new Date("2026-12-04T08:00:00Z"), ...(extra.clusterId ? { clusterId: extra.clusterId } : {}) },
  );
}

const ID = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;

describe("online activation service (LIC-06) and instance counts (LIC-08)", () => {
  it("issues a licence bound to the installation, from the order it names", async () => {
    const register = new MemoryRegisterStore();
    const deps = { register, signer: testSigner, orders: new MemoryActivationOrders([ORDER]) };
    const out = await activate(await requestFrom(ID(1)), deps);
    assert.ok(out.ok, !out.ok ? out.message : "");
    assert.equal(out.status, 201);
    const [entry] = await register.list();
    assert.equal(entry?.binding, `install:${ID(1)}`);
    assert.equal(entry?.orderRef, "SO-77001");
    assert.equal(entry?.customer, "Example Co");
    assert.ok(entry?.reportPublicKey, "the installation's report key is registered");
  });

  it("the same installation again gets the same licence; a cluster move re-issues it", async () => {
    const register = new MemoryRegisterStore();
    const deps = { register, signer: testSigner, orders: new MemoryActivationOrders([ORDER]) };
    const first = await activate(await requestFrom(ID(1)), deps);
    const again = await activate(await requestFrom(ID(1)), deps);
    assert.ok(first.ok && again.ok);
    assert.equal(again.licenceId, first.licenceId);
    assert.equal(again.reused, true);
    const moved = await activate(await requestFrom(ID(1), { clusterId: "ns-uid-2" }), deps);
    assert.ok(moved.ok);
    assert.equal(moved.replaces, first.licenceId);
    const old = await register.get(first.licenceId);
    assert.equal(old?.replacedBy, moved.licenceId);
  });

  it("refuses one more installation than the order allows", async () => {
    const register = new MemoryRegisterStore();
    const deps = { register, signer: testSigner, orders: new MemoryActivationOrders([ORDER]) };
    assert.ok((await activate(await requestFrom(ID(1)), deps)).ok);
    assert.ok((await activate(await requestFrom(ID(2)), deps)).ok);
    const third = await activate(await requestFrom(ID(3)), deps);
    assert.equal(third.ok, false);
    assert.equal(!third.ok && third.status, 409);
    assert.match(!third.ok ? third.message : "", /allows 2 installations and 2 are already activated/);
    // A revoked installation frees its place.
    const [one] = await register.list();
    await register.revoke(one!.licenceId, "desk", "server retired", new Date().toISOString());
    assert.ok((await activate(await requestFrom(ID(3)), deps)).ok);
  });

  it("refuses unknown orders, closed orders, altered requests", async () => {
    const register = new MemoryRegisterStore();
    const deps = { register, signer: testSigner, orders: new MemoryActivationOrders([ORDER, { ...ORDER, orderRef: "SO-CLOSED", closed: true }]) };
    const unknown = await activate(await requestFrom(ID(1), { orderRef: "SO-NOPE" }), deps);
    assert.deepEqual([unknown.ok, !unknown.ok && unknown.status], [false, 404]);
    const closed = await activate(await requestFrom(ID(1), { orderRef: "SO-CLOSED" }), deps);
    assert.deepEqual([closed.ok, !closed.ok && closed.status], [false, 409]);
    const forged = await requestFrom(ID(1));
    forged.payload.installation_id = ID(9);
    const bad = await activate(forged, deps);
    assert.deepEqual([bad.ok, !bad.ok && bad.status], [false, 400]);
    assert.equal((await register.list()).length, 0);
  });

  it("instances default to production + non-production + standby", () => {
    assert.equal(installationsAllowed({ ...ORDER, installations: undefined }), 3);
    assert.equal(installationsAllowed({ ...ORDER, installations: undefined, instances: { production: 2, nonprod: 2, standby: 0 } }), 4);
  });

  it("reads orders from the desk's file on every request", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "arcus-orders-")), "orders.json");
    writeFileSync(file, JSON.stringify({ orders: [] }));
    const orders = new FileActivationOrders(file);
    assert.equal(await orders.find("SO-77001"), undefined);
    writeFileSync(file, JSON.stringify({ orders: [ORDER] }));
    assert.equal((await orders.find("so-77001"))?.customer, "Example Co");
  });

  it("end to end: an installation activates online against the service and the licence applies", async () => {
    // Intertec's side: the service, signing with the key the installation trusts (the run's dev key).
    let t: Awaited<ReturnType<typeof licenceApp>>;
    const service = Fastify();
    const register = new MemoryRegisterStore();
    const viaService = (async (url: string, init?: RequestInit) => {
      const res = await service.inject({ method: "POST", url: new URL(url).pathname, payload: String(init?.body), headers: { "content-type": "application/json" } });
      return new Response(res.body, { status: res.statusCode, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    t = await licenceApp({ settings: { activationUrl: "https://licences.example.test/api/licence/activate" }, fetch: viaService });
    registerActivationService(service, { register, signer: t.services.licenceDesk!.signer!, orders: new MemoryActivationOrders([{ ...ORDER, installations: 1 }]) });
    await service.ready();

    const res = await t.send("POST", "/api/licence/activation-request", t.users.admin, { orderRef: "SO-77001", acceptEula: true });
    const answer = res.json() as ActivationResponse;
    assert.deepEqual([answer.mode, answer.installed], ["online", true], answer.message);
    assert.equal((await t.status()).state, "valid");
    const [entry] = await register.list();
    assert.equal(entry?.binding, `install:${t.licensing.installation().id}`);

    // A second installation against a one-installation order: refused, with the reason shown.
    const other = await requestFrom(ID(5));
    const refused = await service.inject({ method: "POST", url: "/api/licence/activate", payload: other });
    assert.equal(refused.statusCode, 409);
    assert.match(refused.json().message, /allows 1 installation/);
    // The request the installation made still reads as one (it can be sent by hand too).
    assert.ok(readActivationRequest(other).ok);
    await service.close();
  });
});

describe("monitored node limit (LIC-08)", () => {
  it("enforce: events from new nodes beyond the limit are refused; known nodes always pass", async () => {
    const t = await licenceApp({ mode: "enforce" });
    assert.equal((await t.install(await t.issue({ order: { nodes: 10 } }))).statusCode, 200);
    const nodes = new NodeLimit(t.licensing, () => t.clock.now);
    const ev = (n: number) => ({ source: "zabbix", resource: `host-${n}`, title: "Disk full" });
    // 10 nodes plus the 10 % overage allowance = 11.
    const first = await nodes.admit(INSTALLATION_SCOPE, Array.from({ length: 11 }, (_, i) => ev(i)));
    assert.equal(first.events.length, 11);
    const mixed = await nodes.admit(INSTALLATION_SCOPE, [ev(0), ev(99)]);
    assert.deepEqual(mixed.events.map((e) => e.resource), ["host-0"]);
    assert.deepEqual(mixed.refusedNodes, ["host-99"]);
    await assert.rejects(nodes.admit(INSTALLATION_SCOPE, [ev(100)]), (err: unknown) => err instanceof AppError && err.code === "LICENCE_LIMIT");
    // Nodes not heard from for 30 days stop counting.
    t.clock.now = new Date(t.clock.now.getTime() + NODE_WINDOW_MS + 60_000);
    assert.equal(nodes.count(INSTALLATION_SCOPE), 0);
    assert.equal((await nodes.admit(INSTALLATION_SCOPE, [ev(100)])).events.length, 1);
  });

  it("warn: nothing is refused; a licence with no node add-on is not limited", async () => {
    const t = await licenceApp({ mode: "warn" });
    assert.equal((await t.install(await t.issue({ order: { nodes: 1 } }))).statusCode, 200);
    const nodes = new NodeLimit(t.licensing, () => t.clock.now);
    const out = await nodes.admit(INSTALLATION_SCOPE, [1, 2, 3].map((n) => ({ source: "s", resource: `h${n}`, title: "x" })));
    assert.equal(out.events.length, 3);

    const u = await licenceApp({ mode: "enforce" });
    assert.equal((await u.install(await u.issue())).statusCode, 200);
    const unlimited = new NodeLimit(u.licensing, () => u.clock.now);
    const many = await unlimited.admit(INSTALLATION_SCOPE, Array.from({ length: 50 }, (_, n) => ({ source: "s", resource: `h${n}`, title: "x" })));
    assert.equal(many.events.length, 50);
  });
});
