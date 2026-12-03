// Synthetic checks against the live site, through CloudFront like a user
// (readiness OPS-02). Pure: fetch is passed in, so the tests need no network.
//
//   Page          GET /            answers 200 with an HTML page
//   SignIn        POST /api/auth/login as the monitoring portal account, then
//                 GET /api/portal/requests with its session, then sign out
//   CreateTicket  (optional) creates a ticket as that account and withdraws it
//
// Each returns { check, ok, ms, detail }; detail never holds the password.

const TIMEOUT_MS = 20_000;

async function timed(check, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    return { check, ok: true, ms: Date.now() - started, detail };
  } catch (error) {
    return { check, ok: false, ms: Date.now() - started, detail: String(error?.message ?? error) };
  }
}

function call(fetchImpl, url, init = {}) {
  return fetchImpl(url, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), ...init });
}

async function expectStatus(response, expected, what) {
  if (response.status !== expected) {
    const body = await response.text().catch(() => "");
    throw new Error(`${what}: HTTP ${response.status} (expected ${expected}) ${body.slice(0, 200)}`);
  }
}

/** The name=value part of every Set-Cookie, joined for a Cookie header. */
export function sessionCookies(response) {
  const all = typeof response.headers.getSetCookie === "function"
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  return all.map((c) => c.split(";")[0].trim()).filter(Boolean).join("; ");
}

export function checkPage(fetchImpl, baseUrl) {
  return timed("Page", async () => {
    const response = await call(fetchImpl, `${baseUrl}/`);
    await expectStatus(response, 200, "GET /");
    const html = await response.text();
    if (!/<html/i.test(html)) throw new Error("GET /: the answer is not an HTML page");
    return "home page served";
  });
}

async function signIn(fetchImpl, baseUrl, credentials) {
  const response = await call(fetchImpl, `${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ login: credentials.login, password: credentials.password }),
  });
  await expectStatus(response, 200, "sign-in");
  const body = await response.json().catch(() => ({}));
  if (body?.mfa) throw new Error("sign-in asks for MFA: the monitoring account must be a portal (end-user) account");
  const cookie = sessionCookies(response);
  if (!cookie) throw new Error("sign-in: no session cookie in the answer");
  return cookie;
}

async function signOut(fetchImpl, baseUrl, cookie) {
  await call(fetchImpl, `${baseUrl}/api/auth/logout`, { method: "POST", headers: { cookie } }).catch(() => {});
}

export function checkSignIn(fetchImpl, baseUrl, credentials) {
  return timed("SignIn", async () => {
    const cookie = await signIn(fetchImpl, baseUrl, credentials);
    try {
      const list = await call(fetchImpl, `${baseUrl}/api/portal/requests?limit=1`, { headers: { cookie } });
      await expectStatus(list, 200, "ticket list");
      await list.json();
    } finally {
      await signOut(fetchImpl, baseUrl, cookie);
    }
    return "signed in and listed tickets";
  });
}

export function checkCreateTicket(fetchImpl, baseUrl, credentials, now = new Date()) {
  return timed("CreateTicket", async () => {
    const cookie = await signIn(fetchImpl, baseUrl, credentials);
    try {
      const created = await call(fetchImpl, `${baseUrl}/api/portal/requests`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({
          title: `[Synthetic check] ${now.toISOString()}`,
          description: "Automatic monitoring check. It is withdrawn straight away; no action needed.",
        }),
      });
      await expectStatus(created, 201, "create ticket");
      const ticket = await created.json();
      const id = ticket?.id;
      if (!id) throw new Error("create ticket: no id in the answer");
      const cancelled = await call(fetchImpl, `${baseUrl}/api/portal/requests/${id}/cancel`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ reason: "Synthetic monitoring check" }),
      });
      await expectStatus(cancelled, 200, `withdraw ticket ${id}`);
      return `created and withdrew ticket ${ticket.ref ?? id}`;
    } finally {
      await signOut(fetchImpl, baseUrl, cookie);
    }
  });
}

/** CloudWatch datapoints: CheckSuccess 1/0 per check. */
export function metricData(results, server, at = new Date()) {
  return results.map((r) => ({
    MetricName: "CheckSuccess",
    Dimensions: [{ Name: "Server", Value: server }, { Name: "Check", Value: r.check }],
    Timestamp: at,
    Value: r.ok ? 1 : 0,
    Unit: "Count",
  }));
}
