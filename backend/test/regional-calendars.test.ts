import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BusinessHoursService } from "../src/modules/business-hours/index.js";
import {
  holidayDates,
  presetById,
  REGIONAL_CALENDARS,
  REGIONAL_PRESETS,
} from "../src/modules/business-hours/regional.js";
import { intervalProblems, workingSeconds } from "../src/modules/business-hours/working-time.js";
import type { ItopResult } from "../src/itop/types.js";
import { FakeItopClient } from "./helpers.js";

/** FUN-07: UAE (Mon–Fri) and KSA (Sun–Thu) weeks and public holidays, with SLA timer tests. */

const HOUR = 3600;
const dubai = (day: string, time: string) => Date.parse(`${day}T${time}:00+04:00`);
const riyadh = (day: string, time: string) => Date.parse(`${day}T${time}:00+03:00`);
const preset = (id: string) => presetById(id)!.intervals;
const NONE = new Set<string>();

describe("regional presets", () => {
  it("ships a UAE Mon–Fri week, a UAE government week and a KSA Sun–Thu week, all valid", () => {
    assert.deepEqual(REGIONAL_PRESETS.map((p) => p.id), ["uae-business", "uae-government", "ksa-business"]);
    for (const p of REGIONAL_PRESETS) assert.deepEqual(intervalProblems(p.intervals), [], p.id);
    const daysOf = (id: string) => [...new Set(preset(id).map((i) => i.weekday))].sort();
    assert.deepEqual(daysOf("uae-business"), ["friday", "monday", "thursday", "tuesday", "wednesday"]);
    assert.deepEqual(daysOf("ksa-business"), ["monday", "sunday", "thursday", "tuesday", "wednesday"]);
  });
});

describe("SLA timer on the UAE week", () => {
  it("skips Saturday and Sunday", () => {
    // Friday 4 Dec 2026 16:00 → Monday 7 Dec 10:00: 1 h Friday + 2 h Monday.
    assert.equal(workingSeconds(dubai("2026-12-04", "16:00"), dubai("2026-12-07", "10:00"), preset("uae-business"), NONE, "Asia/Dubai"), 3 * HOUR);
  });

  it("skips Commemoration Day and National Day", () => {
    const from = dubai("2026-11-30", "16:00");
    const to = dubai("2026-12-04", "10:00");
    assert.equal(workingSeconds(from, to, preset("uae-business"), NONE, "Asia/Dubai"), 30 * HOUR);
    // 1 December to 3 December are holidays: 1 h Monday + 2 h Friday.
    assert.equal(workingSeconds(from, to, preset("uae-business"), holidayDates("ae"), "Asia/Dubai"), 3 * HOUR);
  });

  it("counts the government week's short Friday", () => {
    // Friday 11 Dec 11:00 → Monday 14 Dec 08:30: 1 h Friday (to 12:00) + 1 h Monday (from 07:30).
    assert.equal(workingSeconds(dubai("2026-12-11", "11:00"), dubai("2026-12-14", "08:30"), preset("uae-government"), NONE, "Asia/Dubai"), 2 * HOUR);
  });
});

describe("SLA timer on the KSA week", () => {
  it("skips Friday and Saturday", () => {
    // Thursday 3 Dec 2026 16:00 → Sunday 6 Dec 10:00: 1 h Thursday + 2 h Sunday.
    assert.equal(workingSeconds(riyadh("2026-12-03", "16:00"), riyadh("2026-12-06", "10:00"), preset("ksa-business"), NONE, "Asia/Riyadh"), 3 * HOUR);
  });

  it("does not count Sunday on the UAE week but does on the KSA week", () => {
    const from = riyadh("2026-12-06", "09:00");
    const to = riyadh("2026-12-06", "12:00");
    assert.equal(workingSeconds(from, to, preset("ksa-business"), NONE, "Asia/Riyadh"), 3 * HOUR);
    assert.equal(workingSeconds(from, to, preset("uae-business"), NONE, "Asia/Riyadh"), 0);
  });

  it("skips Saudi National Day", () => {
    // Tuesday 22 Sep 16:00 → Thursday 24 Sep 10:00, the 23rd a holiday: 1 h + 2 h.
    assert.equal(
      workingSeconds(riyadh("2026-09-22", "16:00"), riyadh("2026-09-24", "10:00"), preset("ksa-business"), holidayDates("sa"), "Asia/Riyadh"),
      3 * HOUR,
    );
  });

  it("skips the Eid al-Fitr break across the weekend", () => {
    // Wed 18 Mar 16:00 → Tue 24 Mar 10:00; Thu 19 and Sun 22–Mon 23 are Eid, Fri–Sat off.
    assert.equal(
      workingSeconds(riyadh("2026-03-18", "16:00"), riyadh("2026-03-24", "10:00"), preset("ksa-business"), holidayDates("sa"), "Asia/Riyadh"),
      3 * HOUR,
    );
  });
});

describe("regional holiday calendars", () => {
  it("covers 2026 and 2027 for each country, real dates, no duplicates", () => {
    for (const c of REGIONAL_CALENDARS) {
      const dates = c.holidays.map((h) => h.date);
      assert.equal(new Set(dates).size, dates.length, `${c.id}: duplicate date`);
      for (const d of dates) assert.equal(new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10), d);
      for (const year of [2026, 2027]) assert.ok(holidayDates(c.id, year).size >= 4, `${c.id} ${year}`);
      for (const h of c.holidays) assert.ok(h.nameAr.length > 0, "every holiday has an Arabic name");
    }
  });

  it("marks Hijri holidays provisional and fixed-date ones not", () => {
    const all = REGIONAL_CALENDARS.flatMap((c) => c.holidays);
    assert.ok(all.filter((h) => h.name.startsWith("Eid")).every((h) => h.provisional));
    assert.ok(all.filter((h) => /National Day|New Year's Day|Founding Day/.test(h.name)).every((h) => !h.provisional));
  });
});

describe("applying a regional preset and calendar", () => {
  function fake(existing: { windows?: number[]; calendars?: number[]; holidayDates?: string[] } = {}) {
    let nextId = 100;
    const client = new FakeItopClient();
    client.on("core/get", (params): ItopResult => {
      const objects: Record<string, unknown> = {};
      const cls = String(params["class"]);
      const ids = cls === "CoverageWindow" ? existing.windows ?? [] : cls === "HolidayCalendar" ? existing.calendars ?? [] : [];
      for (const id of ids) objects[`${cls}::${id}`] = { code: 0, message: "", class: cls, key: id, fields: { id, name: "x" } };
      if (cls === "Holiday") {
        (existing.holidayDates ?? []).forEach((date, k) => {
          objects[`Holiday::${k + 1}`] = { code: 0, message: "", class: "Holiday", key: k + 1, fields: { date } };
        });
      }
      return { code: 0, message: "", objects } as ItopResult;
    });
    client.on("core/create", (params): ItopResult => {
      const id = nextId++;
      const cls = String(params["class"]);
      return { code: 0, message: "", objects: { [`${cls}::${id}`]: { code: 0, message: "", class: cls, key: id, fields: { id } } } };
    });
    return client;
  }

  it("creates the KSA coverage window once, then finds it", async () => {
    const client = fake();
    const service = new BusinessHoursService(client as never);
    const made = await service.applyPreset("ksa-business");
    assert.equal(made.created, true);
    const create = client.calls.find((c) => c.verb === "core/create")!;
    const fields = create.params["fields"] as { interval_list: Array<{ weekday: string }> };
    assert.equal(fields.interval_list.length, 5);
    assert.ok(fields.interval_list.some((i) => i.weekday === "sunday"));
    assert.ok(!fields.interval_list.some((i) => i.weekday === "friday"));

    const again = await new BusinessHoursService(fake({ windows: [7] }) as never).applyPreset("ksa-business");
    assert.deepEqual(again, { id: "7", created: false });
  });

  it("adds the UAE holidays the calendar lacks and keeps the ones it has", async () => {
    const client = fake({ calendars: [5], holidayDates: ["2026-12-02"] });
    const result = await new BusinessHoursService(client as never).applyCalendar("ae", 2026);
    const expected = holidayDates("ae", 2026).size;
    assert.equal(result.id, "5");
    assert.equal(result.skipped, 1);
    assert.equal(result.added, expected - 1);
    assert.ok(result.provisional > 0);
    const created = client.calls.filter((c) => c.verb === "core/create").map((c) => c.params["fields"] as Record<string, unknown>);
    assert.ok(created.every((f) => f["calendar_id"] === 5));
    assert.ok(created.some((f) => String(f["name"]).includes("عيد الفطر")), "names are bilingual");
  });

  it("refuses an unknown preset", async () => {
    await assert.rejects(new BusinessHoursService(fake() as never).applyPreset("mars"), /no regional preset/);
  });
});
