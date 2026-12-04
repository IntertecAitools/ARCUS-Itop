import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { AppError } from "../src/core/errors.js";
import { DataImportService, legacyMarker, MemoryImportReportStore } from "../src/modules/data-import/index.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, getResponse } from "./helpers.js";

/** The real datamodel: FAQ, UserRequest and Incident are not in the sample schema. */
const schema = CmdbSchema.fromFile(fileURLToPath(new URL("../../cmdb-schema/cmdb-schema.json", import.meta.url)));

const service = (fake: FakeItopClient) =>
  new DataImportService(fake.asClient(), schema, new MemoryImportReportStore(), "Europe/Paris");

describe("import kinds", () => {
  it("offers knowledge articles and historical tickets, with template columns", () => {
    const classes = service(new FakeItopClient()).classes();
    const faq = classes.find((c) => c.name === "FAQ");
    assert.equal(faq?.kind, "knowledge");
    assert.deepEqual(faq?.defaultKeys, ["title"]);
    assert.deepEqual(faq?.template, ["title", "summary", "description", "category_id->name", "key_words", "error_code"]);
    assert.equal(classes.find((c) => c.name === "KnownError")?.kind, "knowledge");
    const requests = classes.find((c) => c.name === "UserRequest");
    assert.equal(requests?.kind, "historical_tickets");
    assert.deepEqual(requests?.defaultKeys, ["legacy_ref"]);
    assert.equal(requests?.template[0], "legacy_ref");
    assert.deepEqual(requests?.extraFields?.map((f) => f.code), ["legacy_ref"]);
    assert.ok(requests?.allowedFields?.includes("close_date"));
    assert.ok(!requests?.allowedFields?.includes("sla_tto_passed"));
    assert.equal(classes.find((c) => c.name === "Incident")?.kind, "historical_tickets");
  });
});

/* ------------------------------------------------------------------------- *
 * Knowledge articles
 * ------------------------------------------------------------------------- */

function faqFake(): FakeItopClient {
  return new FakeItopClient()
    .on("core/get", (params) => {
      const key = String(params["key"]);
      if (key.startsWith("SELECT FAQCategory")) {
        return getResponse([{ class: "FAQCategory", id: 7, fields: { name: "Accounts" } }]);
      }
      if (key.startsWith("SELECT FAQ")) {
        return getResponse([
          { class: "FAQ", id: 1, fields: { title: "Reset your password", summary: "Old summary", category_id: "7", category_id_friendlyname: "Accounts" } },
        ]);
      }
      throw new Error(`unexpected ${key}`);
    })
    .on("core/create", getResponse([{ class: "FAQ", id: 30, fields: {} }]))
    .on("core/update", getResponse([{ class: "FAQ", id: 1, fields: {} }]));
}

const FAQ_REQUEST = {
  fileName: "kb.csv",
  columns: ["title", "summary", "description", "category_id->name", "key_words"],
  keys: ["title"],
  rows: [
    ["Reset your password", "Use the self-service portal", "<p>Steps</p>", "Accounts", "password"], // update
    ["Map a printer", "Printers by floor", "<p>Open Settings</p>", "accounts", "printer"], // create
    ["VPN drops", "Check the MTU", "", "Networking", ""], // unknown category
    ["", "No title", "", "Accounts", ""], // empty key
  ],
};

describe("knowledge article import", () => {
  it("previews FAQs matched on title, with their category by name and per-row errors", async () => {
    const fake = faqFake();
    const plan = await service(fake).plan("FAQ", FAQ_REQUEST);
    assert.deepEqual(plan.summary, { create: 1, update: 1, unchanged: 0, error: 2 });
    const [update, create, noCategory, noTitle] = plan.rows;
    assert.equal(update?.id, 1);
    assert.ok(update?.changes.some((c) => c.field === "summary" && c.to === "Use the self-service portal"));
    assert.equal(create?.action, "create");
    assert.match(noCategory?.errors[0] ?? "", /No FAQCategory has name "Networking"/);
    assert.match(noTitle?.errors[0] ?? "", /key column "title" is empty/);
    assert.ok(fake.calls.every((c) => c.verb === "core/get"));
  });

  it("writes the articles the knowledge base reads", async () => {
    const fake = faqFake();
    const report = await service(fake).run("FAQ", FAQ_REQUEST);
    assert.deepEqual(report.summary, { created: 1, updated: 1, unchanged: 0, error: 2 });
    const create = fake.calls.find((c) => c.verb === "core/create");
    assert.equal(create?.params["class"], "FAQ");
    assert.deepEqual(create?.params["fields"], {
      title: "Map a printer",
      summary: "Printers by floor",
      description: "<p>Open Settings</p>",
      category_id: 7,
      key_words: "printer",
    });
  });
});

/* ------------------------------------------------------------------------- *
 * Historical tickets
 * ------------------------------------------------------------------------- */

/** An iTop that remembers the tickets it created, so a second run can be checked for duplicates. */
function ticketFake(cls = "UserRequest") {
  const tickets: { id: number; description: string; fields: Record<string, unknown> }[] = [
    { id: 500, description: `Printer jam\n\n${legacyMarker("OLD-2")}`, fields: {} },
  ];
  let nextId = 900;
  const fake = new FakeItopClient()
    .on("core/get", (params) => {
      const key = String(params["key"]);
      if (key.startsWith("SELECT Organization")) return getResponse([{ class: "Organization", id: 3, fields: { name: "Acme" } }]);
      if (key.startsWith("SELECT Person")) return getResponse([{ class: "Person", id: 40, fields: { email: "ann@acme.test" } }]);
      if (key.startsWith(`SELECT ${cls}`)) {
        const markers = [...key.matchAll(/LIKE '%(\[Imported ticket ref: [^\]]+\])%'/g)].map((m) => m[1]!);
        const found = tickets.filter((t) => markers.some((m) => t.description.includes(m)));
        return getResponse(found.map((t) => ({ class: cls, id: t.id, fields: { description: t.description } })));
      }
      throw new Error(`unexpected ${key}`);
    })
    .on("core/create", (params) => {
      const fields = params["fields"] as Record<string, unknown>;
      nextId += 1;
      tickets.push({ id: nextId, description: String(fields["description"]), fields });
      return getResponse([{ class: cls, id: nextId, fields: {} }]);
    });
  return { fake, tickets };
}

const TICKET_COLUMNS = [
  "legacy_ref",
  "title",
  "description",
  "org_id->name",
  "caller_id->email",
  "start_date",
  "resolution_date",
  "close_date",
  "status",
  "resolution_code",
  "solution",
];

const TICKET_REQUEST = {
  fileName: "old-tickets.csv",
  columns: TICKET_COLUMNS,
  keys: [],
  rows: [
    ["OLD-1", "Laptop slow", "Very slow since update", "Acme", "ann@acme.test", "2023-03-01 09:00", "2023-03-02 10:00", "2023-03-05 10:00", "closed", "software patch", "Rolled back the driver"], // create
    ["OLD-2", "Printer jam", "Jammed", "Acme", "ann@acme.test", "2023-01-01", "2023-01-02", "2023-01-03", "", "", ""], // already imported
    ["OLD-3", "Still open", "Open one", "Acme", "", "2023-04-01", "", "", "assigned", "", ""], // not a final state
    ["OLD-4", "No dates", "Missing start", "Acme", "", "", "2023-04-02", "", "", "", ""], // no start_date
    ["old-1", "Again", "Same ref, other case", "Acme", "", "2023-03-01", "2023-03-02", "", "", "", ""], // same ref as line 2
    ["OLD-5", "Resolved only", "Never closed", "Acme", "", "2023-05-01", "2023-05-02 08:00", "", "resolved", "", ""], // create, resolved
    ["", "No ref", "x", "Acme", "", "2023-01-01", "2023-01-02", "", "", "", ""], // empty ref
    ["OLD-6", "Backwards", "Closed before opened", "Acme", "", "2023-06-10", "2023-06-01", "", "", "", ""], // dates out of order
  ],
};

describe("historical ticket import", () => {
  it("previews closed and resolved tickets, skipping ones already imported, with per-row errors", async () => {
    const { fake } = ticketFake();
    const plan = await service(fake).plan("UserRequest", TICKET_REQUEST);
    assert.deepEqual(plan.keys, []);
    assert.deepEqual(plan.summary, { create: 2, update: 0, unchanged: 1, error: 5 });
    const [create, already, open, noStart, dup, resolved, noRef, backwards] = plan.rows;
    assert.equal(create?.action, "create");
    assert.equal(create?.key, "legacy_ref=OLD-1");
    assert.equal(already?.action, "unchanged");
    assert.equal(already?.id, 500);
    assert.match(open?.errors[0] ?? "", /resolved or closed, not "assigned"/);
    assert.match(noStart?.errors[0] ?? "", /start_date is empty/);
    assert.match(dup?.errors[0] ?? "", /Same legacy_ref as line 2/);
    assert.equal(resolved?.action, "create");
    assert.match(noRef?.errors[0] ?? "", /key column "legacy_ref" is empty/);
    assert.match(backwards?.errors[0] ?? "", /out of order/);

    // The dedupe query looks for the marker line.
    const lookup = fake.calls.find((c) => String(c.params["key"]).startsWith("SELECT UserRequest"));
    assert.match(String(lookup?.params["key"]), /description LIKE '%\[Imported ticket ref: OLD-1\]%'/);
  });

  it("creates each ticket once, directly in its final state with its old dates, and a re-run duplicates nothing", async () => {
    const { fake, tickets } = ticketFake();
    const imports = service(fake);
    const report = await imports.run("UserRequest", TICKET_REQUEST);
    assert.deepEqual(report.summary, { created: 2, updated: 0, unchanged: 1, error: 5 });

    const creates = fake.calls.filter((c) => c.verb === "core/create");
    assert.equal(creates.length, 2);
    const first = creates[0]!.params["fields"] as Record<string, unknown>;
    assert.equal(creates[0]!.params["class"], "UserRequest");
    assert.equal(first["status"], "closed");
    assert.equal(first["start_date"], "2023-03-01 09:00:00");
    assert.equal(first["resolution_date"], "2023-03-02 10:00:00");
    assert.equal(first["close_date"], "2023-03-05 10:00:00");
    assert.equal(first["org_id"], 3);
    assert.equal(first["caller_id"], 40);
    assert.equal(first["resolution_code"], "software patch");
    assert.equal(first["description"], `Very slow since update\n\n${legacyMarker("OLD-1")}`);
    assert.match(String(first["private_log"]), /imported from the previous tool \(reference OLD-1\).*no lifecycle transitions/);

    // Resolved: no close date.
    const second = creates[1]!.params["fields"] as Record<string, unknown>;
    assert.equal(second["status"], "resolved");
    assert.equal("close_date" in second, false);

    // The same file again: the two it created are found by their marker and skipped.
    const before = tickets.length;
    const again = await imports.run("UserRequest", TICKET_REQUEST);
    assert.deepEqual(again.summary, { created: 0, updated: 0, unchanged: 3, error: 5 });
    assert.equal(tickets.length, before);
    assert.equal(again.rows[0]?.id, 901);
  });

  it("imports incidents the same way", async () => {
    const { fake } = ticketFake("Incident");
    const report = await service(fake).run("Incident", { ...TICKET_REQUEST, rows: [TICKET_REQUEST.rows[0]!] });
    assert.equal(report.summary.created, 1);
    assert.equal(fake.calls.find((c) => c.verb === "core/create")?.params["class"], "Incident");
  });

  it("needs the previous reference, and only fields a closed ticket has", async () => {
    const imports = service(ticketFake().fake);
    const refused = (p: Promise<unknown>, pattern: RegExp) =>
      assert.rejects(p, (e: unknown) => e instanceof AppError && pattern.test(e.message));
    await refused(imports.plan("UserRequest", { columns: ["title"], keys: [], rows: [["x"]] }), /Map a column to "legacy_ref"/);
    await refused(
      imports.plan("UserRequest", { columns: ["legacy_ref", "sla_tto_passed"], keys: [], rows: [["A", "yes"]] }),
      /not a field a historical ticket is imported with/,
    );
    // legacy_ref is no column of other classes.
    await refused(imports.plan("FAQ", { columns: ["legacy_ref"], keys: [], rows: [["A"]] }), /can be imported/);
  });
});
