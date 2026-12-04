import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { buildApp } from "../src/app.js";
import { samlConfig, type SamlConfig } from "../src/config/security-env.js";
import { AppError } from "../src/core/errors.js";
import { SamlService } from "../src/platform/auth/saml.service.js";
import { Sealer } from "../src/platform/auth/seal.js";
import { MemoryTenantStore } from "../src/platform/tenancy/tenant.store.js";
import { FakeItopClient, getResponse, sampleDashboards, sampleNavigation, sampleSchema, testConfig } from "./helpers.js";
import { MockIdp } from "./saml-idp.js";

/**
 * SAML 2.0 sign-in (SEC-09) against a mock IdP that signs like Entra ID,
 * Okta and ADFS. Real IdPs are the owner's to run (docs/security/saml-sso.md).
 */

const ACS = "https://desk.example/api/auth/saml/acs";
const SP = "https://desk.example/api/auth/saml/metadata";

function config(idp: MockIdp, extra: Partial<SamlConfig> = {}): SamlConfig {
  return {
    spEntityId: SP,
    acsUrl: ACS,
    defaultIdp: { ssoUrl: idp.ssoUrl, certs: [idp.publicKey], entityId: idp.entityId, emailAttributes: ["email"], label: "Sign in with Contoso" },
    tenantIdps: {},
    mfaContexts: ["http://schemas.microsoft.com/claims/multipleauthn"],
    appUrl: "/",
    clockSkewSeconds: 60,
    ...extra,
  };
}

async function roundTrip(service: SamlService, tenant?: string) {
  const { url, cookie } = await service.start(tenant, "/tickets/5");
  return { url, cookie, requestId: MockIdp.requestIdOf(url) };
}

describe("SAML: the service provider side", () => {
  const idp = new MockIdp("contoso");
  const service = new SamlService(config(idp), new Sealer("x".repeat(40), "saml-state"));

  it("sends the browser to the IdP with an AuthnRequest for our ACS", async () => {
    const { url, requestId } = await roundTrip(service);
    assert.ok(url.startsWith(`${idp.ssoUrl}?SAMLRequest=`));
    assert.match(requestId, /^_[0-9a-f]{40}$/);
  });

  it("publishes SP metadata with our entity id and ACS", () => {
    const xml = service.metadata(undefined);
    assert.match(xml, new RegExp(`entityID="${SP}"`));
    assert.match(xml, new RegExp(`Location="${ACS}"`));
    assert.match(xml, /WantAssertionsSigned="true"/);
  });

  it("accepts a signed assertion that answers this browser's request, and reads email and MFA", async () => {
    const { cookie, requestId } = await roundTrip(service);
    const SAMLResponse = idp.response({ inResponseTo: requestId, acsUrl: ACS, audience: SP, email: "jane@x.io", authnContext: "http://schemas.microsoft.com/claims/multipleauthn" });
    const { identity, returnTo } = await service.finish({ SAMLResponse }, cookie);
    assert.equal(identity.email, "jane@x.io");
    assert.equal(identity.mfa, true);
    assert.equal(returnTo, "/tickets/5");
  });

  const refused = (e: unknown) => e instanceof AppError && e.code === "unauthorized";

  it("refuses an unsigned assertion", async () => {
    const { cookie, requestId } = await roundTrip(service);
    const SAMLResponse = idp.response({ inResponseTo: requestId, acsUrl: ACS, audience: SP, email: "jane@x.io", sign: false });
    await assert.rejects(service.finish({ SAMLResponse }, cookie), refused);
  });

  it("refuses an assertion signed by another key", async () => {
    const { cookie, requestId } = await roundTrip(service);
    const SAMLResponse = idp.response({ inResponseTo: requestId, acsUrl: ACS, audience: SP, email: "jane@x.io", signWith: new MockIdp("evil") });
    await assert.rejects(service.finish({ SAMLResponse }, cookie), refused);
  });

  it("refuses a signed assertion whose content was changed afterwards", async () => {
    const { cookie, requestId } = await roundTrip(service);
    const SAMLResponse = idp.response({
      inResponseTo: requestId,
      acsUrl: ACS,
      audience: SP,
      email: "jane@x.io",
      tamper: (xml) => xml.replace(/>jane@x\.io</g, ">admin@x.io<"),
    });
    await assert.rejects(service.finish({ SAMLResponse }, cookie), refused);
  });

  it("refuses another audience, another issuer, an expired assertion", async () => {
    for (const change of [{ audience: "https://other.example/sp" }, { issuer: "https://evil.test/saml" }, { notOnOrAfter: new Date(Date.now() - 10 * 60_000) }]) {
      const { cookie, requestId } = await roundTrip(service);
      const SAMLResponse = idp.response({ inResponseTo: requestId, acsUrl: ACS, audience: SP, email: "jane@x.io", ...change });
      await assert.rejects(service.finish({ SAMLResponse }, cookie), refused, JSON.stringify(change));
    }
  });

  it("refuses a response to another browser's request, without the cookie, or posted twice", async () => {
    const mine = await roundTrip(service);
    const theirs = await roundTrip(service);
    const forTheirs = idp.response({ inResponseTo: theirs.requestId, acsUrl: ACS, audience: SP, email: "jane@x.io" });
    await assert.rejects(service.finish({ SAMLResponse: forTheirs }, mine.cookie), refused);
    await assert.rejects(service.finish({ SAMLResponse: forTheirs }, undefined), refused);
    const ok = idp.response({ inResponseTo: mine.requestId, acsUrl: ACS, audience: SP, email: "jane@x.io" });
    await service.finish({ SAMLResponse: ok }, mine.cookie);
    await assert.rejects(service.finish({ SAMLResponse: ok }, mine.cookie), /already used/);
  });

  it("uses each tenant's own IdP, and the deployment's for the rest", async () => {
    const fabrikam = new MockIdp("fabrikam");
    const perTenant = new SamlService(
      config(idp, {
        tenantIdps: { fabrikam: { ssoUrl: fabrikam.ssoUrl, certs: [fabrikam.publicKey], entityId: fabrikam.entityId, emailAttributes: ["email"], label: "Fabrikam" } },
      }),
      new Sealer("x".repeat(40), "saml-state"),
    );
    const f = await roundTrip(perTenant, "fabrikam");
    assert.ok(f.url.startsWith(fabrikam.ssoUrl));
    // Fabrikam's sign-in must come from Fabrikam's IdP: Contoso's key is refused for it.
    const fromContoso = idp.response({ inResponseTo: f.requestId, acsUrl: ACS, audience: SP, email: "x@fabrikam.test" });
    await assert.rejects(perTenant.finish({ SAMLResponse: fromContoso }, f.cookie), refused);
    const fromFabrikam = fabrikam.response({ inResponseTo: f.requestId, acsUrl: ACS, audience: SP, email: "x@fabrikam.test" });
    const done = await perTenant.finish({ SAMLResponse: fromFabrikam }, f.cookie);
    assert.equal(done.tenant, "fabrikam");
    const other = await roundTrip(perTenant, "acme");
    assert.ok(other.url.startsWith(idp.ssoUrl));
  });
});

describe("SAML: settings", () => {
  it("is off by default and refuses an IdP without a signing certificate", () => {
    assert.equal(samlConfig({}, "/"), undefined);
    assert.throws(() => samlConfig({ SAML: "on", SAML_ACS_URL: ACS, SAML_IDP_SSO_URL: "https://idp.test/sso" }, "/"), /certificate/);
    assert.throws(() => samlConfig({ SAML: "on", SAML_ACS_URL: "https://desk.example/elsewhere" }, "/"), /SAML_ACS_URL/);
    const idp = new MockIdp();
    const parsed = samlConfig({ SAML: "on", SAML_ACS_URL: ACS, SAML_IDP_SSO_URL: idp.ssoUrl, SAML_IDP_CERT: idp.publicKey }, "/");
    assert.equal(parsed?.spEntityId, SP);
    assert.equal(parsed?.defaultIdp?.certs.length, 1);
  });
});

describe("SAML: sign-in end to end through the BFF", async () => {
  const idp = new MockIdp("contoso");
  const fake = new FakeItopClient()
    .on("list_operations", { code: 0, message: "Operations: 7", operations: [] })
    .on("core/get", (params) => {
      const key = String(params["key"]);
      if (params["class"] === "User" && key.includes("email =")) {
        return key.includes("jane@x.io") ? getResponse([{ class: "UserExternal", id: 12, fields: { login: "jane@x.io", status: "enabled" } }]) : getResponse([]);
      }
      if (params["class"] === "User") {
        return getResponse([{ class: "UserExternal", id: 12, fields: { login: "jane@x.io", status: "enabled", contactid: "7", first_name: "Jane", last_name: "Doe", email: "jane@x.io", org_id: "3" } }]);
      }
      if (params["class"] === "URP_UserProfile") return getResponse([{ class: "URP_UserProfile", id: 1, fields: { profile: "Service Desk Agent" } }]);
      if (params["class"] === "Person") return getResponse([{ class: "Person", id: 7, fields: { status: "active" } }]);
      return getResponse([]);
    });
  const schema = sampleSchema();
  const base = testConfig({
    itop: { externalAuthHeader: "X-Remote-User" } as never,
    auth: { required: true, sessionIdleMs: 3_600_000, sessionMaxMs: 3_600_000, cookieSecure: true, sessionStore: { kind: "memory" }, secret: "s".repeat(40) },
  });
  const { app, services } = buildApp(
    { ...base, itop: { ...testConfig().itop, externalAuthHeader: "X-Remote-User" }, saml: config(idp) },
    { client: fake.asClient(), schema, navigation: sampleNavigation(schema), dashboards: sampleDashboards(fake.asClient(), schema), tenants: new MemoryTenantStore([]) },
  );
  after(() => app.close());

  async function start() {
    const res = await app.inject({ method: "GET", url: "/api/auth/saml/start?returnTo=/tickets", headers: { host: "desk.example" } });
    assert.equal(res.statusCode, 302);
    const setCookie = String(res.headers["set-cookie"]);
    assert.match(setCookie, /SameSite=None/);
    assert.match(setCookie, /Secure/);
    return { cookie: setCookie.split(";")[0]!, requestId: MockIdp.requestIdOf(String(res.headers.location)) };
  }

  const post = (body: string, cookie: string) =>
    app.inject({
      method: "POST",
      url: "/api/auth/saml/acs",
      headers: { host: "desk.example", cookie, "content-type": "application/x-www-form-urlencoded", origin: "https://login.contoso.test" },
      payload: body,
    });

  it("is offered on the sign-in page and serves metadata without a session", async () => {
    const options = (await app.inject({ method: "GET", url: "/api/auth/options" })).json();
    assert.deepEqual(options.saml, { label: "Sign in with Contoso" });
    const meta = await app.inject({ method: "GET", url: "/api/auth/saml/metadata", headers: { host: "desk.example" } });
    assert.equal(meta.statusCode, 200);
    assert.match(String(meta.headers["content-type"]), /samlmetadata/);
  });

  it("signs a staff member in from the IdP's cross-site POST, as themselves", async () => {
    const { cookie, requestId } = await start();
    const SAMLResponse = idp.response({ inResponseTo: requestId, acsUrl: ACS, audience: SP, email: "jane@x.io", authnContext: "http://schemas.microsoft.com/claims/multipleauthn" });
    const res = await post(new URLSearchParams({ SAMLResponse }).toString(), cookie);
    assert.equal(res.statusCode, 303);
    assert.equal(res.headers.location, "/tickets");
    const session = [res.headers["set-cookie"]].flat().map(String).find((c) => c.startsWith("intertec_sid="));
    assert.ok(session, "a session cookie is set");
    const me = await app.inject({ method: "GET", url: "/api/auth/me", headers: { cookie: session!.split(";")[0]!, host: "desk.example" } });
    assert.equal(me.json().user.login, "jane@x.io");
    // Written to the sign-in audit and chained into the audit trail.
    const trail = await services.auditTrail.list({ limit: 10, category: "sign_in" });
    assert.ok(trail.some((e) => e.actor === "jane@x.io" && e.outcome === "ok"));
  });

  it("refuses an unsigned response and lands on the sign-in page with the reason, audited", async () => {
    const { cookie, requestId } = await start();
    const SAMLResponse = idp.response({ inResponseTo: requestId, acsUrl: ACS, audience: SP, email: "jane@x.io", sign: false });
    const res = await post(new URLSearchParams({ SAMLResponse }).toString(), cookie);
    assert.equal(res.statusCode, 303);
    assert.match(String(res.headers.location), /^\/login\?sso_error=/);
    assert.ok(![res.headers["set-cookie"]].flat().map(String).some((c) => c.startsWith("intertec_sid=") && !c.includes("Max-Age=0")));
    const refusedEntries = await services.auditTrail.list({ limit: 10, category: "sign_in" });
    assert.ok(refusedEntries.some((e) => e.outcome === "refused" && String(e.detail?.["detail"]).startsWith("SAML")));
  });

  it("refuses someone without an account", async () => {
    const { cookie, requestId } = await start();
    const SAMLResponse = idp.response({ inResponseTo: requestId, acsUrl: ACS, audience: SP, email: "nobody@x.io" });
    const res = await post(new URLSearchParams({ SAMLResponse }).toString(), cookie);
    assert.match(decodeURIComponent(String(res.headers.location)), /No helpdesk account/);
  });
});
