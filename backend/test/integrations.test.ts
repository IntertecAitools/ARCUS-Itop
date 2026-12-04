import assert from "node:assert/strict";
import { generateKeyPairSync, sign as rsaSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { after, before, describe, it } from "node:test";

import Fastify from "fastify";

import { buildApp } from "../src/app.js";
import type { BuildServicesOptions } from "../src/services.js";
import type { Mail } from "../src/platform/auth/mailer.js";
import { MemoryOutboxStore } from "../src/platform/auth/mail-outbox.js";
import type { Config, IntegrationsConfig } from "../src/config/env.js";
import type { Caller } from "../src/core/request-context.js";
import type { ItopResult } from "../src/itop/types.js";
import { MemorySessionStore } from "../src/platform/auth/session.store.js";
import { MemorySignInAudit } from "../src/platform/auth/sign-in-audit.js";
import { assertPolicy, registerDeprecations, type Deprecation } from "../src/platform/integrations/deprecation.js";
import { buildOpenApi, signWebhook, verifyWebhook } from "../src/platform/integrations/index.js";
import { ipAllowed, isPrivateAddress, normalizeAllowList } from "../src/platform/integrations/network.js";
import { hostAllowed } from "../src/platform/integrations/teams/connector.js";
import { TokenSigner } from "../src/platform/integrations/tokens.js";
import { MemoryTenantStore, type Tenant } from "../src/platform/tenancy/tenant.store.js";
import { CmdbSchema } from "../src/schema/load.js";
import { FakeItopClient, getResponse, testConfig } from "./helpers.js";

const SCHEMA_DIR = resolve(import.meta.dirname, "..", "..", "cmdb-schema");
const schema = CmdbSchema.fromFile(resolve(SCHEMA_DIR, "cmdb-schema.json"));

// ── A small iTop over two tenants ────────────────────────────────────────────

const TENANTS: Tenant[] = [
  { id: "acme", name: "Acme", status: "active", domains: ["acme.test"], orgIds: [10, 11] },
  { id: "globex", name: "Globex", status: "active", domains: ["globex.test"], orgIds: [20] },
];

interface Row {
  class: string;
  id: number;
  org: number;
  fields: Record<string, unknown>;
}

const SUBCLASSES: Record<string, string[]> = {
  Ticket: ["Incident", "UserRequest"],
  Contact: ["Person"],
  FunctionalCI: ["Server"],
  User: ["UserLocal"],
};

function seed(): Row[] {
  return [
    { class: "Organization", id: 10, org: 10, fields: { name: "Acme HQ" } },
    { class: "Organization", id: 11, org: 11, fields: { name: "Acme Labs" } },
    { class: "Organization", id: 20, org: 20, fields: { name: "Globex" } },
    { class: "Incident", id: 300, org: 10, fields: { ref: "I-300", title: "Acme mail down", status: "new" } },
    { class: "Incident", id: 301, org: 11, fields: { ref: "I-301", title: "Acme lab VPN", status: "assigned" } },
    { class: "Incident", id: 400, org: 20, fields: { ref: "I-400", title: "Globex secret", status: "new" } },
    { class: "Person", id: 501, org: 10, fields: { name: "Ann", first_name: "Ann" } },
    { class: "Person", id: 601, org: 20, fields: { name: "Gus", first_name: "Gus" } },
    { class: "UserLocal", id: 7, org: 10, fields: { login: "ann", status: "enabled", contactid: 501 } },
  ];
}

class MiniItop extends FakeItopClient {
  rows = seed();
  private nextId = 1_000;

  constructor() {
    super();
    this.on("core/get", (p) => this.result(this.evaluate(String(typeof p["key"] === "number" ? `SELECT ${p["class"]} WHERE id = ${p["key"]}` : p["key"]))));
    const write = (p: Record<string, unknown>): ItopResult => {
      const rows = this.evaluate(String(typeof p["key"] === "number" ? `SELECT ${p["class"]} WHERE id = ${p["key"]}` : p["key"]));
      if (rows.length !== 1) return { code: 100, message: `No item found with criteria: ${String(p["key"])}` };
      Object.assign(rows[0]!.fields, (p["fields"] ?? {}) as Record<string, unknown>);
      if (p["stimulus"] === "ev_resolve") rows[0]!.fields["status"] = "resolved";
      return this.result(rows);
    };
    this.on("core/update", write);
    this.on("core/apply_stimulus", write);
    this.on("core/create", (p) => {
      const fields = { ...(p["fields"] as Record<string, unknown>) };
      const row: Row = { class: String(p["class"]), id: this.nextId++, org: Number(fields["org_id"] ?? 0), fields };
      this.rows.push(row);
      return this.result([row]);
    });
  }

  private matches(rowClass: string, cls: string): boolean {
    return rowClass === cls || (SUBCLASSES[cls] ?? []).includes(rowClass);
  }

  /** The shapes the BFF and the tenant guard produce; WHERE clauses other than ids and equalities are ignored. */
  evaluate(oql: string): Row[] {
    const scoped = /^SELECT (\w+) WHERE id IN \((.*)\) AND \w+\.(org_id|id) IN \(([-\d,]+)\)$/s.exec(oql.trim());
    if (scoped) {
      const orgs = scoped[4]!.split(",").map(Number);
      return this.evaluate(scoped[2]!).filter((r) => this.matches(r.class, scoped[1]!) && orgs.includes(r.org));
    }
    const head = /^SELECT (\w+)(?: AS \w+)?(?: WHERE (.*))?$/s.exec(oql.trim());
    if (!head) return [];
    let rows = this.rows.filter((r) => this.matches(r.class, head[1]!));
    for (const cond of (head[2] ?? "").split(/ AND /)) {
      const eq = /^\(?(?:\w+\.)?(\w+) = '?([^']*?)'?\)?$/.exec(cond.trim());
      if (!eq) continue;
      const [, attr, value] = eq;
      rows = rows.filter((r) => (attr === "id" ? String(r.id) : attr === "org_id" ? String(r.org) : String(r.fields[attr!] ?? "")) === value);
    }
    return rows;
  }

  result(rows: Row[]): ItopResult {
    return getResponse(rows.map((r) => ({ class: r.class, id: r.id, fields: { id: String(r.id), org_id: String(r.org), friendlyname: String(r.fields["ref"] ?? r.fields["name"] ?? ""), ...r.fields } })));
  }
}

// ── The network: webhook receivers and Microsoft ────────────────────────────

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: string;
}

const botKeys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const botJwk = { ...botKeys.publicKey.export({ format: "jwk" }), kid: "k1", endorsements: ["msteams"] };

class FakeNet {
  sent: Sent[] = [];
  /** Status codes the webhook receiver answers with, in turn; 200 when empty. */
  receiver: number[] = [];
  /** URL prefixes that are unreachable (connection refused). */
  down: string[] = [];

  readonly fetch: typeof fetch = async (input, init) => {
    const url = String(input);
    if (this.down.some((prefix) => url.startsWith(prefix))) throw new TypeError("fetch failed: ECONNREFUSED");
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    this.sent.push({ url, headers, body: String(init?.body ?? "") });
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
    if (url.startsWith("https://login.botframework.com/v1/.well-known/openidconfiguration")) return json({ jwks_uri: "https://login.botframework.com/v1/.well-known/keys" });
    if (url === "https://login.botframework.com/v1/.well-known/keys") return json({ keys: [botJwk] });
    if (url.startsWith("https://login.microsoftonline.com/")) return json({ access_token: "bot-app-token", expires_in: 3600 });
    if (url.startsWith("https://smba.trafficmanager.net/")) return json({ id: "reply" });
    return new Response("ok", { status: this.receiver.shift() ?? 200 });
  };

  to(prefix: string): Sent[] {
    return this.sent.filter((s) => s.url.startsWith(prefix));
  }
}

const INTEGRATIONS: IntegrationsConfig = {
  publicApi: true,
  tokenTtlSeconds: 3_600,
  defaultRateLimitPerMinute: 600,
  webhooks: { allowHttp: false, allowPrivateNetworks: false, pollIntervalMs: 0 },
  teams: { appId: "bot-app-id", appPassword: "bot-secret", appTenantId: "botframework.com", serviceUrlHosts: ["smba.trafficmanager.net"] },
};

function staff(login: string, orgId: number, extra: Partial<Caller> = {}): Caller {
  return {
    userId: login === "ann" ? 7 : orgId * 10,
    login,
    contactId: login === "ann" ? 501 : orgId * 10 + 1,
    name: login,
    email: "",
    kind: "staff",
    profiles: ["Administrator"],
    isAdmin: true,
    allowedOrgIds: [],
    orgId,
    credentials: { user: login, password: "pw" },
    ...extra,
  };
}

async function setup(
  overrides: Partial<IntegrationsConfig> = {},
  extra: Partial<BuildServicesOptions> = {},
  configExtra: Partial<Config> = {},
) {
  const itop = new MiniItop();
  const net = new FakeNet();
  const clock = { now: Date.parse("2026-12-04T09:00:00Z") };
  const sessions = new MemorySessionStore(3_600_000, 3_600_000);
  const audit = new MemorySignInAudit();
  const config = testConfig({
    navigationPath: resolve(SCHEMA_DIR, "cmdb-navigation.json"),
    dashboardsPath: resolve(SCHEMA_DIR, "cmdb-dashboards.json"),
    auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: false, sessionStore: { kind: "memory" }, secret: "test-secret" },
  });
  const { app, services } = buildApp(
    { ...config, appBaseUrl: "https://desk.example", tenancy: { enabled: true, platformLogins: ["root"] }, integrations: { ...INTEGRATIONS, ...overrides }, ...configExtra },
    {
      client: itop.asClient(),
      schema,
      sessions,
      signInAudit: audit,
      tenants: new MemoryTenantStore(TENANTS),
      integrationFetch: net.fetch,
      integrationLookup: async (host) => (host.endsWith(".internal") ? ["10.0.0.5"] : ["203.0.113.10"]),
      integrationClock: () => clock.now,
      integrationEventDelayMs: 0,
      ...extra,
    },
  );
  await app.ready();
  const cookie = async (caller: Caller) => `intertec_sid=${await sessions.create(caller)}`;
  const ann = await cookie(staff("ann", 10));
  const gus = await cookie(staff("gus", 20));
  const agent = await cookie(staff("ivy", 10, { isAdmin: false, profiles: ["Support Agent"] }));

  /** An API client made by a tenant's administrator, through the admin API. */
  const makeClient = async (adminCookie: string, body: Record<string, unknown>) => {
    const res = await app.inject({ method: "POST", url: "/api/admin/integrations/clients", headers: { cookie: adminCookie, host: "app.example" }, payload: body });
    assert.equal(res.statusCode, 201, res.body);
    return res.json() as { data: { id: string }; clientSecret: string };
  };
  const token = async (id: string, secret: string, scope?: string, remoteAddress = "198.51.100.7") => {
    const res = await app.inject({
      method: "POST",
      url: "/api/public/oauth/token",
      remoteAddress,
      headers: { "content-type": "application/x-www-form-urlencoded", authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
      payload: new URLSearchParams({ grant_type: "client_credentials", ...(scope ? { scope } : {}) }).toString(),
    });
    return res;
  };
  const bearer = async (id: string, secret: string, scope?: string) => (await token(id, secret, scope)).json().access_token as string;
  const api = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, accessToken: string, payload?: unknown, remoteAddress = "198.51.100.7") =>
    app.inject({ method, url, remoteAddress, headers: { authorization: `Bearer ${accessToken}` }, ...(payload !== undefined ? { payload: payload as object } : {}) });

  return { app, services, itop, net, clock, audit, ann, gus, agent, makeClient, token, bearer, api };
}

type Env = Awaited<ReturnType<typeof setup>>;

// ── Units ────────────────────────────────────────────────────────────────────

describe("webhook signatures (Standard Webhooks)", () => {
  it("matches the specification's test vector", () => {
    // From the Standard Webhooks reference libraries.
    const sig = signWebhook("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", "msg_p5jXN8AQM9LWM0D4loKWxJek", 1614265330, '{"test": 2432232314}');
    assert.equal(sig, "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=");
  });

  it("verifies its own signatures and refuses tampering and replays", () => {
    const secret = "whsec_" + Buffer.from("0123456789abcdef0123456789abcdef").toString("base64");
    const body = '{"type":"incident.created"}';
    const signature = signWebhook(secret, "msg_1", 1_000_000, body);
    assert.equal(verifyWebhook(secret, { id: "msg_1", timestamp: "1000000", signature }, body, 1_000_010), true);
    assert.equal(verifyWebhook(secret, { id: "msg_1", timestamp: "1000000", signature }, body + " ", 1_000_010), false);
    assert.equal(verifyWebhook(secret, { id: "msg_2", timestamp: "1000000", signature }, body, 1_000_010), false);
    assert.equal(verifyWebhook(secret, { id: "msg_1", timestamp: "1000000", signature }, body, 1_000_000 + 3_600), false);
    assert.equal(verifyWebhook("whsec_" + Buffer.from("another key").toString("base64"), { id: "msg_1", timestamp: "1000000", signature }, body, 1_000_010), false);
  });
});

describe("access tokens", () => {
  it("round-trip, expire, and refuse forgeries and other keys", () => {
    let now = 1_000_000_000;
    const signer = new TokenSigner("k", () => now);
    const { token } = signer.issue({ c: "cli_x", t: "acme", s: ["tickets:read"], v: 1 }, 60);
    assert.equal(signer.verify(token)?.c, "cli_x");
    const [body, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), t: "globex" })).toString("base64url");
    assert.equal(signer.verify(`${forged}.${mac}`), undefined);
    assert.equal(new TokenSigner("other", () => now).verify(token), undefined);
    now += 61_000;
    assert.equal(signer.verify(token), undefined);
  });
});

describe("network checks", () => {
  it("matches IP allow-lists, v4 and v6, mapped addresses included", () => {
    const list = normalizeAllowList(["203.0.113.0/24", "2001:db8::/32", "198.51.100.7"]);
    assert.equal(ipAllowed("203.0.113.99", list), true);
    assert.equal(ipAllowed("::ffff:203.0.113.99", list), true);
    assert.equal(ipAllowed("2001:db8:1::5", list), true);
    assert.equal(ipAllowed("198.51.100.7", list), true);
    assert.equal(ipAllowed("198.51.100.8", list), false);
    assert.equal(ipAllowed("anything", []), true);
    assert.throws(() => normalizeAllowList(["10.0.0.0/33"]));
    assert.throws(() => normalizeAllowList(["example.com"]));
  });

  it("knows private, loopback and metadata addresses", () => {
    for (const ip of ["10.1.2.3", "127.0.0.1", "169.254.169.254", "192.168.1.1", "172.20.0.1", "::1", "fd00::1", "::ffff:10.0.0.1"]) {
      assert.equal(isPrivateAddress(ip), true, ip);
    }
    assert.equal(isPrivateAddress("203.0.113.10"), false);
  });

  it("answers in Teams only to Microsoft's hosts", () => {
    const hosts = ["smba.trafficmanager.net", "*.botframework.com"];
    assert.equal(hostAllowed("https://smba.trafficmanager.net/emea/", hosts), true);
    assert.equal(hostAllowed("https://europe.botframework.com/", hosts), true);
    assert.equal(hostAllowed("https://botframework.com.evil.example/", hosts), false);
    assert.equal(hostAllowed("http://smba.trafficmanager.net/", hosts), false);
  });
});

describe("deprecation policy", () => {
  const at = (iso: string) => new Date(iso);

  it("refuses less than 12 months' notice", () => {
    assert.throws(() => assertPolicy([{ path: "/api/public/v1/x", deprecatedAt: at("2027-01-01"), sunsetAt: at("2027-12-31"), link: "https://x" }]), /12 months/);
    assert.doesNotThrow(() => assertPolicy([{ path: "/api/public/v1/x", deprecatedAt: at("2027-01-01"), sunsetAt: at("2028-01-01"), link: "https://x" }]));
  });

  it("sends Deprecation, Sunset and Link, then 410 after the sunset", async () => {
    const entry: Deprecation = { path: "/api/public/v1/old", deprecatedAt: at("2027-01-01T00:00:00Z"), sunsetAt: at("2028-01-01T00:00:00Z"), link: "https://docs.example/changes" };
    let now = Date.parse("2027-06-01T00:00:00Z");
    const app = Fastify();
    registerDeprecations(app, [entry], () => now);
    app.get("/api/public/v1/old", async () => ({ ok: true }));
    app.get("/api/public/v1/new", async () => ({ ok: true }));
    const old = await app.inject("/api/public/v1/old");
    assert.equal(old.statusCode, 200);
    assert.equal(old.headers["deprecation"], `@${Date.parse("2027-01-01T00:00:00Z") / 1000}`);
    assert.equal(old.headers["sunset"], "Sat, 01 Jan 2028 00:00:00 GMT");
    assert.match(String(old.headers["link"]), /rel="deprecation"/);
    assert.equal((await app.inject("/api/public/v1/new")).headers["deprecation"], undefined);
    now = Date.parse("2028-01-02T00:00:00Z");
    assert.equal((await app.inject("/api/public/v1/old")).statusCode, 410);
    await app.close();
  });
});

describe("the OpenAPI document", () => {
  it("is what docs/api/openapi.json holds (regenerate with npm run api:openapi)", () => {
    const committed = JSON.parse(readFileSync(resolve(import.meta.dirname, "..", "..", "docs", "api", "openapi.json"), "utf8"));
    assert.deepEqual(committed, buildOpenApi(schema, "Servicedesk"));
  });

  it("never names the system of record", () => {
    assert.doesNotMatch(JSON.stringify(buildOpenApi(schema, "Servicedesk")), /itop|combodo/i);
  });
});

// ── End to end over the routes ───────────────────────────────────────────────

describe("public API: client credentials and the guard", () => {
  let env: Env;
  before(async () => {
    env = await setup();
  });
  after(async () => env.app.close());

  it("serves the spec without a token", async () => {
    const res = await env.app.inject({ method: "GET", url: "/api/public/v1/openapi.json" });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().openapi, "3.1.0");
  });

  it("issues a token for good credentials (Basic or form) and refuses bad ones", async () => {
    const { data, clientSecret } = await env.makeClient(env.ann, { name: "Monitoring", scopes: ["tickets:read"] });
    const ok = await env.token(data.id, clientSecret);
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().token_type, "Bearer");
    assert.equal(ok.json().scope, "tickets:read");
    assert.equal(ok.headers["cache-control"], "no-store");

    const form = await env.app.inject({
      method: "POST",
      url: "/api/public/oauth/token",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      payload: `grant_type=client_credentials&client_id=${data.id}&client_secret=${encodeURIComponent(clientSecret)}`,
    });
    assert.equal(form.statusCode, 200, form.body);

    const wrong = await env.token(data.id, clientSecret + "x");
    assert.equal(wrong.statusCode, 401);
    assert.equal(wrong.json().error, "invalid_client");
    const grant = await env.app.inject({ method: "POST", url: "/api/public/oauth/token", payload: { grant_type: "password", client_id: data.id, client_secret: clientSecret } });
    assert.equal(grant.json().error, "unsupported_grant_type");
    const scope = await env.token(data.id, clientSecret, "tickets:write");
    assert.equal(scope.statusCode, 400);
    assert.equal(scope.json().error, "invalid_scope");
    assert.ok(env.audit["entries"].some((e: { event: string }) => e.event === "api_token_refused"));
  });

  it("needs a valid bearer token on every v1 route, unknown ones included", async () => {
    const none = await env.app.inject({ method: "GET", url: "/api/public/v1/incidents" });
    assert.equal(none.statusCode, 401);
    assert.match(String(none.headers["www-authenticate"]), /^Bearer/);
    assert.equal((await env.api("GET", "/api/public/v1/incidents", "garbage")).statusCode, 401);
    assert.equal((await env.api("GET", "/api/public/v1/nothing-here", "garbage")).statusCode, 401);
    // A session cookie is not a way in.
    const cookie = await env.app.inject({ method: "GET", url: "/api/public/v1/incidents", headers: { cookie: env.ann } });
    assert.equal(cookie.statusCode, 401);
  });

  it("expires tokens, and voids them when the secret rotates or the client is disabled", async () => {
    const { data, clientSecret } = await env.makeClient(env.ann, { name: "Expiry", scopes: ["tickets:read"] });
    const first = await env.bearer(data.id, clientSecret);
    assert.equal((await env.api("GET", "/api/public/v1/incidents", first)).statusCode, 200);

    const rotated = await env.app.inject({ method: "POST", url: `/api/admin/integrations/clients/${data.id}/rotate-secret`, headers: { cookie: env.ann, host: "app.example" } });
    assert.equal(rotated.statusCode, 200);
    assert.equal((await env.api("GET", "/api/public/v1/incidents", first)).statusCode, 401);
    assert.equal((await env.token(data.id, clientSecret)).statusCode, 401, "the old secret no longer works");
    const newSecret = rotated.json().clientSecret as string;
    const second = await env.bearer(data.id, newSecret);
    assert.equal((await env.api("GET", "/api/public/v1/incidents", second)).statusCode, 200);

    await env.app.inject({ method: "PATCH", url: `/api/admin/integrations/clients/${data.id}`, headers: { cookie: env.ann, host: "app.example" }, payload: { status: "disabled" } });
    assert.equal((await env.api("GET", "/api/public/v1/incidents", second)).statusCode, 401);
    assert.equal((await env.token(data.id, newSecret)).statusCode, 401);

    await env.app.inject({ method: "PATCH", url: `/api/admin/integrations/clients/${data.id}`, headers: { cookie: env.ann, host: "app.example" }, payload: { status: "active" } });
    const third = await env.bearer(data.id, newSecret);
    env.clock.now += 3_601_000;
    assert.equal((await env.api("GET", "/api/public/v1/incidents", third)).statusCode, 401, "expired");
  });

  it("holds each token to its scopes", async () => {
    const { data, clientSecret } = await env.makeClient(env.ann, { name: "Scopes", scopes: ["tickets:read", "contacts:read"] });
    const readOnly = await env.bearer(data.id, clientSecret);
    const write = await env.api("POST", "/api/public/v1/incidents", readOnly, { fields: { title: "x" } });
    assert.equal(write.statusCode, 403);
    assert.match(String(write.headers["www-authenticate"]), /insufficient_scope/);
    assert.equal((await env.api("GET", "/api/public/v1/cis", readOnly)).statusCode, 403);
    assert.equal((await env.api("GET", "/api/public/v1/webhooks", readOnly)).statusCode, 403);
    // A token asked for fewer scopes gets only those.
    const contactsOnly = await env.bearer(data.id, clientSecret, "contacts:read");
    assert.equal((await env.api("GET", "/api/public/v1/incidents", contactsOnly)).statusCode, 403);
    assert.equal((await env.api("GET", "/api/public/v1/contacts", contactsOnly)).statusCode, 200);
  });

  it("narrowing a client's scopes voids its tokens at once", async () => {
    const { data, clientSecret } = await env.makeClient(env.ann, { name: "Narrow", scopes: ["tickets:read", "tickets:write"] });
    const t = await env.bearer(data.id, clientSecret);
    await env.app.inject({ method: "PATCH", url: `/api/admin/integrations/clients/${data.id}`, headers: { cookie: env.ann, host: "app.example" }, payload: { scopes: ["tickets:read"] } });
    assert.equal((await env.api("GET", "/api/public/v1/incidents", t)).statusCode, 401);
  });

  it("rate-limits per client, with RateLimit headers and Retry-After", async () => {
    const { data, clientSecret } = await env.makeClient(env.ann, { name: "Chatty", scopes: ["tickets:read"], rateLimitPerMinute: 3 });
    const other = await env.makeClient(env.ann, { name: "Quiet", scopes: ["tickets:read"], rateLimitPerMinute: 3 });
    const t = await env.bearer(data.id, clientSecret);
    const first = await env.api("GET", "/api/public/v1/incidents", t);
    assert.equal(first.headers["ratelimit-limit"], "3");
    assert.equal(first.headers["ratelimit-remaining"], "2");
    await env.api("GET", "/api/public/v1/incidents", t);
    await env.api("GET", "/api/public/v1/incidents", t);
    const over = await env.api("GET", "/api/public/v1/incidents", t);
    assert.equal(over.statusCode, 429);
    assert.ok(Number(over.headers["retry-after"]) >= 1);
    // Another client has its own budget.
    const t2 = await env.bearer(other.data.id, other.clientSecret);
    assert.equal((await env.api("GET", "/api/public/v1/incidents", t2)).statusCode, 200);
    env.clock.now += 61_000;
    assert.equal((await env.api("GET", "/api/public/v1/incidents", t)).statusCode, 200);
  });

  it("enforces the IP allow-list at the token endpoint and on every call", async () => {
    const { data, clientSecret } = await env.makeClient(env.ann, { name: "Fenced", scopes: ["tickets:read"], ipAllowList: ["198.51.100.0/24"] });
    assert.equal((await env.token(data.id, clientSecret, undefined, "203.0.113.50")).statusCode, 403);
    const t = await env.bearer(data.id, clientSecret);
    assert.equal((await env.api("GET", "/api/public/v1/incidents", t, undefined, "198.51.100.200")).statusCode, 200);
    assert.equal((await env.api("GET", "/api/public/v1/incidents", t, undefined, "203.0.113.50")).statusCode, 403);
  });

  it("slows down an address after repeated failed client authentications", async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await env.token("cli_000000000000000000000000", "nope", undefined, "192.0.2.99")).statusCode;
    assert.equal(last, 429);
  });
});

describe("public API: tenant isolation", () => {
  let env: Env;
  let acme: string;
  let globex: string;
  before(async () => {
    env = await setup();
    const a = await env.makeClient(env.ann, { name: "Acme sync", scopes: ["tickets:read", "tickets:write", "contacts:read", "organizations:read"] });
    const g = await env.makeClient(env.gus, { name: "Globex sync", scopes: ["tickets:read", "tickets:write"] });
    acme = await env.bearer(a.data.id, a.clientSecret);
    globex = await env.bearer(g.data.id, g.clientSecret);
  });
  after(async () => env.app.close());

  it("lists only the client's tenant's records", async () => {
    const res = await env.api("GET", "/api/public/v1/incidents", acme);
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.json().data.map((r: { id: number }) => r.id).sort(), [300, 301]);
    const theirs = await env.api("GET", "/api/public/v1/incidents", globex);
    assert.deepEqual(theirs.json().data.map((r: { id: number }) => r.id), [400]);
    const orgs = await env.api("GET", "/api/public/v1/organizations", acme);
    assert.deepEqual(orgs.json().data.map((r: { id: number }) => r.id).sort(), [10, 11]);
    // Every call ran as the service account, never as a person.
    assert.ok(env.itop.calls.every((c) => c.as === "service"));
  });

  it("filters, and refuses unknown parameters", async () => {
    const res = await env.api("GET", "/api/public/v1/incidents?status=assigned", acme);
    assert.deepEqual(res.json().data.map((r: { id: number }) => r.id), [301]);
    assert.equal((await env.api("GET", "/api/public/v1/incidents?org=20", acme)).statusCode, 400);
  });

  it("cannot read, change or act on another tenant's record by its id", async () => {
    assert.equal((await env.api("GET", "/api/public/v1/incidents/400", acme)).statusCode, 404);
    assert.equal((await env.api("PATCH", "/api/public/v1/incidents/400", acme, { fields: { title: "pwned" } })).statusCode, 404);
    assert.equal((await env.api("POST", "/api/public/v1/incidents/400/actions/ev_resolve", acme, {})).statusCode, 404);
    assert.equal(env.itop.rows.find((r) => r.id === 400)!.fields["title"], "Globex secret");
    assert.equal((await env.api("GET", "/api/public/v1/incidents/300", acme)).statusCode, 200);
    // Another resource's id does not read through this one.
    assert.equal((await env.api("GET", "/api/public/v1/incidents/501", acme)).statusCode, 404);
  });

  it("cannot create a record in another tenant's organisation", async () => {
    const res = await env.api("POST", "/api/public/v1/incidents", acme, {
      fields: { title: "Sneaky", description: "x", org_id: 20, caller_id: 601 },
    });
    assert.ok(res.statusCode === 403 || res.statusCode === 400, `${res.statusCode} ${res.body}`);
    assert.ok(!env.itop.rows.some((r) => r.fields["title"] === "Sneaky"));
  });

  it("creates and updates in its own tenant, noting the client in the history comment", async () => {
    const res = await env.api("POST", "/api/public/v1/incidents", acme, {
      fields: { title: "From monitoring", description: "Disk full", org_id: 10, caller_id: 501 },
    });
    assert.equal(res.statusCode, 201, res.body);
    const id = res.json().data.id as number;
    assert.equal(res.headers["location"], `/api/public/v1/incidents/${id}`);
    const create = env.itop.calls.find((c) => c.verb === "core/create")!;
    assert.match(String(create.params["comment"]), /API client "Acme sync"/);
    const patch = await env.api("PATCH", `/api/public/v1/incidents/${id}`, acme, { fields: { title: "Disk full on srv1" } });
    assert.equal(patch.statusCode, 200, patch.body);
    assert.equal(env.itop.rows.find((r) => r.id === id)!.fields["title"], "Disk full on srv1");
    assert.ok(env.audit["entries"].some((e: { event: string; detail?: string }) => e.event === "api_request" && /POST \/api\/public\/v1\/incidents -> 201/.test(e.detail ?? "")));
  });

  it("keeps API clients to their administrator's tenant", async () => {
    const mine = await env.app.inject({ method: "GET", url: "/api/admin/integrations/clients", headers: { cookie: env.gus, host: "app.example" } });
    assert.deepEqual(mine.json().data.map((c: { name: string }) => c.name), ["Globex sync"]);
    const acmeClient = (await env.app.inject({ method: "GET", url: "/api/admin/integrations/clients", headers: { cookie: env.ann, host: "app.example" } })).json().data[0];
    const peek = await env.app.inject({ method: "GET", url: `/api/admin/integrations/clients/${acmeClient.id}`, headers: { cookie: env.gus, host: "app.example" } });
    assert.equal(peek.statusCode, 404);
    const del = await env.app.inject({ method: "DELETE", url: `/api/admin/integrations/clients/${acmeClient.id}`, headers: { cookie: env.gus, host: "app.example" } });
    assert.equal(del.statusCode, 404);
    assert.ok(!JSON.stringify(mine.json()).includes("secretHash"));
  });

  it("keeps client administration to administrators", async () => {
    const res = await env.app.inject({ method: "GET", url: "/api/admin/integrations/clients", headers: { cookie: env.agent, host: "app.example" } });
    assert.equal(res.statusCode, 403);
  });
});

describe("webhooks", () => {
  let env: Env;
  let acmeHook: { id: string; secret: string };
  before(async () => {
    env = await setup();
  });
  after(async () => env.app.close());

  const admin = (cookie: string, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
    env.app.inject({ method, url, headers: { cookie, host: "app.example" }, ...(payload !== undefined ? { payload: payload as object } : {}) });

  it("refuses plain http and private or local addresses", async () => {
    for (const url of ["http://hooks.example.com/x", "https://127.0.0.1/x", "https://localhost/x", "https://169.254.169.254/latest"]) {
      const res = await admin(env.ann, "POST", "/api/admin/integrations/webhooks", { url, events: ["*"] });
      assert.equal(res.statusCode, 400, url);
    }
    assert.equal((await admin(env.ann, "POST", "/api/admin/integrations/webhooks", { url: "https://hooks.example.com/x", events: ["nope.event"] })).statusCode, 400);
  });

  it("delivers signed events for the tenant's own records only", async () => {
    const created = await admin(env.ann, "POST", "/api/admin/integrations/webhooks", { url: "https://hooks.example.com/acme", events: ["incident.created", "incident.status_changed"] });
    assert.equal(created.statusCode, 201, created.body);
    acmeHook = { id: created.json().data.id, secret: created.json().secret };
    assert.match(acmeHook.secret, /^whsec_/);
    await admin(env.gus, "POST", "/api/admin/integrations/webhooks", { url: "https://hooks.example.com/globex", events: ["*"] });

    // Writes through the public API become events.
    const a = await env.makeClient(env.ann, { name: "Acme", scopes: ["tickets:write", "tickets:read"] });
    const t = await env.bearer(a.data.id, a.clientSecret);
    const res = await env.api("POST", "/api/public/v1/incidents", t, { fields: { title: "Webhook me", description: "x", org_id: 10, caller_id: 501 } });
    assert.equal(res.statusCode, 201, res.body);
    await env.services.integrations!.events.flush();
    await env.services.integrations!.webhooks.idle();

    const acme = env.net.to("https://hooks.example.com/acme");
    assert.equal(acme.length, 1);
    assert.equal(env.net.to("https://hooks.example.com/globex").length, 0, "another tenant's webhook hears nothing");
    const sent = acme[0]!;
    const payload = JSON.parse(sent.body);
    assert.equal(payload.type, "incident.created");
    assert.equal(payload.data.id, res.json().data.id);
    assert.equal(payload.data.fields.title, "Webhook me");
    assert.equal(
      verifyWebhook(acmeHook.secret, { id: sent.headers["webhook-id"]!, timestamp: sent.headers["webhook-timestamp"]!, signature: sent.headers["webhook-signature"]! }, sent.body, Math.floor(env.clock.now / 1000)),
      true,
    );

    // A change by a person on the staff screens is an event too, for its own tenant.
    env.net.sent = [];
    const change = await env.app.inject({ method: "PATCH", url: "/api/objects/Incident/400", headers: { cookie: env.gus, host: "app.example" }, payload: { fields: { title: "Globex secret (edited)" } } });
    assert.equal(change.statusCode, 200, change.body);
    await env.services.integrations!.events.flush();
    await env.services.integrations!.webhooks.idle();
    assert.equal(env.net.to("https://hooks.example.com/acme").length, 0);
    const globex = env.net.to("https://hooks.example.com/globex");
    assert.equal(globex.length, 1);
    assert.equal(JSON.parse(globex[0]!.body).type, "incident.updated");
    assert.equal(JSON.parse(globex[0]!.body).data.id, 400);
  });

  it("retries with backoff and keeps a delivery log", async () => {
    env.net.sent = [];
    env.net.receiver = [500, 503];
    const ping = await admin(env.ann, "POST", `/api/admin/integrations/webhooks/${acmeHook.id}/ping`);
    assert.equal(ping.statusCode, 200, ping.body);
    const first = ping.json().data;
    assert.equal(first.status, "pending");
    assert.equal(first.attempts[0].statusCode, 500);
    const wait = Date.parse(first.nextAttemptAt) - env.clock.now;
    assert.ok(wait >= 27_000 && wait <= 33_000, `first retry after about 30 s, got ${wait}`);

    const webhooks = env.services.integrations!.webhooks;
    assert.equal(await webhooks.runDue(), 0, "nothing due yet");
    env.clock.now += 40_000;
    assert.equal(await webhooks.runDue(), 1);
    env.clock.now += 3 * 60_000;
    await webhooks.runDue();

    const log = await admin(env.ann, "GET", `/api/admin/integrations/webhooks/${acmeHook.id}/deliveries`);
    const latest = log.json().data[0];
    assert.equal(latest.id, first.id);
    assert.equal(latest.status, "succeeded");
    assert.deepEqual(latest.attempts.map((x: { statusCode: number }) => x.statusCode), [500, 503, 200]);
    // Every attempt carries the same webhook-id, so receivers can dedupe.
    const ids = new Set(env.net.to("https://hooks.example.com/acme").map((s) => s.headers["webhook-id"]));
    assert.equal(ids.size, 1);
  });

  it("gives up after the last attempt", async () => {
    env.net.receiver = Array(10).fill(500);
    const first = (await admin(env.ann, "POST", `/api/admin/integrations/webhooks/${acmeHook.id}/ping`)).json().data;
    const webhooks = env.services.integrations!.webhooks;
    for (let i = 0; i < 8; i++) {
      env.clock.now += 25 * 3_600_000;
      await webhooks.runDue();
    }
    const log = (await admin(env.ann, "GET", `/api/admin/integrations/webhooks/${acmeHook.id}/deliveries`)).json().data;
    const done = log.find((d: { id: string }) => d.id === first.id);
    assert.equal(done.status, "failed");
    assert.equal(done.attempts.length, 7);
    env.net.receiver = [];
    const again = await admin(env.ann, "POST", `/api/admin/integrations/webhooks/${acmeHook.id}/deliveries/${first.id}/redeliver`);
    assert.equal(again.json().data.status, "succeeded");
  });

  it("refuses to deliver to a host that resolves to a private address", async () => {
    const created = await admin(env.ann, "POST", "/api/admin/integrations/webhooks", { url: "https://hooks.internal/x", events: ["ping"] });
    assert.equal(created.statusCode, 201);
    const before = env.net.sent.length;
    const ping = (await admin(env.ann, "POST", `/api/admin/integrations/webhooks/${created.json().data.id}/ping`)).json().data;
    assert.match(ping.attempts[0].error, /private address/);
    assert.equal(env.net.sent.length, before, "nothing was sent");
  });

  it("keeps webhooks to their tenant", async () => {
    assert.equal((await admin(env.gus, "GET", `/api/admin/integrations/webhooks/${acmeHook.id}`)).statusCode, 404);
    assert.equal((await admin(env.gus, "GET", `/api/admin/integrations/webhooks/${acmeHook.id}/deliveries`)).statusCode, 404);
    assert.equal((await admin(env.gus, "DELETE", `/api/admin/integrations/webhooks/${acmeHook.id}`)).statusCode, 404);
    const list = (await admin(env.gus, "GET", "/api/admin/integrations/webhooks")).json().data;
    assert.ok(list.every((w: { tenantId: string }) => w.tenantId === "globex"));
  });

  it("can be managed through the public API with webhooks:manage", async () => {
    const c = await env.makeClient(env.ann, { name: "Hook admin", scopes: ["webhooks:manage"] });
    const t = await env.bearer(c.data.id, c.clientSecret);
    const list = await env.api("GET", "/api/public/v1/webhooks", t);
    assert.equal(list.statusCode, 200);
    assert.ok(list.json().data.some((w: { id: string }) => w.id === acmeHook.id));
    const made = await env.api("POST", "/api/public/v1/webhooks", t, { url: "https://hooks.example.com/api-made", events: ["contact.created"] });
    assert.equal(made.statusCode, 201, made.body);
    assert.equal((await env.api("DELETE", `/api/public/v1/webhooks/${made.json().data.id}`, t)).statusCode, 204);
  });

  it("formats Teams channel notifications as an Adaptive Card", async () => {
    const created = await admin(env.ann, "POST", "/api/admin/integrations/webhooks", { url: "https://prod-01.westeurope.logic.azure.com/workflows/abc", events: ["ping"], format: "teams" });
    env.net.sent = [];
    await admin(env.ann, "POST", `/api/admin/integrations/webhooks/${created.json().data.id}/ping`);
    const body = JSON.parse(env.net.to("https://prod-01.westeurope.logic.azure.com/")[0]!.body);
    assert.equal(body.type, "message");
    assert.equal(body.attachments[0].contentType, "application/vnd.microsoft.card.adaptive");
  });
});

describe("Microsoft Teams bot", () => {
  let env: Env;
  before(async () => {
    env = await setup();
  });
  after(async () => env.app.close());

  const jwt = (claims: Record<string, unknown>, kid = "k1") => {
    const h = Buffer.from(JSON.stringify({ alg: "RS256", kid, typ: "JWT" })).toString("base64url");
    const p = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const s = rsaSign("RSA-SHA256", Buffer.from(`${h}.${p}`), botKeys.privateKey).toString("base64url");
    return `${h}.${p}.${s}`;
  };
  const SERVICE_URL = "https://smba.trafficmanager.net/emea/";
  const goodClaims = () => ({ iss: "https://api.botframework.com", aud: "bot-app-id", exp: Math.floor(env.clock.now / 1000) + 600, serviceurl: SERVICE_URL });
  const activity = (text: string, value?: unknown, aadObjectId = "aad-ann") => ({
    type: "message",
    id: `act-${Math.random()}`,
    text,
    ...(value ? { value } : {}),
    serviceUrl: SERVICE_URL,
    channelId: "msteams",
    from: { id: "29:ann", name: "Ann A", aadObjectId },
    recipient: { id: "28:bot", name: "Desk" },
    conversation: { id: "a:conv1", tenantId: "entra-tenant" },
  });
  const send = (body: unknown, token = jwt(goodClaims())) =>
    env.app.inject({ method: "POST", url: "/api/integrations/teams/messages", headers: { authorization: `Bearer ${token}` }, payload: body as object });
  const lastReply = () => JSON.parse(env.net.to("https://smba.trafficmanager.net/").at(-1)!.body);

  it("refuses activities without a valid Bot Framework token", async () => {
    const body = activity("help");
    assert.equal((await env.app.inject({ method: "POST", url: "/api/integrations/teams/messages", payload: body })).statusCode, 401);
    assert.equal((await send(body, jwt({ ...goodClaims(), aud: "someone-else" }))).statusCode, 401);
    assert.equal((await send(body, jwt({ ...goodClaims(), iss: "https://evil.example" }))).statusCode, 401);
    assert.equal((await send(body, jwt({ ...goodClaims(), exp: Math.floor(env.clock.now / 1000) - 3_600 }))).statusCode, 401);
    assert.equal((await send(body, jwt({ ...goodClaims(), serviceurl: "https://elsewhere.example/" }))).statusCode, 401);
    assert.equal((await send(body, jwt(goodClaims(), "unknown-kid"))).statusCode, 401);
    const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const h = Buffer.from(JSON.stringify({ alg: "RS256", kid: "k1" })).toString("base64url");
    const p = Buffer.from(JSON.stringify(goodClaims())).toString("base64url");
    const forged = `${h}.${p}.${rsaSign("RSA-SHA256", Buffer.from(`${h}.${p}`), other.privateKey).toString("base64url")}`;
    assert.equal((await send(body, forged)).statusCode, 401);
    assert.equal((await send(body)).statusCode, 200);
    // The reply went to the activity's conversation, with the bot's app token.
    const reply = env.net.to("https://smba.trafficmanager.net/emea/v3/conversations/a%3Aconv1/activities/").at(-1)!;
    assert.equal(reply.headers["authorization"], "Bearer bot-app-token");
  });

  it("does nothing for an unlinked Teams user but explain how to link", async () => {
    await send(activity("approvals"));
    assert.match(lastReply().text, /not connected/);
  });

  it("links with a code made in the service desk, and only that way", async () => {
    assert.equal((await send(activity("link ABCDEFGH"))).statusCode, 200);
    assert.match(lastReply().text, /not valid/);
    const made = await env.app.inject({ method: "POST", url: "/api/me/teams/link-code", headers: { cookie: env.ann, host: "app.example" } });
    assert.equal(made.statusCode, 200, made.body);
    const code = made.json().code as string;
    await send(activity(`<at>Desk</at> link ${code.toLowerCase()}`));
    assert.match(lastReply().text, /Connected: you are ann/);
    // One use only.
    await send(activity(`link ${code}`, undefined, "aad-mallory"));
    assert.match(lastReply().text, /not valid/);
    const status = await env.app.inject({ method: "GET", url: "/api/me/teams", headers: { cookie: env.ann, host: "app.example" } });
    assert.equal(status.json().links[0].teamsName, "Ann A");
  });

  it("raises a request as the linked person, in their organisation", async () => {
    await send(activity("new Laptop is slow"));
    assert.equal(lastReply().attachments[0].contentType, "application/vnd.microsoft.card.adaptive");
    await send(activity("", { action: "raise", title: "Laptop is slow", description: "Takes minutes to boot", urgency: "3" }));
    const create = env.itop.calls.filter((c) => c.verb === "core/create").at(-1)!;
    assert.equal(create.params["class"], "UserRequest");
    const fields = create.params["fields"] as Record<string, unknown>;
    assert.equal(fields["caller_id"], 501);
    assert.equal(fields["org_id"], 10);
    assert.match(String(create.params["comment"]), /Microsoft Teams/);
    assert.match(lastReply().text, /^Raised /);
  });

  it("stops acting for an account that was disabled", async () => {
    env.itop.rows.find((r) => r.class === "UserLocal" && r.id === 7)!.fields["status"] = "disabled";
    await send(activity("approvals"));
    assert.match(lastReply().text, /disabled/);
    env.itop.rows.find((r) => r.class === "UserLocal" && r.id === 7)!.fields["status"] = "enabled";
  });

  it("never sends its token to a service URL outside Microsoft's hosts", async () => {
    const before = env.net.sent.length;
    const evil = { ...activity("help"), serviceUrl: "https://evil.example/" };
    const res = await send(evil, jwt({ ...goodClaims(), serviceurl: "https://evil.example/" }));
    assert.equal(res.statusCode, 200);
    assert.ok(env.net.sent.slice(before).every((s) => !s.url.startsWith("https://evil.example")));
  });

  it("unlinks", async () => {
    const res = await env.app.inject({ method: "DELETE", url: "/api/me/teams/link", headers: { cookie: env.ann, host: "app.example" } });
    assert.equal(res.statusCode, 204);
    await send(activity("approvals"));
    assert.match(lastReply().text, /not connected/);
  });
});

// ── HA-09: each outside dependency down in turn ──────────────────────────────

describe("graceful degradation (HA-09)", () => {
  let env: Env;
  let smtpUp = false;
  const delivered: Mail[] = [];
  before(async () => {
    env = await setup(
      {},
      {
        // SMTP: refuses connections until smtpUp; every email goes through the outbox.
        mailer: {
          send: async (m) => {
            if (!smtpUp) throw new Error("connect ECONNREFUSED smtp.example:587");
            delivered.push(m);
          },
        },
        mailOutbox: new MemoryOutboxStore(),
      },
    );
  });
  after(async () => env.app.close());

  const admin = (cookie: string, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
    env.app.inject({ method, url, headers: { cookie, host: "app.example" }, ...(payload !== undefined ? { payload: payload as object } : {}) });

  /** The core of the desk: log a ticket by API, read it, change it on the staff screens. */
  async function coreFlowsWork(title: string): Promise<number> {
    const c = await env.makeClient(env.ann, { name: `Core ${title}`, scopes: ["tickets:write", "tickets:read"] });
    const t = await env.bearer(c.data.id, c.clientSecret);
    const created = await env.api("POST", "/api/public/v1/incidents", t, { fields: { title, description: "x", org_id: 10, caller_id: 501 } });
    assert.equal(created.statusCode, 201, created.body);
    const id = created.json().data.id as number;
    const read = await env.api("GET", `/api/public/v1/incidents/${id}`, t);
    assert.equal(read.statusCode, 200, read.body);
    const edit = await admin(env.ann, "PATCH", `/api/objects/Incident/${id}`, { fields: { title: `${title} (edited)` } });
    assert.equal(edit.statusCode, 200, edit.body);
    return id;
  }

  it("webhook receivers unreachable: tickets are logged and changed; deliveries wait to retry", async () => {
    const hook = await admin(env.ann, "POST", "/api/admin/integrations/webhooks", { url: "https://hooks.example.com/down", events: ["*"] });
    assert.equal(hook.statusCode, 201, hook.body);
    env.net.down = ["https://hooks.example.com/"];
    try {
      await coreFlowsWork("Webhooks down");
      await env.services.integrations!.events.flush();
      await env.services.integrations!.webhooks.idle();
      const log = (await admin(env.ann, "GET", `/api/admin/integrations/webhooks/${hook.json().data.id}/deliveries`)).json().data;
      assert.ok(log.length >= 1);
      assert.ok(log.every((d: { status: string }) => d.status === "pending"), JSON.stringify(log.map((d: { status: string }) => d.status)));
    } finally {
      env.net.down = [];
    }
  });

  it("SMTP down: tickets are logged and changed; email is queued, not lost, and goes out when SMTP is back", async () => {
    const outbox = env.services.mailOutbox!;
    assert.ok(outbox, "the outbox is in front of the mailer");
    await coreFlowsWork("SMTP down");
    // An email asked for while SMTP is down: accepted, queued.
    await outbox.send({ to: "ana@acme.test", subject: "Your ticket", text: "t", html: "<p>t</p>", dedupeKey: "ha09-1" });
    const during = await outbox.stats();
    assert.equal(during.pending, 1);
    assert.equal(delivered.length, 0);
    // Back up: the next pass delivers it once.
    smtpUp = true;
    (env.services.mailOutbox as unknown as { store: MemoryOutboxStore }).store.rows.forEach((row) => (row.nextAt = 0));
    assert.equal(await outbox.drain(), 1);
    assert.equal(delivered.length, 1);
    assert.equal((await outbox.stats()).pending, 0);
    // The same key again (a job run twice): nothing new.
    await outbox.send({ to: "ana@acme.test", subject: "Your ticket", text: "t", html: "<p>t</p>", dedupeKey: "ha09-1" });
    assert.equal(delivered.length, 1);
  });
});

// ── PRF-07: one tenant floods the platform ───────────────────────────────────

describe("per-tenant request budget (PRF-07)", () => {
  let env: Env;
  before(async () => {
    env = await setup({}, {}, { tenantLimits: { requestsPerMinute: 1000, storageMb: 0, overrides: { acme: { requestsPerMinute: 20 } } } });
  });
  after(async () => env.app.close());

  const get = (cookie: string, url = "/api/objects/Incident") => env.app.inject({ method: "GET", url, headers: { cookie, host: "app.example" } });

  it("a flood from one tenant is cut off at its budget while the other tenant is served normally", async () => {
    // Acme floods: 60 requests at once from two of its users.
    const flood = await Promise.all(Array.from({ length: 60 }, (_, i) => get(i % 2 ? env.ann : env.agent)));
    const codes = flood.map((r) => r.statusCode);
    assert.equal(codes.filter((c) => c === 200).length, 20, JSON.stringify(codes));
    assert.equal(codes.filter((c) => c === 429).length, 40);
    const refused = flood.find((r) => r.statusCode === 429)!;
    assert.equal(refused.json().error.code, "rate_limited");
    assert.ok(Number(refused.headers["retry-after"]) >= 1);
    assert.equal(refused.headers["ratelimit-limit"], "20");

    // Globex, on the same platform at the same moment, is not affected.
    const globex = await Promise.all(Array.from({ length: 30 }, () => get(env.gus)));
    assert.ok(globex.every((r) => r.statusCode === 200), JSON.stringify(globex.map((r) => r.statusCode)));

    // Health checks and sign-in stay open to the flooding tenant.
    assert.notEqual((await get(env.ann, "/api/health")).statusCode, 429);

    // A minute later Acme is served again.
    env.clock.now += 61_000;
    const realNow = Date.now;
    Date.now = () => realNow() + 61_000;
    try {
      assert.equal((await get(env.ann)).statusCode, 200);
    } finally {
      Date.now = realNow;
    }
  });
});
