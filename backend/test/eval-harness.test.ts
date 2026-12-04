import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";

import { evidenceOf, nearestLabel, teamFor } from "../eval/run.js";

const data = (name: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, "..", "eval", "datasets", name), "utf8"));

describe("AI evaluation harness (AI-09)", () => {
  const tickets = data("tickets-v1.json");
  const rca = data("rca-v1.json");

  it("has a labelled sample whose labels and teams all exist", () => {
    const labels = new Set(Object.keys(tickets.subcategories));
    for (const t of [...tickets.history, ...tickets.test]) assert.ok(labels.has(t.label), t.title);
    for (const t of tickets.test) assert.equal(teamFor(t.label, tickets), t.team, t.title);
    assert.ok(tickets.test.length >= 30);
  });

  it("scores categorisation by nearest labelled title", () => {
    assert.equal(nearestLabel("Printer offline on floor 2", tickets.history), "printer");
    assert.equal(nearestLabel("zzz qqq", tickets.history), "");
  });

  it("builds evidence the scorer ranks, with every gold cause present", () => {
    for (const c of rca.cases) {
      const labels = evidenceOf(c).candidates.map((x) => x.record.label);
      assert.ok(labels.includes(c.gold), `${c.id}: ${c.gold} not among ${labels.join(", ")}`);
    }
    assert.equal(evidenceOf(rca.cases[0]).candidates[0]?.record.label, "C-2001");
  });
});
