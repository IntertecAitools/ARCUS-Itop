import assert from "node:assert/strict";
import { test } from "node:test";

import { checkCreateTicket, checkPage, checkSignIn, metricData, sessionCookies } from "./checks.mjs";

const BASE = "https://example.cloudfront.net";
const CREDS = { login: "synthetic-monitor", password: "s3cret-value" };

function reply(status, body, headers = {}) {
  const h = new Headers(headers);
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: h });
}

/** A fake site: routes "METHOD /path" to a reply; records every call. */
function fakeSite(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const key = `${init.method ?? "GET"} ${new URL(url).pathname}`;
    calls.push({ key, init });
    const route = routes[key];
    if (!route) return reply(404, "not found");
    return typeof route === "function" ? route(init) : route();
  };
  return { fetchImpl, calls };
}

const loginOk = () => reply(200, { user: { login: "synthetic-monitor" } }, { "set-cookie": "arcus_session=abc123; Path=/; HttpOnly; Secure" });

test("Page: 200 with HTML passes", async () => {
  const { fetchImpl } = fakeSite({ "GET /": () => reply(200, "<!doctype html><html><body>app</body></html>") });
  const r = await checkPage(fetchImpl, BASE);
  assert.equal(r.ok, true);
  assert.equal(r.check, "Page");
});

test("Page: 502 from CloudFront fails with the status", async () => {
  const { fetchImpl } = fakeSite({ "GET /": () => reply(502, "Bad gateway") });
  const r = await checkPage(fetchImpl, BASE);
  assert.equal(r.ok, false);
  assert.match(r.detail, /HTTP 502/);
});

test("Page: a 200 that is not HTML fails", async () => {
  const { fetchImpl } = fakeSite({ "GET /": () => reply(200, "{}") });
  assert.equal((await checkPage(fetchImpl, BASE)).ok, false);
});

test("Page: a network error fails instead of throwing", async () => {
  const r = await checkPage(async () => { throw new Error("getaddrinfo ENOTFOUND"); }, BASE);
  assert.equal(r.ok, false);
  assert.match(r.detail, /ENOTFOUND/);
});

test("SignIn: signs in, lists with the session cookie, signs out", async () => {
  const { fetchImpl, calls } = fakeSite({
    "POST /api/auth/login": loginOk,
    "GET /api/portal/requests": (init) => init.headers.cookie === "arcus_session=abc123" ? reply(200, { items: [] }) : reply(401, {}),
    "POST /api/auth/logout": () => reply(200, {}),
  });
  const r = await checkSignIn(fetchImpl, BASE, CREDS);
  assert.equal(r.ok, true, r.detail);
  assert.deepEqual(calls.map((c) => c.key), ["POST /api/auth/login", "GET /api/portal/requests", "POST /api/auth/logout"]);
});

test("SignIn: wrong password fails, and the password is not in the detail", async () => {
  const { fetchImpl } = fakeSite({ "POST /api/auth/login": () => reply(401, { error: "Wrong login or password" }) });
  const r = await checkSignIn(fetchImpl, BASE, CREDS);
  assert.equal(r.ok, false);
  assert.match(r.detail, /HTTP 401/);
  assert.doesNotMatch(r.detail, /s3cret-value/);
});

test("SignIn: an account that needs MFA is reported as such", async () => {
  const { fetchImpl } = fakeSite({ "POST /api/auth/login": () => reply(200, { mfa: { step: "verify" } }) });
  const r = await checkSignIn(fetchImpl, BASE, CREDS);
  assert.equal(r.ok, false);
  assert.match(r.detail, /MFA/);
});

test("SignIn: the list failing still signs out", async () => {
  const { fetchImpl, calls } = fakeSite({
    "POST /api/auth/login": loginOk,
    "GET /api/portal/requests": () => reply(503, { error: "iTop unreachable" }),
    "POST /api/auth/logout": () => reply(200, {}),
  });
  const r = await checkSignIn(fetchImpl, BASE, CREDS);
  assert.equal(r.ok, false);
  assert.ok(calls.some((c) => c.key === "POST /api/auth/logout"));
});

test("CreateTicket: creates, withdraws, signs out", async () => {
  const { fetchImpl, calls } = fakeSite({
    "POST /api/auth/login": loginOk,
    "POST /api/portal/requests": (init) => {
      assert.match(JSON.parse(init.body).title, /^\[Synthetic check\]/);
      return reply(201, { id: 42, ref: "R-000042" });
    },
    "POST /api/portal/requests/42/cancel": () => reply(200, { id: 42 }),
    "POST /api/auth/logout": () => reply(200, {}),
  });
  const r = await checkCreateTicket(fetchImpl, BASE, CREDS);
  assert.equal(r.ok, true, r.detail);
  assert.match(r.detail, /R-000042/);
  assert.equal(calls.at(-1).key, "POST /api/auth/logout");
});

test("CreateTicket: a failed withdraw fails the check", async () => {
  const { fetchImpl } = fakeSite({
    "POST /api/auth/login": loginOk,
    "POST /api/portal/requests": () => reply(201, { id: 7 }),
    "POST /api/portal/requests/7/cancel": () => reply(400, { error: "can no longer be cancelled" }),
    "POST /api/auth/logout": () => reply(200, {}),
  });
  const r = await checkCreateTicket(fetchImpl, BASE, CREDS);
  assert.equal(r.ok, false);
  assert.match(r.detail, /withdraw ticket 7/);
});

test("sessionCookies keeps only name=value pairs", () => {
  const headers = new Headers();
  headers.append("set-cookie", "a=1; Path=/; HttpOnly");
  headers.append("set-cookie", "b=2; Secure");
  assert.equal(sessionCookies({ headers }), "a=1; b=2");
});

test("metricData: 1 for ok, 0 for failed, per check", () => {
  const at = new Date("2026-12-03T10:00:00Z");
  const data = metricData([{ check: "Page", ok: true }, { check: "SignIn", ok: false }], "arcus-servicedesk", at);
  assert.deepEqual(data.map((d) => [d.Dimensions[1].Value, d.Value]), [["Page", 1], ["SignIn", 0]]);
  assert.equal(data[0].Dimensions[0].Value, "arcus-servicedesk");
});
