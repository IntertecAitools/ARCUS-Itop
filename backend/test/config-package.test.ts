import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { changedPaths, diffSection, digestOf, validatePackage, type ConfigPackage } from "../src/platform/config-package/package.js";
import { getResponse } from "./helpers.js";
import { defaultFake, tenantApp } from "./product-helpers.js";

describe("configuration packages (BKP-15/FUN-19): the format", () => {
  it("diffs items: add, change with the paths, same, keep", () => {
    const d = diffSection(
      "x",
      "X",
      [
        { key: "a", body: { n: 1 } },
        { key: "b", body: { n: 2, list: [1, 2] } },
        { key: "c", body: { n: 3 } },
      ],
      [
        { key: "b", body: { n: 2, list: [1, 3] } },
        { key: "c", body: { n: 3 } },
        { key: "d", body: {} },
      ],
    );
    assert.deepEqual(
      d.items.map((i) => [i.key, i.kind, i.fields]),
      [
        ["a", "add", undefined],
        ["b", "change", ["list[1]"]],
        ["c", "same", undefined],
        ["d", "keep", undefined],
      ],
    );
    assert.deepEqual(d.counts, { add: 1, change: 1, same: 1, keep: 1 });
    assert.deepEqual(changedPaths({ a: { b: 1 } }, { a: { b: 2 }, c: 1 }), ["a.b", "c"]);
  });

  it("refuses an edited, foreign or newer package", () => {
    const sections = { "change-rules": [{ key: "rules", body: { normal: [] } }] };
    const good: ConfigPackage = {
      format: "arcus-config-package",
      version: 1,
      exportedAt: "2026-12-01T00:00:00.000Z",
      exportedBy: "ann",
      source: { tenant: "acme", label: "acme" },
      sections,
      digest: digestOf(sections),
    };
    assert.equal(validatePackage(good).digest, good.digest);
    assert.throws(() => validatePackage({ ...good, sections: { "change-rules": [{ key: "rules", body: { normal: ["x"] } }] } }), /checksum/);
    assert.throws(() => validatePackage({ ...good, version: 9 }), /version 9/);
    assert.throws(() => validatePackage({ hello: 1 }), /not a configuration package/);
  });
});

describe("configuration packages (routes): sandbox to production", async () => {
  const fake = defaultFake();
  fake.on("core/get", (p) => {
    if (p["class"] === "URP_Profiles") return getResponse([{ class: "URP_Profiles", id: 1, fields: { name: "Administrator", description: "" } }]);
    return getResponse([]);
  });
  const { send, ann, gil, root, agent } = await tenantApp({ fake });

  it("is off until the operator switches it on for the tenant", async () => {
    const res = await send("POST", "/api/admin/config-packages/export", ann, {});
    assert.equal(res.statusCode, 403);
    assert.equal((res.json() as { error: { code: string } }).error.code, "FEATURE_OFF");
    await send("PUT", "/api/admin/feature-flags/acme", root, { flags: { config_packages: true } });
    await send("PUT", "/api/admin/feature-flags/globex", root, { flags: { config_packages: true } });
    assert.equal((await send("GET", "/api/admin/config-packages/sections", agent)).statusCode, 403);
  });

  it("exports one tenant's configuration, previews it on another, imports only with the preview's token", async () => {
    // The "sandbox" (acme) gets an auto-close setting and change plans.
    const saved = await send("PUT", "/api/admin/auto-close", ann, { enabled: true, days: 9, requests: true, incidents: false, remind: true, remindDaysBefore: 2 });
    assert.equal(saved.statusCode, 200, saved.body);
    const exported = await send("POST", "/api/admin/config-packages/export", ann, { label: "sandbox" });
    assert.equal(exported.statusCode, 200, exported.body);
    const pkg = exported.json() as ConfigPackage;
    assert.equal(pkg.source.tenant, "acme");
    assert.ok(pkg.sections["auto-close"]);
    assert.ok(pkg.sections["roles"]!.some((i) => i.key === "role:Administrator"));

    // "Production" (globex) previews it.
    const preview = await send("POST", "/api/admin/config-packages/preview", gil, { package: pkg });
    assert.equal(preview.statusCode, 200, preview.body);
    const p = preview.json() as { token: string; sections: { section: string; items: { key: string; kind: string; fields?: string[] }[]; warnings: string[] }[] };
    const ac = p.sections.find((s) => s.section === "auto-close")!;
    assert.equal(ac.items[0]!.kind, "change");
    assert.ok(ac.items[0]!.fields!.includes("days"));
    const flags = p.sections.find((s) => s.section === "feature-flags")!;
    assert.match(flags.warnings[0]!, /platform operator/);

    // A wrong token is refused; the right one applies and keeps a backup.
    const bad = await send("POST", "/api/admin/config-packages/import", gil, { package: pkg, token: "0".repeat(64) });
    assert.equal(bad.statusCode, 409);
    const done = await send("POST", "/api/admin/config-packages/import", gil, { package: pkg, token: p.token });
    assert.equal(done.statusCode, 200, done.body);
    const result = done.json() as { backupId: string; applied: { section: string; problems: string[] }[] };
    assert.ok(result.applied.find((a) => a.section === "feature-flags")!.problems[0]!.includes("skipped"));
    const after = (await send("GET", "/api/admin/auto-close", gil)).json() as { days: number; enabled: boolean };
    assert.equal(after.days, 9);
    assert.equal(after.enabled, true);

    // Previewing again shows nothing left to change; the backup can be fetched to undo.
    const again = (await send("POST", "/api/admin/config-packages/preview", gil, { package: pkg })).json() as typeof p;
    assert.equal(again.sections.find((s) => s.section === "auto-close")!.items[0]!.kind, "same");
    const backups = (await send("GET", "/api/admin/config-packages/backups", gil)).json() as { backups: { id: string }[] };
    assert.equal(backups.backups[0]!.id, result.backupId);
    const backup = await send("GET", `/api/admin/config-packages/backups/${result.backupId}`, gil);
    assert.equal(backup.statusCode, 200);
    assert.equal((backup.json() as ConfigPackage).source.tenant, "globex");
    // Another tenant cannot read it.
    assert.equal((await send("GET", `/api/admin/config-packages/backups/${result.backupId}`, ann)).statusCode, 404);
  });

  it("a token goes stale when the configuration changes after the preview", async () => {
    const pkg = (await send("POST", "/api/admin/config-packages/export", ann, { sections: ["auto-close"] })).json() as ConfigPackage;
    await send("PUT", "/api/admin/auto-close", gil, { enabled: false, days: 3, requests: true, incidents: true, remind: false, remindDaysBefore: 1 });
    const { token } = (await send("POST", "/api/admin/config-packages/preview", gil, { package: pkg, sections: ["auto-close"] })).json() as { token: string };
    await send("PUT", "/api/admin/auto-close", gil, { enabled: false, days: 4, requests: true, incidents: true, remind: false, remindDaysBefore: 1 });
    const stale = await send("POST", "/api/admin/config-packages/import", gil, { package: pkg, sections: ["auto-close"], token });
    assert.equal(stale.statusCode, 409);
  });
});
