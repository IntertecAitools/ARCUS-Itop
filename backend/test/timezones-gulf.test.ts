import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { criterionToOql } from "../src/platform/objects/criteria.js";
import { CmdbSchema } from "../src/schema/load.js";
import { SAMPLE_RAW_SCHEMA } from "./helpers.js";
import {
  addDays,
  isoToItopTime,
  itopDay,
  itopTimeToIso,
  itopValueToIso,
  toItopTime,
} from "../src/shared/itop-time.js";

/**
 * ARC-16: times are exact instants in the API and shown in each viewer's
 * zone; the engine's own clock is UTC on new installs and whatever an
 * existing install pinned. These cover the zones our customers work in:
 * Asia/Dubai (UTC+4, no daylight saving) and Asia/Riyadh (UTC+3, none),
 * plus UTC, across midnight and month ends where an offset slip shows.
 */
const schema = CmdbSchema.fromRaw({
  ...SAMPLE_RAW_SCHEMA,
  UserRequest: {
    is_ci: false,
    abstract: false,
    inherits: ["cmdbAbstractObject", "Ticket"],
    lifecycle: null,
    writable: ["title", "start_date"],
    readonly: [],
    fields: {
      ref: { type: "String", ui: "scalar", owner: "Ticket" },
      title: { type: "String", ui: "scalar", owner: "Ticket" },
      start_date: { type: "DateTime", ui: "scalar", owner: "Ticket" },
    },
  },
});

describe("engine clock in UTC (new installs)", () => {
  it("reads and writes engine text as the same instant", () => {
    assert.equal(itopTimeToIso("2026-12-04 23:30:00", "UTC"), "2026-12-04T23:30:00.000Z");
    assert.equal(toItopTime(new Date("2026-12-04T23:30:00Z"), "UTC"), "2026-12-04 23:30:00");
    assert.equal(isoToItopTime("2026-12-05T03:30:00+04:00", "UTC"), "2026-12-04 23:30:00");
  });

  it("puts an instant on the right day whichever zone the engine uses", () => {
    // 22:30 UTC on 31 Dec is already New Year in Dubai and Riyadh.
    const instant = new Date("2026-12-31T22:30:00Z");
    assert.equal(itopDay(instant, "UTC"), "2026-12-31");
    assert.equal(itopDay(instant, "Asia/Dubai"), "2027-01-01");
    assert.equal(itopDay(instant, "Asia/Riyadh"), "2027-01-01");
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  });
});

describe("engine clock pinned to a Gulf zone (existing installs)", () => {
  it("Asia/Dubai is UTC+4 all year", () => {
    for (const day of ["2026-01-15", "2026-07-15"]) {
      assert.equal(itopTimeToIso(`${day} 09:00:00`, "Asia/Dubai"), `${day}T05:00:00.000Z`);
      assert.equal(toItopTime(new Date(`${day}T05:00:00Z`), "Asia/Dubai"), `${day} 09:00:00`);
    }
  });

  it("Asia/Riyadh is UTC+3 all year", () => {
    for (const day of ["2026-01-15", "2026-07-15"]) {
      assert.equal(itopTimeToIso(`${day} 09:00:00`, "Asia/Riyadh"), `${day}T06:00:00.000Z`);
      assert.equal(toItopTime(new Date(`${day}T06:00:00Z`), "Asia/Riyadh"), `${day} 09:00:00`);
    }
  });

  it("crosses midnight correctly in both directions", () => {
    // 01:30 in Dubai is 21:30 the previous day in UTC.
    assert.equal(itopTimeToIso("2026-03-01 01:30:00", "Asia/Dubai"), "2026-02-28T21:30:00.000Z");
    assert.equal(isoToItopTime("2026-02-28T21:30:00Z", "Asia/Dubai"), "2026-03-01 01:30:00");
    // The same instant in Riyadh is 00:30 on 1 March.
    assert.equal(isoToItopTime("2026-02-28T21:30:00Z", "Asia/Riyadh"), "2026-03-01 00:30:00");
  });

  it("an instant written from Riyadh and read in Dubai is the same moment", () => {
    const fromRiyadh = isoToItopTime("2026-12-04T10:00:00+03:00", "Asia/Dubai");
    assert.equal(fromRiyadh, "2026-12-04 11:00:00");
    assert.equal(itopTimeToIso(fromRiyadh!, "Asia/Dubai"), "2026-12-04T07:00:00.000Z");
  });

  it("converts stored date-times to instants", () => {
    assert.equal(itopValueToIso("2026-12-04 08:00:00", "Asia/Riyadh"), "2026-12-04T05:00:00.000Z");
    assert.equal(itopValueToIso("2026-12-04 08:00:00", "Asia/Dubai"), "2026-12-04T04:00:00.000Z");
  });

  it("filters on an instant on the engine's clock, and a bare day as the engine's day", () => {
    const info = schema.require("UserRequest");
    assert.equal(
      criterionToOql(info, { field: "start_date", op: "gte", value: "2026-12-04T00:00:00Z" }, "Asia/Dubai"),
      "start_date >= '2026-12-04 04:00:00'",
    );
    assert.equal(
      criterionToOql(info, { field: "start_date", op: "gte", value: "2026-12-04T00:00:00Z" }, "Asia/Riyadh"),
      "start_date >= '2026-12-04 03:00:00'",
    );
    assert.equal(
      criterionToOql(info, { field: "start_date", op: "equals", value: "2026-12-04" }, "UTC"),
      "(start_date >= '2026-12-04 00:00:00' AND start_date <= '2026-12-04 23:59:59')",
    );
  });
});
