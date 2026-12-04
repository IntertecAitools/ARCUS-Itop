import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, it } from "node:test";

import { CustomerExportService, MemorySink } from "../src/platform/data-rights/customer-export.js";
import { CustomerImportService, MapSource } from "../src/platform/data-rights/customer-import.js";
import { SelfServiceExport, untarGz } from "../src/platform/data-rights/self-service-export.js";
import type { BffRecords } from "../src/platform/data-rights/bff-records.js";
import { runAs } from "../src/core/request-context.js";
import { MemoryDocStore } from "../src/shared/doc-store.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, getResponse } from "./helpers.js";

/**
 * BKP-13: a customer's full export loads into an empty install and, exported
 * again from there, holds the same data. Ids change; everything a person
 * entered, every link between records, and every attached file survives.
 */
const schema = CmdbSchema.fromFile(fileURLToPath(new URL("../../cmdb-schema/cmdb-schema.json", import.meta.url)));

interface Row {
  class: string;
  id: number;
  fields: Record<string, unknown>;
}

/** An engine in memory: core/get on a class (and its subclasses), core/create, core/update. */
class MiniEngine extends FakeItopClient {
  rows: Row[] = [];
  private nextId = 1000;

  constructor(seed: Row[] = []) {
    super();
    this.rows = seed.map((r) => ({ ...r, fields: { ...r.fields } }));
    this.on("core/get", (p) => {
      const oql = String(p["key"]);
      const m = /^SELECT (\w+)(?: WHERE (\w+) IN \(([^)]*)\))?$/.exec(oql);
      if (!m) throw new Error(`MiniEngine cannot answer ${oql}`);
      const [, cls, attr, list] = m;
      const ids = list?.split(",").map((s) => Number(s.trim()));
      const page = Number(p["page"] ?? 1);
      const limit = Number(p["limit"] ?? 1000);
      const hits = this.rows.filter(
        (r) =>
          schema.lineage(r.class).includes(cls!) &&
          (!attr || ids!.includes(Number(attr === "id" ? r.id : r.fields[attr]))),
      );
      return getResponse(hits.slice((page - 1) * limit, page * limit).map((r) => ({ class: r.class, id: r.id, fields: { ...r.fields } })));
    });
    this.on("core/create", (p) => {
      const id = this.nextId++;
      const fields = { ...(p["fields"] as Record<string, unknown>) };
      if (p["class"] === "Attachment") {
        const item = this.rows.find((r) => r.id === Number(fields["item_id"]));
        fields["item_org_id"] = item?.fields["org_id"] ?? 0;
      }
      this.rows.push({ class: String(p["class"]), id, fields });
      return getResponse([{ class: String(p["class"]), id, fields: { id: String(id) } }]);
    });
    this.on("core/update", (p) => {
      const row = this.rows.find((r) => r.id === Number(p["key"]))!;
      Object.assign(row.fields, p["fields"]);
      return getResponse([{ class: row.class, id: row.id, fields: { id: String(row.id) } }]);
    });
  }
}

const noRecords: BffRecords = { exportTenant: async () => ({}) } as unknown as BffRecords;

function source(): MiniEngine {
  return new MiniEngine([
    { class: "Organization", id: 3, fields: { name: "Acme", code: "ACME" } },
    { class: "Organization", id: 4, fields: { name: "Acme Labs", parent_id: 3 } },
    { class: "Location", id: 7, fields: { name: "Dubai HQ", city: "Dubai", org_id: 3 } },
    { class: "Person", id: 50, fields: { name: "Haddad", first_name: "Ana", email: "ana@acme.test", org_id: 3, location_id: 7 } },
    { class: "Person", id: 51, fields: { name: "Saleh", first_name: "Bo", email: "bo@acme.test", org_id: 4, manager_id: 50 } },
    { class: "Server", id: 80, fields: { name: "srv-db-01", org_id: 3, location_id: 7, ram: "64" } },
    {
      class: "UserRequest",
      id: 12,
      fields: {
        ref: "R-000012",
        title: "VPN down",
        description: "<p>Cannot connect</p>",
        org_id: 3,
        caller_id: 51,
        status: "assigned",
        urgency: "2",
        public_log: { entries: [{ date: "2026-12-01 09:00:00", user_login: "ana", message: "Looking" }] },
      },
    },
    { class: "UserRequest", id: 13, fields: { ref: "R-000013", title: "Follow-up", org_id: 4, caller_id: 50, parent_request_id: 12 } },
    {
      class: "Attachment",
      id: 900,
      fields: {
        item_class: "UserRequest",
        item_id: 12,
        item_org_id: 3,
        creation_date: "2026-12-01 09:05:00",
        contents: { data: Buffer.from("trace output").toString("base64"), filename: "trace.txt", mimetype: "text/plain" },
      },
    },
  ]);
}

/** A record as a person sees it: its own values, links by the name of what they point at. */
function comparable(files: Map<string, Buffer>): Record<string, unknown[]> {
  const read = (cls: string) => JSON.parse(files.get(`records/${cls}.json`)!.toString("utf8")) as Row[];
  const all = ["Organization", "Location", "Contact", "Ticket", "FunctionalCI"].flatMap(read);
  const nameOf = new Map(all.map((r) => [r.id, String(r.fields["name"] ?? r.fields["title"])]));
  const keep = ["name", "code", "city", "first_name", "email", "ram", "title", "description", "urgency"];
  const links = ["parent_id", "org_id", "location_id", "manager_id", "caller_id", "parent_request_id"];
  const out: Record<string, unknown[]> = {};
  for (const cls of ["Organization", "Location", "Contact", "Ticket", "FunctionalCI"]) {
    out[cls] = read(cls)
      .map((r) => ({
        class: r.class,
        ...Object.fromEntries(keep.filter((k) => r.fields[k] !== undefined).map((k) => [k, r.fields[k]])),
        ...Object.fromEntries(links.filter((k) => r.fields[k]).map((k) => [k, nameOf.get(Number(r.fields[k]))])),
      }))
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }
  const attachments = JSON.parse(files.get("records/Attachment.json")!.toString("utf8")) as Record<string, unknown>[];
  out["Attachment"] = attachments.map((a) => ({
    on: nameOf.get(Number(a["item_id"])),
    filename: a["filename"],
    bytes: files.get(String(a["path"]))?.toString("utf8"),
  }));
  return out;
}

describe("customer export round trip (BKP-13)", () => {
  it("export -> import into an empty install -> export again holds the same data", async () => {
    const first = new MemorySink();
    await new CustomerExportService(source().asClient(), noRecords).run(first, { orgIds: [3, 4], customer: "Acme" });

    const target = new MiniEngine();
    const report = await new CustomerImportService(target.asClient(), schema).run(new MapSource(first.files));
    assert.deepEqual(report.created, { Organization: 2, Location: 1, Contact: 2, FunctionalCI: 1, Ticket: 2 });
    assert.equal(report.attachments, 1);
    assert.equal(report.unresolvedLinks, 0);
    // Accounts never travel; the lifecycle status is noted, not forced.
    const created = target.calls.filter((c) => c.verb === "core/create" && c.params["class"] === "UserRequest");
    assert.match(String(created[0]!.params["comment"]), /was #12, status assigned/);
    assert.equal((created[0]!.params["fields"] as Record<string, unknown>)["ref"], undefined);
    assert.match(String((created[0]!.params["fields"] as Record<string, unknown>)["public_log"]), /ana\]\nLooking/);

    const newOrgs = Object.values(report.idMap["Organization"]!);
    const second = new MemorySink();
    await new CustomerExportService(target.asClient(), noRecords).run(second, { orgIds: newOrgs, customer: "Acme" });

    assert.deepEqual(comparable(second.files), comparable(first.files));
  });

  it("refuses a damaged or edited export before writing anything", async () => {
    const sink = new MemorySink();
    await new CustomerExportService(source().asClient(), noRecords).run(sink, { orgIds: [3, 4] });
    const tampered = new Map(sink.files);
    tampered.set("records/Ticket.json", Buffer.from(sink.files.get("records/Ticket.json")!.toString("utf8").replace("VPN down", "VPN up")));
    const target = new MiniEngine();
    await assert.rejects(new CustomerImportService(target.asClient(), schema).run(new MapSource(tampered)), /does not match its checksum/);
    const missing = new Map(sink.files);
    missing.delete("records/Contact.json");
    await assert.rejects(new CustomerImportService(target.asClient(), schema).run(new MapSource(missing)), /incomplete/);
    assert.equal(target.calls.filter((c) => c.verb !== "core/get").length, 0);
  });

  it("a dry run plans without writing", async () => {
    const sink = new MemorySink();
    await new CustomerExportService(source().asClient(), noRecords).run(sink, { orgIds: [3, 4] });
    const target = new MiniEngine();
    const report = await new CustomerImportService(target.asClient(), schema).run(new MapSource(sink.files), { dryRun: true });
    assert.equal(report.created["Ticket"], 2);
    assert.equal(target.rows.length, 0);
  });
});

describe("admin self-service export (BKP-13)", () => {
  const dir = mkdtempSync(join(tmpdir(), "arcus-export-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const acme = { id: "acme", name: "Acme", orgIds: [3, 4] };
  const admin = { userId: 1, login: "acme-admin", contactId: 0, name: "Admin", email: "", kind: "staff" as const, profiles: ["Administrator"], isAdmin: true, allowedOrgIds: [], orgId: 3 };

  it("an administrator starts the export, sees it ready and downloads a .tar.gz that imports cleanly", async () => {
    const docs = new MemoryDocStore();
    const svc = new SelfServiceExport(new CustomerExportService(source().asClient(), noRecords), docs, dir);
    const job = await runAs(admin, () => svc.start(true), acme);
    assert.equal(job.status, "running");
    assert.equal(job.tenantId, "acme");
    let ready = job;
    for (let i = 0; i < 100 && ready.status === "running"; i++) {
      await new Promise((r) => setTimeout(r, 20));
      ready = await runAs(admin, () => svc.get(true, job.id), acme);
    }
    assert.equal(ready.status, "ready", ready.error);
    assert.equal(ready.counts?.["Ticket"], 2);
    const { stream } = await runAs(admin, () => svc.download(true, job.id), acme);
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(c as Buffer);
    const files = untarGz(Buffer.concat(chunks));
    assert.ok(files.has("manifest.json"));
    const report = await new CustomerImportService(new MiniEngine().asClient(), schema).run(new MapSource(files), { dryRun: true });
    assert.equal(report.created["Contact"], 2);

    // Another customer's administrator cannot see or fetch it.
    const globex = { id: "globex", name: "Globex", orgIds: [9] };
    await assert.rejects(runAs(admin, () => svc.download(true, job.id), globex), /No such export/);
    // An operator with no customer bound on a multi-tenant platform is sent to the command line.
    await assert.rejects(runAs(admin, () => svc.start(true)), /command line/);
  });
});
