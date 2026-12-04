import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DataImportService,
  IMPORT_BATCH,
  MAX_IMPORT_ROWS,
  MemoryImportReportStore,
  type ImportProgress,
} from "../src/modules/data-import/index.js";
import type { ItopResult } from "../src/itop/types.js";
import { FakeItopClient, getResponse, sampleSchema } from "./helpers.js";

/**
 * A 10,000-row file through preview and import, against the fake iTop:
 * every row processed and reported on its own line, the writes run in
 * batches, lookups batched, and the whole thing quick enough not to be the
 * bottleneck (the real cost is iTop's ~0.1 s per write).
 */

const ROWS = 10_000;
/** Servers 1..1000 exist already; the first 500 as the file has them, the next 500 with another nb_u. */
const EXISTING = 1_000;

const serverName = (n: number) => `srv-${String(n).padStart(5, "0")}`;

function volumeFake(): { fake: FakeItopClient; stats: { serverQueries: number; creates: number } } {
  const stats = { serverQueries: 0, creates: 0 };
  let nextId = 100_000;
  const fake = new FakeItopClient()
    .on("core/get", (params) => {
      const key = String(params["key"]);
      if (key.startsWith("SELECT Organization")) {
        return getResponse([{ class: "Organization", id: 3, fields: { name: "Acme" } }]);
      }
      if (key.startsWith("SELECT Server")) {
        stats.serverQueries += 1;
        const names = [...key.matchAll(/name = '([^']+)'/g)].map((m) => m[1]!);
        const rows = names
          .map((name) => Number(name.slice(4)))
          .filter((n) => n >= 1 && n <= EXISTING)
          .map((n) => ({
            class: "Server",
            id: n,
            fields: { name: serverName(n), org_id: "3", org_id_friendlyname: "Acme", nb_u: n <= 500 ? "2" : "1", status: "production" },
          }));
        return getResponse(rows);
      }
      throw new Error(`unexpected ${key}`);
    })
    .on("core/create", (params) => {
      stats.creates += 1;
      const fields = params["fields"] as Record<string, unknown>;
      if (String(fields["name"]).endsWith("77")) return { code: 1, message: "Error: Not allowed to create" } as ItopResult;
      nextId += 1;
      return getResponse([{ class: "Server", id: nextId, fields: {} }]);
    })
    .on("core/update", (params) => getResponse([{ class: "Server", id: Number(params["key"]), fields: {} }]));
  return { fake, stats };
}

/** Every 250th row has an nb_u that is not a number. */
const badRow = (n: number) => n % 250 === 0;

function request() {
  const rows: string[][] = [];
  for (let n = 1; n <= ROWS; n += 1) rows.push([serverName(n), "Acme", badRow(n) ? "lots" : "2", "production"]);
  return {
    fileName: "servers-10k.csv",
    columns: ["name", "org_id->name", "nb_u", "status"],
    keys: ["name", "org_id->name"],
    rows,
  };
}

const service = (fake: FakeItopClient) =>
  new DataImportService(fake.asClient(), sampleSchema(), new MemoryImportReportStore(), "Europe/Paris");

describe("data import at volume", () => {
  it(`previews and imports ${ROWS.toLocaleString("en")} rows in batches, reporting every row`, async () => {
    const { fake, stats } = volumeFake();
    const imports = service(fake);
    const input = request();
    const errors = input.rows.filter((_, i) => badRow(i + 1)).length; // 40

    const t0 = performance.now();
    const plan = await imports.plan("Server", input);
    const previewMs = performance.now() - t0;
    assert.equal(plan.rows.length, ROWS);
    assert.deepEqual(plan.summary, { create: ROWS - EXISTING - (errors - 4), update: 500 - 2, unchanged: 500 - 2, error: errors });
    // Matching batched: one query per 100 distinct keys (rows with errors are not matched).
    assert.equal(stats.serverQueries, Math.ceil((ROWS - errors) / 100));
    assert.equal(fake.calls.filter((c) => c.verb !== "core/get").length, 0, "the preview writes nothing");

    const progress: ImportProgress[] = [];
    const t1 = performance.now();
    const report = await imports.run("Server", input, (p) => progress.push(p));
    const runMs = performance.now() - t1;

    // Every row processed, once, in file order.
    assert.equal(report.rows.length, ROWS);
    assert.equal(report.total, ROWS);
    assert.deepEqual(
      report.rows.map((r) => r.line),
      Array.from({ length: ROWS }, (_, i) => i + 2),
    );
    // Batched: progress after each batch of IMPORT_BATCH rows.
    const batches = Math.ceil(ROWS / IMPORT_BATCH);
    assert.equal(report.batches, batches);
    assert.equal(report.batchSize, IMPORT_BATCH);
    assert.equal(progress.length, batches + 1);
    assert.deepEqual(progress[0], { processed: 0, total: ROWS, batchesDone: 0, batches });
    assert.deepEqual(progress.at(-1), { processed: ROWS, total: ROWS, batchesDone: batches, batches });
    assert.ok(progress.every((p, i) => i === 0 || p.processed === Math.min(i * IMPORT_BATCH, ROWS)));

    // Errors kept per row: the file's bad values, and the creates iTop refused.
    const refused = report.rows.filter((r) => r.errors.some((e) => /Not allowed to create/.test(e)));
    assert.equal(refused.length, stats.creates - report.summary.created);
    assert.ok(refused.length > 0);
    const badLines = report.rows.filter((r) => r.errors.some((e) => /integer/.test(e))).map((r) => r.line);
    assert.equal(badLines.length, errors);
    assert.equal(badLines[0], 250 + 1);
    assert.equal(report.summary.error, errors + refused.length);
    assert.equal(report.summary.updated, 498);
    assert.equal(report.summary.unchanged, 498);
    assert.equal(report.summary.created + report.summary.updated + report.summary.unchanged + report.summary.error, ROWS);

    // A large report keeps no per-field changes for created rows; updates keep theirs.
    assert.equal(report.compact, true);
    assert.deepEqual(report.rows.find((r) => r.outcome === "created")?.changes, []);
    assert.deepEqual(report.rows.find((r) => r.outcome === "updated")?.changes, [{ field: "nb_u", from: "1", to: "2" }]);

    // The CSV report has a line per row (plus its heading).
    const file = await imports.reportCsv(report.id);
    assert.equal(file.csv.trimEnd().split("\n").length, ROWS + 1);

    console.log(`10,000 rows: preview ${Math.round(previewMs)} ms, import ${Math.round(runMs)} ms (fake iTop)`);
    assert.ok(previewMs + runMs < 60_000, `took ${Math.round(previewMs + runMs)} ms`);
  });

  it("runs a large import in the background, with progress, then keeps its report", async () => {
    const { fake } = volumeFake();
    const imports = service(fake);
    const input = { ...request(), rows: request().rows.slice(0, 1_200) };
    const job = imports.start("Server", input);
    assert.equal(job.status, "planning");
    assert.equal(job.total, 1_200);
    assert.equal(job.batches, 3);

    let current = imports.job(job.id);
    for (let i = 0; i < 500 && current.status !== "done" && current.status !== "failed"; i += 1) {
      await new Promise((r) => setTimeout(r, 10));
      current = imports.job(job.id);
    }
    assert.equal(current.status, "done", current.error);
    assert.equal(current.processed, 1_200);
    assert.equal(current.batchesDone, 3);
    const report = await imports.report(current.reportId!);
    assert.equal(report.rows.length, 1_200);
    assert.deepEqual(report.summary, current.summary);
  });

  it("refuses a mapping mistake before starting, and a file over the upper bound", async () => {
    const { fake } = volumeFake();
    const imports = service(fake);
    assert.throws(() => imports.start("Server", { ...request(), columns: ["name", "brand_name", null, null] }), /can be imported/);
    const tooMany = { ...request(), rows: Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [serverName(i), "Acme", "1", "production"]) };
    await assert.rejects(imports.plan("Server", tooMany), /at most 50,000/);
    assert.throws(() => imports.start("Server", tooMany), /at most 50,000/);
    assert.equal(fake.calls.length, 0);
  });
});
