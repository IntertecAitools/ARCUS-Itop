import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { EXPORT_TYPES } from "../src/platform/data-rights/customer-export.js";
import { applyRestore, planRestore, readSnapshot, restorableFields, type Snapshot } from "../src/platform/data-rights/tenant-restore.js";
import { FakeItopClient, getResponse } from "./helpers.js";
import { realSchema } from "./product-helpers.js";

const empty = (): Snapshot => Object.fromEntries(EXPORT_TYPES.map((t) => [t.cls, []]));

function snapshots() {
  const before = empty();
  before["Organization"] = [{ id: 10, class: "Organization", fields: { name: "Acme HQ", status: "active", parent_id: 0 } }];
  before["Contact"] = [
    { id: 101, class: "Person", fields: { name: "Lee", first_name: "Ann", function: "Analyst", org_id: 10, org_name: "Acme HQ", manager_id: 0 } },
    { id: 102, class: "Person", fields: { name: "Chan", first_name: "Bo", function: "Engineer", org_id: 10, manager_id: 101 } },
    { id: 104, class: "Person", fields: { name: "Diaz", first_name: "Cy", function: "Lead", org_id: 10, manager_id: 102 } },
  ];
  before["Ticket"] = [
    { id: 501, class: "Incident", fields: { ref: "I-000501", title: "VPN down", description: "x", org_id: 10, caller_id: 102, status: "assigned", impact: "2", urgency: "2" } },
  ];
  const now = empty();
  now["Organization"] = before["Organization"];
  now["Contact"] = [
    { id: 101, class: "Person", fields: { name: "Lee", first_name: "Ann", function: "Manager", org_id: 10, org_name: "Acme HQ (renamed)", manager_id: 0 } },
    { id: 103, class: "Person", fields: { name: "New", first_name: "Joiner", function: "", org_id: 10, manager_id: 0 } },
  ];
  return { before, now };
}

function recordingClient() {
  const fake = new FakeItopClient();
  let next = 900;
  fake.on("core/create", (p) => getResponse([{ class: String(p["class"]), id: ++next, fields: { id: String(next) } }]));
  fake.on("core/update", (p) => getResponse([{ class: String(p["class"]), id: Number(p["key"]), fields: {} }]));
  return fake;
}

describe("tenant restore (BKP-08/09): the plan", () => {
  it("writes back only stored, writable fields (no lifecycle, reference or computed fields)", () => {
    const codes = restorableFields(realSchema(), "Incident").map((f) => f.code);
    assert.ok(codes.includes("title"));
    assert.ok(codes.includes("caller_id"));
    assert.ok(!codes.includes("status"));
    assert.ok(!codes.includes("ref"));
    assert.ok(!codes.includes("org_name"));
  });

  it("lists what was deleted, changed and created since the snapshot", () => {
    const { before, now } = snapshots();
    const plan = planRestore(realSchema(), before, now);
    const contact = plan.types.find((t) => t.type === "Contact")!;
    assert.deepEqual(contact.deleted.map((d) => d.id), [102, 104]);
    assert.deepEqual(contact.changed.map((c) => [c.id, c.fields.map((f) => f.code)]), [[101, ["function"]]]);
    assert.deepEqual(contact.created.map((c) => c.id), [103]);
    assert.equal(plan.types.find((t) => t.type === "Ticket")!.deleted[0]!.label, "I-000501");
    assert.deepEqual(plan.totals, { deleted: 3, changed: 1, created: 1 });
    assert.ok(plan.limits.length >= 3);
  });
});

describe("tenant restore (BKP-08/09): applying", () => {
  it("a dry run writes nothing", async () => {
    const { before, now } = snapshots();
    const fake = recordingClient();
    const r = await applyRestore(fake.asClient(), realSchema(), before, planRestore(realSchema(), before, now), { mode: "recreate-deleted", dryRun: true });
    assert.equal(fake.calls.length, 0);
    assert.equal(r.created.length, 3);
  });

  it("recreates deleted records, remapping keys between them, people before tickets", async () => {
    const { before, now } = snapshots();
    const fake = recordingClient();
    const r = await applyRestore(fake.asClient(), realSchema(), before, planRestore(realSchema(), before, now), { mode: "recreate-deleted", dryRun: false });
    assert.deepEqual(r.errors, []);
    const creates = fake.calls.filter((c) => c.verb === "core/create");
    assert.deepEqual(creates.map((c) => c.params["class"]), ["Person", "Person", "Incident"]);
    // Bo (102) is recreated as 901; Cy's manager and the incident's caller follow.
    const bo = creates[0]!.params["fields"] as Record<string, unknown>;
    assert.equal(bo["manager_id"], 101);
    const cy = creates[1]!.params["fields"] as Record<string, unknown>;
    assert.equal(cy["manager_id"], 901);
    const incident = creates[2]!.params["fields"] as Record<string, unknown>;
    assert.equal(incident["caller_id"], 901);
    assert.equal(incident["status"], undefined);
    assert.equal(incident["ref"], undefined);
    assert.equal(incident["org_id"], 10);
  });

  it("reverts changed fields only, for the ids asked", async () => {
    const { before, now } = snapshots();
    const fake = recordingClient();
    const r = await applyRestore(fake.asClient(), realSchema(), before, planRestore(realSchema(), before, now), { mode: "revert-changed", ids: [101], dryRun: false });
    assert.deepEqual(r.updated, [{ type: "Contact", class: "Person", id: 101, fields: ["function"] }]);
    assert.deepEqual(fake.calls[0]!.params["fields"], { function: "Analyst" });
  });

  it("copies a snapshot into a sandbox tenant with organisations mapped; refuses an unmapped one", async () => {
    const { before } = snapshots();
    const fake = recordingClient();
    await assert.rejects(applyRestore(fake.asClient(), realSchema(), before, planRestore(realSchema(), {}, empty()), { mode: "copy", dryRun: false }), /Map every organisation/);
    const r = await applyRestore(fake.asClient(), realSchema(), before, planRestore(realSchema(), {}, empty()), { mode: "copy", orgMap: { 10: 300 }, dryRun: false });
    assert.deepEqual(r.errors, []);
    const creates = fake.calls.filter((c) => c.verb === "core/create");
    assert.equal(creates.length, 4);
    assert.ok(creates.every((c) => (c.params["fields"] as Record<string, unknown>)["org_id"] === 300));
    // Bo's manager is Ann, copied first; Cy's manager Bo too.
    assert.equal((creates[1]!.params["fields"] as Record<string, unknown>)["manager_id"], 901);
    assert.equal((creates[2]!.params["fields"] as Record<string, unknown>)["manager_id"], 902);
  });

  it("reads a customer export folder as a snapshot", () => {
    const dir = mkdtempSync(join(tmpdir(), "snap-"));
    mkdirSync(join(dir, "records"));
    for (const { cls } of EXPORT_TYPES) writeFileSync(join(dir, "records", `${cls}.json`), "[]");
    assert.deepEqual(Object.keys(readSnapshot(dir)), EXPORT_TYPES.map((t) => t.cls));
    assert.throws(() => readSnapshot(tmpdir() + "/nope-" + Date.now()), /customer export/);
  });
});
