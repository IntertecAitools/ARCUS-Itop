import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import type { Caller } from "../src/core/request-context.js";
import { GENESIS, MemoryAuditTrail, MySqlAuditTrail, verifyEntries, type AuditEntry } from "../src/platform/audit-trail/audit-trail.js";
import { auditCategoryOf } from "../src/platform/audit-trail/recorder.js";
import { MemorySessionStore } from "../src/platform/auth/session.store.js";
import { FakeItopClient, getResponse, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

/**
 * SEC-15: the audit trail is a hash chain. These tests change, delete and
 * reorder entries the way someone with database access would, and expect the
 * check to name the first entry that no longer matches.
 */

async function filled(key?: string, n = 5): Promise<MemoryAuditTrail> {
  const trail = new MemoryAuditTrail(key);
  for (let i = 1; i <= n; i += 1) {
    await trail.record({ category: i % 2 ? "admin" : "permission", action: `action ${i}`, actor: "ann", outcome: "ok", detail: { i } });
  }
  return trail;
}

describe("audit trail: the hash chain", () => {
  it("links each entry to the one before it, from the genesis value", async () => {
    const trail = await filled();
    assert.equal(trail.entries[0]!.prev, GENESIS);
    for (let i = 1; i < trail.entries.length; i += 1) assert.equal(trail.entries[i]!.prev, trail.entries[i - 1]!.hash);
    assert.deepEqual(await trail.verify(), { ok: true, checked: 5, lastSeq: 5 });
  });

  it("names the entry whose content was changed", async () => {
    const trail = await filled();
    (trail.entries[2] as { actor: string }).actor = "mallory";
    assert.deepEqual(await trail.verify(), { ok: false, checked: 2, brokenAt: 3, reason: "its content was changed" });
  });

  it("notices a deleted entry and a reordering", async () => {
    const deleted = await filled();
    deleted.entries.splice(1, 1);
    const r1 = await deleted.verify();
    assert.equal(r1.ok, false);
    assert.equal(r1.brokenAt, 2);

    const swapped = await filled();
    [swapped.entries[1], swapped.entries[2]] = [swapped.entries[2]!, swapped.entries[1]!];
    assert.equal((await swapped.verify()).ok, false);
  });

  it("notices an entry whose hash was recomputed after editing, because the next one still points at the old hash", async () => {
    const trail = await filled();
    const entry = trail.entries[1]!;
    const { createHash } = await import("node:crypto");
    (entry as { action: string }).action = "nothing to see";
    // A forger recomputes this entry's hash without the key's help...
    const { hash: _old, ...rest } = entry;
    const { canonical } = await import("../src/platform/audit-trail/audit-trail.js");
    (entry as { hash: string }).hash = createHash("sha256").update(`${rest.prev}\n${canonical(rest)}`).digest("hex");
    const result = await trail.verify();
    assert.equal(result.ok, false);
    assert.equal(result.brokenAt, 3);
  });

  it("with AUDIT_TRAIL_KEY, a chain rebuilt without the key does not verify", async () => {
    const key = "k".repeat(40);
    const trail = await filled(key);
    assert.equal((await trail.verify()).ok, true);
    // The same entries checked as plain SHA-256 (no key) fail at once.
    assert.equal(verifyEntries(trail.entries).ok, false);
    assert.equal(verifyEntries(trail.entries, "another key that is long enough!!").ok, false);
  });
});

/** A pool that keeps rows in memory and refuses a duplicate seq like MySQL's primary key. */
class FakePool {
  rows: Array<Record<string, unknown>> = [];
  /** Inserts a row with this seq just before our next insert: another instance won the race. */
  raceAt?: number;
  async query(sql: string, values: unknown[] = []): Promise<[unknown, unknown]> {
    if (sql.includes("CREATE TABLE")) return [[], []];
    if (sql.startsWith("SELECT seq, hash")) {
      const head = [...this.rows].sort((a, b) => Number(b["seq"]) - Number(a["seq"]))[0];
      return [head ? [head] : [], []];
    }
    if (sql.startsWith("INSERT")) {
      const cols = ["seq", "at", "category", "action", "actor", "tenant", "target", "outcome", "address", "detail", "prev", "hash"];
      const row = Object.fromEntries(cols.map((c, i) => [c, values[i]]));
      if (this.raceAt === row["seq"]) {
        this.raceAt = undefined;
        const other = new MySqlAuditTrail(this as never);
        await other.record({ category: "admin", action: "from instance 2", actor: "bob", outcome: "ok" });
      }
      if (this.rows.some((r) => r["seq"] === row["seq"])) throw Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" });
      this.rows.push(row);
      return [{}, []];
    }
    if (sql.includes("WHERE seq > ?")) {
      const after = Number(values[0]);
      return [this.rows.filter((r) => Number(r["seq"]) > after).sort((a, b) => Number(a["seq"]) - Number(b["seq"])).slice(0, 1000), []];
    }
    if (sql.includes("ORDER BY seq DESC LIMIT ?")) return [[...this.rows].reverse().slice(0, Number(values.at(-1))), []];
    throw new Error(`unexpected SQL: ${sql}`);
  }
  async end() {}
}

describe("audit trail in MySQL", () => {
  it("keeps one chain when two instances append at once, and verifies it", async () => {
    const pool = new FakePool();
    const trail = new MySqlAuditTrail(pool as never);
    await trail.record({ category: "admin", action: "first", actor: "ann", outcome: "ok" });
    pool.raceAt = 2;
    const second = await trail.record({ category: "permission", action: "second", actor: "ann", outcome: "ok", detail: { profiles: ["Agent"] } });
    assert.equal(second.seq, 3, "retried after the other instance took seq 2");
    assert.deepEqual((await trail.verify()), { ok: true, checked: 3, lastSeq: 3 });
    pool.rows[1]!["actor"] = "mallory";
    assert.equal((await trail.verify()).brokenAt, 2);
    const listed = await trail.list({ limit: 2 });
    assert.equal(listed.length, 2);
  });
});

describe("audit trail: which requests are recorded", () => {
  it("records exports (read or write), permission changes and admin changes; not ordinary reads", () => {
    assert.equal(auditCategoryOf("GET", "/api/objects/:class/export"), "export");
    assert.equal(auditCategoryOf("GET", "/api/queries/:id/export"), "export");
    assert.equal(auditCategoryOf("GET", "/api/admin/data-subjects/:id/export"), "export");
    assert.equal(auditCategoryOf("PATCH", "/api/admin/users/:id"), "permission");
    assert.equal(auditCategoryOf("POST", "/api/admin/staff-access"), "permission");
    assert.equal(auditCategoryOf("POST", "/api/admin/integrations"), "permission");
    assert.equal(auditCategoryOf("POST", "/api/objects/:class", { class: "URP_UserProfile" }), "permission");
    assert.equal(auditCategoryOf("PATCH", "/api/objects/:class/:id", { class: "UserLocal" }), "permission");
    assert.equal(auditCategoryOf("PUT", "/api/admin/audit/rules/:id"), "admin");
    assert.equal(auditCategoryOf("POST", "/api/platform/licences"), "admin");
    assert.equal(auditCategoryOf("GET", "/api/admin/users"), undefined);
    assert.equal(auditCategoryOf("PATCH", "/api/objects/:class/:id", { class: "UserRequest" }), undefined);
  });
});

describe("audit trail: end to end through the BFF", async () => {
  const fake = new FakeItopClient()
    .on("core/get", getResponse([{ class: "UserLocal", id: 4, fields: { login: "bob", status: "enabled" } }]))
    .on("core/update", getResponse([{ class: "UserLocal", id: 4, fields: { login: "bob" } }]));
  const sessions = new MemorySessionStore(3_600_000, 3_600_000);
  const schema = sampleSchema();
  const { app, services } = buildApp(
    testConfig({ auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: false, sessionStore: { kind: "memory" } } }),
    { client: fake.asClient(), schema, navigation: sampleNavigation(schema), dashboards: sampleDashboards(fake.asClient(), schema), sessions },
  );
  after(() => app.close());
  const person = (login: string, isAdmin: boolean): Caller => ({
    userId: isAdmin ? 1 : 2, login, contactId: 0, name: login, email: "", kind: "staff", profiles: isAdmin ? ["Administrator"] : ["Service Desk Agent"], isAdmin, allowedOrgIds: [], orgId: 1,
    credentials: { user: login, password: "pw" },
  });
  const admin = `intertec_sid=${await sessions.create(person("ann", true))}`;
  const agent = `intertec_sid=${await sessions.create(person("bob", false))}`;

  it("records a permission change with the actor and the profiles granted, never the password", async () => {
    await app.inject({ method: "PATCH", url: "/api/admin/users/4", headers: { cookie: admin }, payload: { profiles: ["Administrator"], password: "Sup3r-secret!" } });
    const [entry] = await services.auditTrail.list({ limit: 1, category: "permission" });
    assert.equal(entry!.actor, "ann");
    assert.equal(entry!.action, "PATCH /api/admin/users/:id");
    assert.equal(entry!.target, "/api/admin/users/4");
    assert.deepEqual(entry!.detail?.["profiles"], ["Administrator"]);
    assert.doesNotMatch(JSON.stringify(entry), /Sup3r-secret/);
  });

  it("records a refused attempt by a non-administrator as refused", async () => {
    const res = await app.inject({ method: "PATCH", url: "/api/admin/users/4", headers: { cookie: agent }, payload: { profiles: ["Administrator"] } });
    assert.equal(res.statusCode, 403);
    const [entry] = await services.auditTrail.list({ limit: 1, category: "permission" });
    assert.equal(entry!.outcome, "refused");
  });

  it("records an export", async () => {
    await app.inject({ method: "GET", url: "/api/objects/Server/export?format=csv", headers: { cookie: admin } });
    const [entry] = await services.auditTrail.list({ limit: 1, category: "export" });
    assert.equal(entry!.actor, "ann");
    assert.equal(entry!.action, "GET /api/objects/:class/export");
  });

  it("shows administrators the trail and its check, and nobody else", async () => {
    const list = await app.inject({ method: "GET", url: "/api/admin/audit-trail?limit=5", headers: { cookie: admin } });
    assert.equal(list.statusCode, 200);
    assert.ok((list.json().entries as AuditEntry[]).length > 0);
    const verify = await app.inject({ method: "GET", url: "/api/admin/audit-trail/verify", headers: { cookie: admin } });
    assert.equal(verify.json().ok, true);
    assert.equal((await app.inject({ method: "GET", url: "/api/admin/audit-trail", headers: { cookie: agent } })).statusCode, 403);
  });
});
