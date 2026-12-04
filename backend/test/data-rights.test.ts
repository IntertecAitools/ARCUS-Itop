import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import type { ItopResult } from "../src/itop/types.js";
import { MemoryMfaStore } from "../src/platform/auth/mfa.store.js";
import { MemorySessionStore } from "../src/platform/auth/session.store.js";
import type { SqlPool } from "../src/platform/auth/session.mysql.js";
import {
  type BffRecords,
  type BffRetentionTarget,
  type PersonKeys,
  SqlBffRecords,
} from "../src/platform/data-rights/bff-records.js";
import { certificateMarkdown, ContractEndService, DELETION_ORDER } from "../src/platform/data-rights/contract-end.js";
import {
  CustomerExportService,
  DirectorySink,
  EXPORT_TYPES,
  manifestDigest,
  MemorySink,
  recordsToCsv,
  safeFileName,
} from "../src/platform/data-rights/customer-export.js";
import { DEFAULT_RETENTION, retentionPolicyFromEnv, RetentionService } from "../src/platform/data-rights/retention.js";
import { SubjectRequestService } from "../src/platform/data-rights/subject-requests.js";
import { FakeItopClient, getResponse, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";

/** Records calls; answers from canned tables. */
class FakeRecords implements BffRecords {
  calls: string[] = [];
  due: Partial<Record<BffRetentionTarget, number>> = {};
  async exportPerson(who: PersonKeys) {
    this.calls.push(`exportPerson ${who.userIds.join(",")} ${who.logins.join(",")}`);
    return { bff_user_prefs: [{ user_id: who.userIds[0], language: "en" }] };
  }
  async erasePerson(who: PersonKeys, pseudonym: string, dryRun: boolean) {
    this.calls.push(`erasePerson ${who.userIds.join(",")} ${pseudonym} ${dryRun}`);
    return { bff_sessions: 1 };
  }
  async expire(target: BffRetentionTarget, _cutoff: Date, dryRun: boolean) {
    this.calls.push(`expire ${target} ${dryRun}`);
    return this.due[target] ?? 0;
  }
  async exportTenant(tenantId: string) {
    this.calls.push(`exportTenant ${tenantId}`);
    return { bff_tenant_branding: [{ tenant_id: tenantId, product_name: "Acme Desk" }], bff_drafts: [] };
  }
  async deleteTenant(tenantId: string, dryRun: boolean) {
    this.calls.push(`deleteTenant ${tenantId} ${dryRun}`);
    return { bff_documents: 3 };
  }
}

/** A mysql2-like pool that records SQL and answers per statement. */
class FakePool implements SqlPool {
  readonly sql: { sql: string; values: unknown[] }[] = [];
  constructor(private readonly answer: (sql: string) => unknown = () => []) {}
  async query(sql: string, values: unknown[] = []): Promise<[unknown, unknown]> {
    this.sql.push({ sql, values });
    return [this.answer(sql), undefined];
  }
  async end(): Promise<void> {}
}

const found = (n: number): ItopResult => ({ code: 0, message: `Found: ${n}`, objects: null });

describe("retention policy (BKP-12)", () => {
  it("has defaults: sign-in log a year, licence events and tickets kept, sweep off", () => {
    assert.deepEqual(retentionPolicyFromEnv({}), DEFAULT_RETENTION);
    assert.equal(DEFAULT_RETENTION.bff.signInAudit, 365);
    assert.equal(DEFAULT_RETENTION.bff.licenceEvents, 0);
    assert.equal(DEFAULT_RETENTION.sweep, false);
  });

  it("reads every RETENTION_* setting", () => {
    const policy = retentionPolicyFromEnv({
      RETENTION_SIGN_IN_AUDIT_DAYS: "730",
      RETENTION_IMPORT_REPORTS_DAYS: "30",
      RETENTION_LICENCE_EVENTS_DAYS: "2555",
      RETENTION_DRAFTS_DAYS: "0",
      RETENTION_CLOSED_TICKETS_DAYS: "2555",
      RETENTION_SWEEP: "on",
    });
    assert.deepEqual(policy, {
      bff: { signInAudit: 730, importReports: 30, licenceEvents: 2555, drafts: 0 },
      closedTicketsDays: 2555,
      sweep: true,
    });
  });

  it("refuses nonsense and a sign-in log shorter than 90 days", () => {
    assert.throws(() => retentionPolicyFromEnv({ RETENTION_DRAFTS_DAYS: "-1" }), /whole number/);
    assert.throws(() => retentionPolicyFromEnv({ RETENTION_DRAFTS_DAYS: "1y" }), /whole number/);
    assert.throws(() => retentionPolicyFromEnv({ RETENTION_SIGN_IN_AUDIT_DAYS: "30" }), /at least 90/);
    assert.throws(() => retentionPolicyFromEnv({ RETENTION_SWEEP: "yes" }), /on or off/);
    assert.equal(retentionPolicyFromEnv({ RETENTION_SIGN_IN_AUDIT_DAYS: "0" }).bff.signInAudit, 0);
  });
});

describe("RetentionService", () => {
  const now = () => new Date("2026-12-04T10:00:00Z");

  it("counts without removing on a dry run, and only reports closed tickets", async () => {
    const records = new FakeRecords();
    records.due = { signInAudit: 12, drafts: 4 };
    const fake = new FakeItopClient().on("core/get", found(57));
    const service = new RetentionService(fake.asClient(), records, { ...DEFAULT_RETENTION, closedTicketsDays: 2555 }, now);
    const report = await service.run(true);
    assert.equal(report.dryRun, true);
    assert.ok(!records.calls.some((c) => c.endsWith("false")), "nothing deleted");
    const byType = Object.fromEntries(report.rules.map((r) => [r.recordType, r]));
    assert.equal(byType["Sign-in log"]!.due, 12);
    assert.equal(byType["Sign-in log"]!.removed, 0);
    assert.equal(byType["Licence events"]!.action, "keep");
    const tickets = byType["Closed tickets and their attachments"]!;
    assert.deepEqual([tickets.action, tickets.due, tickets.removed], ["report", 57, 0]);
    // 2555 days before 2026-12-04
    assert.match(String(fake.lastCall().params["key"]), /operational_status = 'closed' AND close_date < '2019-12-06 00:00:00'/);
  });

  it("removes what is due when applied, and skips kept types", async () => {
    const records = new FakeRecords();
    records.due = { signInAudit: 2, importReports: 0 };
    const service = new RetentionService(new FakeItopClient().asClient(), records, DEFAULT_RETENTION, now);
    const report = await service.run(false);
    assert.ok(records.calls.includes("expire signInAudit false"));
    assert.ok(!records.calls.includes("expire importReports false"), "nothing due, no delete");
    assert.ok(!records.calls.some((c) => c.startsWith("expire licenceEvents")), "kept for ever");
    assert.equal(report.rules.find((r) => r.recordType === "Sign-in log")!.removed, 2);
  });
});

describe("SqlBffRecords", () => {
  it("treats a table not yet created as empty", async () => {
    const pool = new FakePool(() => {
      throw Object.assign(new Error("no table"), { errno: 1146 });
    });
    const records = new SqlBffRecords(pool);
    assert.deepEqual(await records.exportTenant("acme").then((t) => Object.values(t).flat()), []);
    assert.equal(await records.expire("drafts", new Date(), false), 0);
  });

  it("never exports secrets", async () => {
    const pool = new FakePool(() => [{ user_id: 7, login: "ann", secret: Buffer.from("x"), enrolled_at: 1 }]);
    const out = await new SqlBffRecords(pool).exportPerson({ userIds: [7], logins: ["Ann"], names: ["Ann Lee"] });
    assert.ok(out["bff_mfa"]!.every((row) => !("secret" in row)));
    assert.ok(pool.sql.every((q) => !/SELECT \*/.test(q.sql)), "person export names its columns");
    assert.ok(pool.sql.some((q) => q.values.includes("ann")), "logins compared in lower case");
  });

  it("counts on a dry run and deletes or pseudonymises when applied", async () => {
    const dry = new FakePool(() => [{ n: 2 }]);
    const counts = await new SqlBffRecords(dry).erasePerson({ userIds: [7], logins: ["ann"], names: ["Ann Lee"] }, "erased-person-5", true);
    assert.ok(dry.sql.every((q) => q.sql.startsWith("SELECT COUNT")));
    assert.equal(counts["bff_sessions"], 2);

    const wet = new FakePool(() => ({ affectedRows: 1 }));
    await new SqlBffRecords(wet).erasePerson({ userIds: [7], logins: ["ann"], names: ["Ann Lee"] }, "erased-person-5", false);
    const statements = wet.sql.map((q) => q.sql);
    for (const table of ["bff_sessions", "bff_user_prefs", "bff_mfa", "bff_mfa_recovery", "bff_password_resets", "bff_drafts"]) {
      assert.ok(statements.some((s) => s.startsWith(`DELETE FROM ${table} `)), table);
    }
    const audit = wet.sql.find((q) => q.sql.startsWith("UPDATE bff_sign_in_audit"))!;
    assert.match(audit.sql, /SET login = \?, address = NULL, detail = NULL/);
    assert.equal(audit.values[0], "erased-person-5");
    assert.ok(statements.some((s) => s.startsWith("UPDATE bff_worklogs SET agent_name")));
  });

  it("expires by each table's own kind of timestamp", async () => {
    const pool = new FakePool(() => ({ affectedRows: 4 }));
    const records = new SqlBffRecords(pool);
    const cutoff = new Date("2026-01-01T00:00:00Z");
    assert.equal(await records.expire("signInAudit", cutoff, false), 4);
    await records.expire("importReports", cutoff, false);
    assert.deepEqual(pool.sql[0], { sql: "DELETE FROM bff_sign_in_audit WHERE at < ?", values: [cutoff.getTime()] });
    assert.deepEqual(pool.sql[1]!.values, ["2026-01-01T00:00:00.000Z"]);
  });

  it("deletes a tenant's rows with the tenant record last", async () => {
    const pool = new FakePool(() => ({ affectedRows: 1 }));
    await new SqlBffRecords(pool).deleteTenant("acme", false);
    assert.equal(pool.sql.at(-1)!.sql, "DELETE FROM bff_tenants WHERE id = ?");
    assert.ok(pool.sql.every((q) => q.values[0] === "acme"));
  });
});

const PERSON = { class: "Person", id: 5, fields: { name: "Lee", first_name: "Ann", email: "ann@acme.test", status: "active" } };

function subjectFake(): FakeItopClient {
  return new FakeItopClient()
    .on("core/get", (params) => {
      const key = String(params["key"]);
      if (key.startsWith("SELECT Person")) return getResponse([PERSON]);
      if (key.startsWith("SELECT User "))
        return getResponse([{ class: "UserLocal", id: 9, fields: { login: "ann", status: "enabled", password: "hunter2" } }]);
      if (key.startsWith("SELECT UserRequest"))
        return getResponse([{ class: "UserRequest", id: 31, fields: { ref: "R-000031", title: "VPN" } }]);
      return getResponse([]);
    })
    .on("core/update", { code: 0, message: "", objects: null });
}

describe("SubjectRequestService (DPP-10)", () => {
  function service(fake: FakeItopClient, records = new FakeRecords()) {
    const sessions = new MemorySessionStore(3_600_000, 3_600_000);
    const mfa = new MemoryMfaStore();
    const svc = new SubjectRequestService(fake.asClient(), records, sessions, mfa, () => new Date("2026-12-04T00:00:00Z"));
    return { svc, records, sessions, mfa };
  }

  it("finds a person by email, quoting it safely", async () => {
    const fake = subjectFake();
    const { svc } = service(fake);
    const [match] = await svc.find("ann@acme.test' OR 1=1");
    assert.equal(match!.name, "Ann Lee");
    assert.match(String(fake.calls[0]!.params["key"]), /email = 'ann@acme\.test\\' OR 1=1'/);
  });

  it("exports everything held, without account secrets", async () => {
    const { svc, records } = service(subjectFake());
    const bundle = await svc.export(5);
    assert.equal(bundle.person["email"], "ann@acme.test");
    assert.equal(bundle.accounts[0]!["login"], "ann");
    assert.ok(!("password" in bundle.accounts[0]!));
    assert.equal(bundle.ticketsAsCaller[0]!["ref"], "R-000031");
    assert.deepEqual(Object.keys(bundle.platform), ["bff_user_prefs"]);
    assert.deepEqual(records.calls, ["exportPerson 9 ann"]);
  });

  it("corrects only the listed fields", async () => {
    const fake = subjectFake();
    const { svc } = service(fake);
    await assert.rejects(svc.correct(5, { org_id: "3" } as never), /cannot be corrected/);
    await assert.rejects(svc.correct(5, {}), /Nothing to correct/);
    await assert.rejects(svc.correct(5, { name: " " }), /cannot be empty/);
    await svc.correct(5, { email: " ann.lee@acme.test " });
    const update = fake.calls.find((c) => c.verb === "core/update")!;
    assert.deepEqual(update.params["fields"], { email: "ann.lee@acme.test" });
    assert.equal(update.params["class"], "Person");
  });

  it("refuses an erasure without the person's id as confirmation", async () => {
    const { svc } = service(subjectFake());
    await assert.rejects(svc.anonymise(5, { confirm: "6", dryRun: false }), /confirm/);
  });

  it("a dry run changes nothing and lists the tickets to review", async () => {
    const fake = subjectFake();
    const { svc, records } = service(fake);
    const report = await svc.anonymise(5, { confirm: "5", dryRun: true });
    assert.ok(!fake.calls.some((c) => c.verb === "core/update"));
    assert.deepEqual(report.reviewTickets, ["R-000031"]);
    assert.deepEqual(records.calls, ["erasePerson 9 erased-person-5 true"]);
  });

  it("anonymises the person, disables and renames the accounts, signs them out", async () => {
    const fake = subjectFake();
    const { svc, sessions, mfa } = service(fake);
    const sid = await sessions.create({ userId: 9, login: "ann" } as never);
    await mfa.put({ userId: 9, login: "ann", secret: "S", enrolledAt: 1 } as never, []);
    const report = await svc.anonymise(5, { confirm: "5", dryRun: false });
    const updates = fake.calls.filter((c) => c.verb === "core/update");
    assert.deepEqual(updates[0]!.params["fields"], { status: "disabled", login: "erased-person-5-9" });
    const person = updates[1]!.params["fields"] as Record<string, string>;
    assert.equal(person["name"], "Erased");
    assert.equal(person["email"], "");
    assert.equal(person["status"], "inactive");
    assert.equal(await sessions.get(sid), undefined);
    assert.equal(await mfa.get(9), undefined);
    assert.equal(report.pseudonym, "erased-person-5");
  });
});

describe("CustomerExportService (BKP-13)", () => {
  function exportFake(): FakeItopClient {
    return new FakeItopClient().on("core/get", (params) => {
      const cls = String(params["class"]);
      const page = Number(params["page"]);
      if (cls === "Ticket") {
        // Two pages: a full one of 500, then 1.
        const n = page === 1 ? 500 : page === 2 ? 1 : 0;
        return getResponse(
          Array.from({ length: n }, (_, i) => ({
            class: "UserRequest",
            id: (page - 1) * 500 + i + 1,
            fields: { ref: `R-${i}`, title: i === 0 ? "=cmd|' /C calc'!A0" : "VPN", contacts_list: [{ contact_id: 5 }] },
          })),
        );
      }
      if (cls === "Attachment" && page === 1) {
        return getResponse([
          {
            class: "Attachment",
            id: 77,
            fields: {
              item_class: "UserRequest",
              item_id: 1,
              creation_date: "2026-11-01 10:00:00",
              contents: { data: Buffer.from("hello").toString("base64"), filename: "../../etc/passwd", mimetype: "text/plain" },
            },
          },
        ]);
      }
      if (cls === "Organization" && page === 1) return getResponse([{ class: "Organization", id: 12, fields: { name: "Acme" } }]);
      return getResponse([]);
    });
  }

  it("writes every type as JSON and CSV, attachments as files, and a manifest with checksums", async () => {
    const fake = exportFake();
    const records = new FakeRecords();
    const sink = new MemorySink();
    const manifest = await new CustomerExportService(fake.asClient(), records, () => new Date("2026-12-04T00:00:00Z")).run(sink, {
      orgIds: [12, 13],
      tenantId: "acme",
      customer: "Acme Ltd",
    });

    for (const type of EXPORT_TYPES) {
      assert.ok(sink.files.has(`records/${type.cls}.json`), type.cls);
      assert.ok(sink.files.has(`records/${type.cls}.csv`), type.cls);
    }
    assert.equal(manifest.counts["Ticket"], 501);
    assert.equal(manifest.counts["Organization"], 1);
    assert.equal(manifest.attachments, 1);

    // Every query is limited to the customer's organisations.
    const keys = fake.calls.map((c) => String(c.params["key"]));
    assert.ok(keys.includes("SELECT Organization WHERE id IN (12, 13)"));
    assert.ok(keys.includes("SELECT Ticket WHERE org_id IN (12, 13)"));
    assert.ok(keys.includes("SELECT Attachment WHERE item_org_id IN (12, 13)"));
    // Accounts never with their passwords.
    const userCall = fake.calls.find((c) => c.params["class"] === "User")!;
    assert.doesNotMatch(String(userCall.params["output_fields"]), /password|\*/);

    // The attachment, decoded, under a safe name.
    const attachment = [...sink.files.keys()].find((p) => p.startsWith("attachments/"))!;
    assert.equal(attachment, `attachments/UserRequest/1/77-${safeFileName("../../etc/passwd")}`);
    assert.ok(!attachment.slice("attachments/".length).split("/").includes(".."));
    assert.equal(sink.files.get(attachment)!.toString(), "hello");

    // Platform rows for the tenant; empty tables are left out.
    assert.ok(sink.files.has("platform/bff_tenant_branding.json"));
    assert.ok(!sink.files.has("platform/bff_drafts.json"));

    // Checksums match the bytes; the manifest itself is not listed in itself.
    for (const file of manifest.files) {
      assert.equal(createHash("sha256").update(sink.files.get(file.path)!).digest("hex"), file.sha256, file.path);
    }
    assert.equal(createHash("sha256").update(sink.files.get("manifest.json")!).digest("hex"), manifestDigest(manifest));

    // CSV: formulas defused, nested values as JSON.
    const csv = sink.files.get("records/Ticket.csv")!.toString();
    assert.ok(csv.startsWith("\uFEFFid,class,ref,title,contacts_list"));
    assert.match(csv, /'=cmd/);
    assert.match(csv, /"\[\{""contact_id"":5\}\]"/);
  });

  it("exports everything with no organisations given, and skips attachments on request", async () => {
    const fake = exportFake();
    const sink = new MemorySink();
    await new CustomerExportService(fake.asClient(), new FakeRecords()).run(sink, { attachments: false });
    const keys = fake.calls.map((c) => String(c.params["key"]));
    assert.ok(keys.includes("SELECT Ticket"));
    assert.ok(!fake.calls.some((c) => c.params["class"] === "Attachment"));
    assert.ok(![...sink.files.keys()].some((p) => p.startsWith("platform/")));
  });

  it("an empty organisation list matches nothing rather than everything", async () => {
    const fake = exportFake();
    await new CustomerExportService(fake.asClient(), new FakeRecords()).run(new MemorySink(), { orgIds: [], attachments: false });
    assert.ok(fake.calls.every((c) => / IN \(-1\)$/.test(String(c.params["key"]))));
  });

  it("makes safe file names and refuses to write outside the folder", async () => {
    assert.equal(safeFileName('a<b>:c"d/e\\f|g?h*.txt'), "a_b_c_d_e_f_g_h_.txt");
    assert.equal(safeFileName(".htaccess"), "_htaccess");
    assert.equal(safeFileName(""), "file");
    await assert.rejects(new DirectorySink("D:/nowhere-export").write("../escape.txt", "x"), /outside/);
  });

  it("CSV lists the union of fields", () => {
    const csv = recordsToCsv([
      { class: "A", id: 1, code: 0, message: "", fields: { a: 1 } },
      { class: "A", id: 2, code: 0, message: "", fields: { b: null } },
    ]);
    assert.equal(csv, "\uFEFFid,class,a,b\r\n1,A,1,\r\n2,A,,\r\n".replace(/\r\n/g, csv.includes("\r\n") ? "\r\n" : "\n"));
  });
});

describe("ContractEndService (BKP-14)", () => {
  const now = () => new Date("2027-02-15T09:00:00Z");

  it("plans by counting, and refuses to run without organisations", async () => {
    const fake = new FakeItopClient().on("core/get", found(3));
    const records = new FakeRecords();
    const service = new ContractEndService(fake.asClient(), records, now);
    const plan = await service.plan([12], "acme");
    assert.equal(plan.records["Ticket"], 3);
    assert.deepEqual(plan.platform, { bff_documents: 3 });
    assert.deepEqual(records.calls, ["deleteTenant acme true"]);
    assert.ok(fake.calls.every((c) => c.as === "service"));
    await assert.rejects(service.plan([], null), /No organisations/);
  });

  it("refuses a confirmation that does not repeat the tenant", async () => {
    const service = new ContractEndService(new FakeItopClient().on("core/get", found(1)).asClient(), new FakeRecords(), now);
    await assert.rejects(service.delete([12], "acme", "acm"), /type acme/);
    await assert.rejects(service.delete([12, 13], null, "12"), /type 12,13/);
  });

  it("deletes dependants first, then the platform rows, and recounts", async () => {
    let deleted = false;
    const fake = new FakeItopClient()
      .on("core/get", () => found(deleted ? 0 : 2))
      .on("core/delete", (params) => {
        if (params["class"] === "Organization") deleted = true;
        return {
          code: 0,
          message: "",
          objects: {
            [`${params["class"]}::1`]: { code: 0, message: "", class: String(params["class"]), key: "1", fields: {} },
            [`${params["class"]}::2`]: { code: 0, message: "", class: String(params["class"]), key: "2", fields: {} },
          },
        };
      });
    const records = new FakeRecords();
    const service = new ContractEndService(fake.asClient(), records, now);
    const result = await service.delete([12], "acme", "acme");
    const order = fake.calls.filter((c) => c.verb === "core/delete").map((c) => c.params["class"]);
    assert.deepEqual(order, DELETION_ORDER.map((d) => d.cls));
    assert.ok(fake.calls.filter((c) => c.verb === "core/delete").every((c) => c.params["simulate"] === false && c.as === "service"));
    assert.equal(result.deleted.records["Ticket"], 2);
    assert.ok(Object.values(result.remaining).every((n) => n === 0));
    assert.ok(records.calls.includes("deleteTenant acme false"));

    const certificate = service.certificate({
      customer: "Acme Ltd",
      tenantId: "acme",
      organizations: [12],
      contractEnd: "2027-01-31",
      exportManifestSha256: "ab".repeat(32),
      exportedAt: "2027-02-01T00:00:00.000Z",
      performedBy: "Ops Lead",
      result,
      backupRetentionDays: 90,
    });
    assert.equal(certificate.complete, true);
    assert.equal(certificate.certificateId, "DEL-20270215-acme");
    assert.equal(certificate.backupsExpireBy, "2027-05-16");
    const { sha256, ...body } = certificate;
    assert.equal(createHash("sha256").update(JSON.stringify(body)).digest("hex"), sha256);
    const md = certificateMarkdown(certificate);
    assert.match(md, /\| Ticket \| 2 \| 0 \|/);
    assert.match(md, /Complete \| yes/);
  });

  it("an incomplete deletion yields a certificate marked invalid", async () => {
    const fake = new FakeItopClient()
      .on("core/get", found(1))
      .on("core/delete", { code: 0, message: "", objects: { "Organization::12": { code: 100, message: "has children", class: "Organization", key: "12", fields: {} } } });
    const service = new ContractEndService(fake.asClient(), new FakeRecords(), now);
    const result = await service.delete([12], null, "12");
    assert.ok(result.errors.some((e) => /has children/.test(e)));
    const certificate = service.certificate({
      customer: "Acme",
      tenantId: null,
      organizations: [12],
      contractEnd: "2027-01-31",
      exportManifestSha256: null,
      exportedAt: null,
      performedBy: "Ops",
      result,
      backupRetentionDays: 35,
    });
    assert.equal(certificate.complete, false);
    assert.match(certificate.statement, /INCOMPLETE/);
  });
});

describe("data-rights routes", () => {
  function app(fake: FakeItopClient, records = new FakeRecords()) {
    const built = buildApp(testConfig(), {
      client: fake.asClient(),
      schema: sampleSchema(),
      navigation: sampleNavigation(sampleSchema()),
      dashboards: sampleDashboards(fake.asClient(), sampleSchema()),
      bffRecords: records,
    });
    after(async () => {
      await built.app.close();
    });
    return built.app;
  }

  it("GET /api/admin/retention reports without removing", async () => {
    const records = new FakeRecords();
    const response = await app(new FakeItopClient(), records).inject({ method: "GET", url: "/api/admin/retention" });
    assert.equal(response.statusCode, 200);
    const body = response.json() as { report: { dryRun: boolean; rules: unknown[] } };
    assert.equal(body.report.dryRun, true);
    assert.equal(body.report.rules.length, 5);
    assert.ok(!records.calls.some((c) => c.endsWith("false")));
  });

  it("POST /api/admin/retention/run applies", async () => {
    const records = new FakeRecords();
    records.due = { drafts: 1 };
    const response = await app(new FakeItopClient(), records).inject({ method: "POST", url: "/api/admin/retention/run" });
    assert.equal(response.statusCode, 200);
    assert.ok(records.calls.includes("expire drafts false"));
  });

  it("finds, exports and erases a person", async () => {
    const fake = subjectFake();
    const server = app(fake);
    const found = await server.inject({ method: "GET", url: "/api/admin/data-subjects?email=ann@acme.test" });
    assert.equal(found.statusCode, 200);
    assert.equal((found.json() as { items: { id: number }[] }).items[0]!.id, 5);

    const exported = await server.inject({ method: "GET", url: "/api/admin/data-subjects/5/export" });
    assert.equal(exported.statusCode, 200);
    assert.match(String(exported.headers["content-disposition"]), /person-5-/);

    const bad = await server.inject({ method: "PATCH", url: "/api/admin/data-subjects/5", payload: { org_id: "1" } });
    assert.equal(bad.statusCode, 400);

    const dry = await server.inject({ method: "POST", url: "/api/admin/data-subjects/5/erase", payload: { confirm: "5" } });
    assert.equal(dry.statusCode, 200);
    assert.equal((dry.json() as { dryRun: boolean }).dryRun, true, "dry run by default");
    assert.ok(!fake.calls.some((c) => c.verb === "core/update"));
  });
});
