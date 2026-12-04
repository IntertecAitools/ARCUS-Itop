import { resolve } from "node:path";
import { after } from "node:test";

import { buildApp } from "../src/app.js";
import type { Config } from "../src/config/env.js";
import type { Caller } from "../src/core/request-context.js";
import { MemorySessionStore } from "../src/platform/auth/session.store.js";
import { MemoryTenantStore, type Tenant } from "../src/platform/tenancy/tenant.store.js";
import type { BuildServicesOptions } from "../src/services.js";
import { MemoryDocStore } from "../src/shared/doc-store.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, getResponse, testConfig } from "./helpers.js";

export const SCHEMA_DIR = resolve(import.meta.dirname, "..", "..", "cmdb-schema");
let cachedSchema: CmdbSchema | undefined;
export function realSchema(): CmdbSchema {
  cachedSchema ??= CmdbSchema.fromFile(resolve(SCHEMA_DIR, "cmdb-schema.json"));
  return cachedSchema;
}

export function productTenants(): Tenant[] {
  return [
    { id: "acme", name: "Acme", status: "active", domains: ["acme.test"], orgIds: [10, 11] },
    { id: "globex", name: "Globex", status: "active", domains: ["globex.test"], orgIds: [20] },
  ];
}

export function staff(login: string, orgId: number, profiles = ["Administrator"]): Caller {
  return {
    userId: orgId * 10 + login.length,
    login,
    contactId: orgId * 10 + 1,
    name: login,
    email: `${login}@example.test`,
    kind: "staff",
    profiles,
    isAdmin: profiles.includes("Administrator"),
    allowedOrgIds: [],
    orgId,
    credentials: { user: login, password: "pw" },
  };
}

/**
 * The app with tenancy on, sign-in required, two tenants (acme, globex),
 * "root" as the platform operator; one cookie per kind of caller.
 */
export async function tenantApp(
  options: { fake?: FakeItopClient; config?: Partial<Config>; build?: BuildServicesOptions } = {},
) {
  const fake = options.fake ?? defaultFake();
  const store = new MemoryTenantStore(productTenants());
  const sessions = new MemorySessionStore(3_600_000, 3_600_000);
  const documents = new MemoryDocStore();
  const config = testConfig({
    navigationPath: resolve(SCHEMA_DIR, "cmdb-navigation.json"),
    dashboardsPath: resolve(SCHEMA_DIR, "cmdb-dashboards.json"),
    auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: false, sessionStore: { kind: "memory" } },
    ...options.config,
  });
  const built = buildApp(
    { ...config, tenancy: { enabled: true, platformLogins: ["root"] } },
    { client: fake.asClient(), schema: realSchema(), sessions, tenants: store, documents, ...options.build },
  );
  after(async () => {
    await built.app.close();
  });
  const cookieFor = async (caller: Caller) => `intertec_sid=${await sessions.create(caller)}`;
  const send = (
    method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE",
    url: string,
    cookie?: string,
    payload?: unknown,
    host = "app.example",
  ) =>
    built.app.inject({
      method,
      url,
      headers: { host, ...(cookie ? { cookie } : {}) },
      ...(payload !== undefined ? { payload: payload as object } : {}),
    });
  return {
    app: built.app,
    services: built.services,
    fake,
    store,
    documents,
    send,
    ann: await cookieFor(staff("ann", 10)),
    agent: await cookieFor(staff("agent", 11, ["Support Agent"])),
    gil: await cookieFor(staff("gil", 20)),
    root: await cookieFor(staff("root", 1)),
  };
}

export function defaultFake(): FakeItopClient {
  const fake = new FakeItopClient();
  fake.on("core/get", () => getResponse([]));
  fake.on("core/create", (p) => getResponse([{ class: String(p["class"]), id: 900, fields: { id: "900" } }]));
  fake.on("core/update", (p) => getResponse([{ class: String(p["class"]), id: Number(p["key"]) || 1, fields: {} }]));
  return fake;
}
