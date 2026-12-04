import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { productConfigFromEnv } from "../src/config/product-env.js";
import { runAs } from "../src/core/request-context.js";
import { FeatureFlags, parseFlagEnv, resolveFlags } from "../src/platform/feature-flags/feature-flags.js";
import { MemoryDocStore } from "../src/shared/doc-store.js";
import { tenantApp } from "./product-helpers.js";

describe("feature flags (PAT-07): resolution", () => {
  it("tenant beats platform beats environment beats default", () => {
    const value = (tenant: object, platform: object, environment: object) =>
      resolveFlags("acme", { tenant, platform, environment }).find((v) => v.key === "config_packages");
    assert.deepEqual(value({}, {}, {}), { key: "config_packages", enabled: false, source: "default" });
    assert.deepEqual(value({}, {}, { config_packages: true }), { key: "config_packages", enabled: true, source: "environment" });
    assert.deepEqual(value({}, { config_packages: false }, { config_packages: true }), { key: "config_packages", enabled: false, source: "platform" });
    assert.deepEqual(value({ config_packages: true }, { config_packages: false }, {}), { key: "config_packages", enabled: true, source: "tenant" });
  });

  it("a platform flag ignores a tenant's value", () => {
    const v = resolveFlags("acme", { tenant: { order_to_cash: true } }).find((x) => x.key === "order_to_cash");
    assert.equal(v?.enabled, false);
    assert.equal(v?.source, "default");
  });

  it("reads FEATURE_FLAGS and refuses typos", () => {
    assert.deepEqual(parseFlagEnv("config_packages=on, help_tours=off"), { config_packages: true, help_tours: false });
    assert.throws(() => parseFlagEnv("config_package=on"), /unknown flag/);
    assert.throws(() => parseFlagEnv("help_tours=maybe"), /=on or =off/);
    assert.deepEqual(productConfigFromEnv({ FEATURE_FLAGS: "tenant_restore=1" }).featureFlags, { tenant_restore: true });
  });

  it("stores overrides, clears them with null, and require() refuses when off", async () => {
    const flags = new FeatureFlags(new MemoryDocStore(), {}, 0);
    await flags.set("acme", { config_packages: true }, "root");
    assert.equal(await flags.isEnabled("config_packages", "acme"), true);
    assert.equal(await flags.isEnabled("config_packages", "globex"), false);
    await assert.rejects(flags.set("acme", { order_to_cash: true }, "root"), /platform flag/);
    await assert.rejects(flags.set("acme", { nope: true }, "root"), /Unknown feature flag/);
    await runAs(undefined, () => assert.rejects(flags.require("config_packages"), (e: { code?: string }) => e.code === "FEATURE_OFF"), {
      id: "globex",
      name: "Globex",
      orgIds: [20],
    });
    await flags.set("acme", { config_packages: null }, "root");
    assert.deepEqual(await flags.stored("acme"), {});
  });
});

describe("feature flags (routes)", async () => {
  const { send, ann, agent, root, gil } = await tenantApp();

  it("GET /api/features gives the caller's tenant flags", async () => {
    const res = await send("GET", "/api/features", agent);
    assert.equal(res.statusCode, 200);
    const flags = (res.json() as { flags: Record<string, boolean> }).flags;
    assert.equal(flags["help_tours"], true);
    assert.equal(flags["config_packages"], false);
  });

  it("a customer's administrator sees only their tenant and cannot change flags", async () => {
    const res = await send("GET", "/api/admin/feature-flags", ann);
    const body = res.json() as { operator: boolean; tenants: { id: string }[] };
    assert.equal(body.operator, false);
    assert.deepEqual(body.tenants.map((t) => t.id), ["acme"]);
    assert.equal((await send("PUT", "/api/admin/feature-flags/acme", ann, { flags: { config_packages: true } })).statusCode, 403);
  });

  it("the operator switches a flag on for one tenant only", async () => {
    const put = await send("PUT", "/api/admin/feature-flags/acme", root, { flags: { config_packages: true } });
    assert.equal(put.statusCode, 200);
    const acme = (await send("GET", "/api/features", ann)).json() as { flags: Record<string, boolean> };
    const globex = (await send("GET", "/api/features", gil)).json() as { flags: Record<string, boolean> };
    assert.equal(acme.flags["config_packages"], true);
    assert.equal(globex.flags["config_packages"], false);
    const all = (await send("GET", "/api/admin/feature-flags", root)).json() as { operator: boolean; tenants: unknown[] };
    assert.equal(all.operator, true);
    assert.equal(all.tenants.length, 2);
    assert.equal((await send("PUT", "/api/admin/feature-flags/nobody", root, { flags: { help_tours: false } })).statusCode, 404);
    assert.equal((await send("PUT", "/api/admin/feature-flags/platform", root, { flags: { order_to_cash: true } })).statusCode, 200);
  });
});
