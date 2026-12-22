import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { ClassInfo, Field } from "../src/schema/types.js";
import { convertColumns } from "../src/platform/transfer/import-values.js";

/** Dates, numbers and choices as people write them, turned into what iTop takes. */
const field = (code: string, widget: Field["widget"], values?: string[]) =>
  ({ code, type: "String", ui: "scalar", widget, owner: "T", required: false, hasDefault: false, ...(values ? { values } : {}) }) as Field;

const INFO = {
  name: "T",
  fields: {
    day: field("day", "date"),
    at: field("at", "datetime"),
    sum: field("sum", "decimal"),
    count: field("count", "integer"),
    status: field("status", "select", ["production", "implementation", "stock"]),
    active: field("active", "select", ["yes", "no"]),
    impact: field("impact", "select", ["1", "2"]),
    name: field("name", "text"),
    org_id: { ...field("org_id", "text"), ui: "picker" },
  },
  labels: { class: "T", fields: {}, values: { status: { production: "Production", stock: "In stock" }, impact: { "1": "A department", "2": "A service" } } },
} as unknown as ClassInfo;

const convert = (code: string, cells: string[], timeZone = "UTC") => convertColumns(INFO, cells.map((c) => [c]), [{ index: 0, code }], timeZone).map((r) => r[0]);

describe("dates", () => {
  it("reads the ways people write a day", () => {
    const same = ["25/12/2026", "25-12-2026", "25.12.26", "2026/12/25", "2026-12-25", "25 Dec 2026", "25-Dec-26", "Fri, 25 December 2026", "December 25, 2026", "25th Dec 2026", "٢٥/١٢/٢٠٢٦", "25 ديسمبر 2026", "46381", "2026-12-25 10:30:00"];
    assert.deepEqual(convert("day", same), same.map(() => "2026-12-25"));
  });

  it("takes the day first, unless the column shows the month is", () => {
    assert.deepEqual(convert("day", ["03/04/2026", "05/06/2026"]), ["2026-04-03", "2026-06-05"]);
    assert.deepEqual(convert("day", ["03/04/2026", "12/25/2026"]), ["2026-03-04", "2026-12-25"]);
    assert.deepEqual(convert("day", ["03/04/2026", "12/25/2026", "25/12/2026"]), ["2026-04-03", "2026-12-25", "2026-12-25"]);
  });

  it("keeps the time, on 12 or 24 hours, and writes exact instants in iTop's zone", () => {
    assert.deepEqual(convert("at", ["25/12/2026 14:05", "25/12/2026 2:05 PM", "25 Dec 2026, 12:05:09 am", "25/12/2026", "46381.5"]), [
      "2026-12-25 14:05:00",
      "2026-12-25 14:05:00",
      "2026-12-25 00:05:09",
      "2026-12-25",
      "2026-12-25 12:00:00",
    ]);
    assert.deepEqual(convert("at", ["2026-12-25T10:00:00Z"], "Asia/Dubai"), ["2026-12-25 14:00:00"]);
  });

  it("leaves what is no date for the checks to name", () => {
    const odd = ["31/02/2026", "soon", "25/13/2026", "25/12/2026 25:00", "", "12"];
    assert.deepEqual(convert("at", odd), odd);
  });
});

describe("numbers", () => {
  it("drops thousands separators, currencies and spaces, and reads decimal commas", () => {
    assert.deepEqual(convert("sum", ["1,200.50", "1.200,50", "AED 1,200", "1 200 USD", "$5", "12,5", "٣٫٥", "-7", "1.234"]), ["1200.50", "1200.50", "1200", "1200", "5", "12.5", "3.5", "-7", "1.234"]);
    assert.deepEqual(convert("count", ["1,200", "12.0", "7", "1.5", "a few"]), ["1200", "12", "7", "1.5", "a few"]);
  });
});

describe("choices", () => {
  it("takes the label or the code, whatever the case and spacing", () => {
    assert.deepEqual(convert("status", ["Production", "IN STOCK", "in-stock", "stock", "implementation", "Retired"]), ["production", "stock", "stock", "stock", "implementation", "Retired"]);
    assert.deepEqual(convert("impact", ["A department", "2"]), ["1", "2"]);
    assert.deepEqual(convert("active", ["Yes", "TRUE", "1", "n", "نعم"]), ["yes", "yes", "yes", "no", "yes"]);
  });
});

it("leaves text, references and unknown columns alone, and does not copy untouched rows", () => {
  const rows = [["25/12/2026", "1,200", "x"]];
  assert.equal(convertColumns(INFO, rows, [{ index: 0, code: "name" }, { index: 1, code: "org_id" }, { index: 2, code: "nope" }], "UTC"), rows);
  const mixed = [["2026-12-25"], ["25/12/2026"]];
  const out = convertColumns(INFO, mixed, [{ index: 0, code: "day" }], "UTC");
  assert.equal(out[0], mixed[0]);
  assert.deepEqual(mixed[1], ["25/12/2026"]);
});
