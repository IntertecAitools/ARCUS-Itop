import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { mailIntakeConfig, passwordResetConfig } from "../src/config/env.js";
import { createMailSource, GraphSource } from "../src/modules/mail-intake/index.js";
import { GraphClient, GraphMailer, retryAfterMs } from "../src/platform/auth/graph-mail.js";
import { createMailer, SmtpMailer } from "../src/platform/auth/mailer.js";

/* ------------------------------------------------------------------------ *
 * A mocked Microsoft Graph and token endpoint, behind an injected fetch.
 * ------------------------------------------------------------------------ */

const GRAPH = "https://graph.mock/v1.0";
const TOKEN = "https://login.mock/tenant-1/oauth2/v2.0/token";
const CREDS = { tenantId: "tenant-1", clientId: "client-1", clientSecret: "s3cret-value" };

interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string;
}

type Handler = (call: Call) => Response | Promise<Response>;

function mockFetch(handler: Handler) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init?.headers as Record<string, string>) ?? {})) headers[k.toLowerCase()] = v;
    const body = init?.body === undefined ? "" : String(init.body);
    const call = { method: init?.method ?? "GET", url: String(input), headers, body };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { fn, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const tokenResponse = (n: number, expiresIn = 3600) =>
  json(200, { token_type: "Bearer", expires_in: expiresIn, access_token: `tok-${n}` });

const MIME_NEW = [
  "Message-ID: <first@example.com>",
  'From: "Ana Lopez" <Ana.Lopez@Example.com>',
  "To: support@arcus.test",
  "Subject: Printer jam",
  "Date: Mon, 30 Nov 2026 09:00:00 +0000",
  "MIME-Version: 1.0",
  "Content-Type: text/plain; charset=utf-8",
  "",
  "The printer on floor 2 is jammed.",
  "",
].join("\r\n");

const MIME_REPLY = [
  "Message-ID: <reply@example.com>",
  "From: Ben <ben@example.com>",
  "To: support@arcus.test",
  "Subject: RE: [I-000123] VPN down",
  "In-Reply-To: <ack-1@arcus.test>",
  "References: <ack-0@arcus.test> <ack-1@arcus.test>",
  "MIME-Version: 1.0",
  "Content-Type: text/html; charset=utf-8",
  "",
  "<p>Still&nbsp;down</p>",
  "",
].join("\r\n");

/** A small Graph: a token endpoint, an inbox of two unread messages, PATCH and sendMail. */
function graphMock(extra?: (call: Call) => Response | undefined) {
  let tokens = 0;
  const inbox: Record<string, { mime: string; isRead: boolean; internetMessageId: string }> = {
    "AAMk-1": { mime: MIME_NEW, isRead: false, internetMessageId: "<first@example.com>" },
    "AAMk-2": { mime: MIME_REPLY, isRead: false, internetMessageId: "<reply@example.com>" },
  };
  const mock = mockFetch((call) => {
    const special = extra?.(call);
    if (special) return special;
    if (call.url === TOKEN) {
      tokens += 1;
      return tokenResponse(tokens);
    }
    assert.match(call.headers.authorization ?? "", /^Bearer tok-\d+$/);
    const url = new URL(call.url);
    const path = decodeURIComponent(url.pathname.replace("/v1.0", ""));
    if (call.method === "GET" && path === "/users/support@arcus.test/mailFolders/inbox/messages") {
      const top = Number(url.searchParams.get("$top"));
      const value = Object.entries(inbox)
        .filter(([, m]) => !m.isRead)
        .slice(0, top)
        .map(([id, m]) => ({ id, internetMessageId: m.internetMessageId }));
      return json(200, { value });
    }
    const raw = path.match(/^\/users\/support@arcus\.test\/messages\/([^/]+)\/\$value$/);
    if (call.method === "GET" && raw) {
      return new Response(inbox[raw[1]!]!.mime, { status: 200, headers: { "content-type": "message/rfc822" } });
    }
    const one = path.match(/^\/users\/support@arcus\.test\/messages\/([^/]+)$/);
    if (call.method === "PATCH" && one) {
      inbox[one[1]!]!.isRead = (JSON.parse(call.body) as { isRead: boolean }).isRead;
      return json(200, { id: one[1] });
    }
    if (call.method === "POST" && path === "/users/support@arcus.test/sendMail") {
      return new Response(null, { status: 202 });
    }
    return json(404, { error: { code: "ErrorItemNotFound", message: `no route ${call.method} ${path}` } });
  });
  return { ...mock, inbox, tokenCount: () => tokens };
}

const noSleep = { sleeps: [] as number[] };
const sleep = async (ms: number) => {
  noSleep.sleeps.push(ms);
};

/* ------------------------------------------------------------------------ */

describe("Graph client", () => {
  it("signs in with client credentials and caches the token until shortly before expiry", async () => {
    let now = 1_000_000;
    let n = 0;
    const { fn, calls } = mockFetch((call) => {
      if (call.url === TOKEN) return tokenResponse(++n, 3600);
      return json(200, { ok: true });
    });
    const client = new GraphClient(CREDS, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: fn, now: () => now });

    assert.equal(await client.token(), "tok-1");
    const form = new URLSearchParams(calls[0]!.body);
    assert.equal(calls[0]!.method, "POST");
    assert.equal(form.get("grant_type"), "client_credentials");
    assert.equal(form.get("client_id"), "client-1");
    assert.equal(form.get("client_secret"), "s3cret-value");
    assert.equal(form.get("scope"), "https://graph.microsoft.com/.default");

    now += 50 * 60_000; // 50 minutes: still cached
    assert.equal(await client.token(), "tok-1");
    await client.json("GET", "/me");
    assert.equal(calls.filter((c) => c.url === TOKEN).length, 1);

    now += 6 * 60_000; // 56 minutes: inside the 5-minute renewal window
    assert.equal(await client.token(), "tok-2");
  });

  it("shares one sign-in between concurrent callers", async () => {
    let n = 0;
    const { fn } = mockFetch(() => tokenResponse(++n));
    const client = new GraphClient(CREDS, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: fn });
    const tokens = await Promise.all([client.token(), client.token(), client.token()]);
    assert.deepEqual(tokens, ["tok-1", "tok-1", "tok-1"]);
    assert.equal(n, 1);
  });

  it("reports a failed sign-in without the secret", async () => {
    const { fn } = mockFetch(() =>
      json(401, { error: "invalid_client", error_description: "AADSTS7000215: Invalid client secret provided.\r\nTrace ID: x" }),
    );
    const client = new GraphClient(CREDS, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: fn });
    await assert.rejects(client.token(), (err: Error) => {
      assert.match(err.message, /AADSTS7000215/);
      assert.doesNotMatch(err.message, /s3cret-value|Trace ID/);
      return true;
    });
  });

  it("retries 429 and 503 after Retry-After, then succeeds", async () => {
    noSleep.sleeps = [];
    let hits = 0;
    const { fn } = mockFetch((call) => {
      if (call.url === TOKEN) return tokenResponse(1);
      hits += 1;
      if (hits === 1) return json(429, { error: { code: "TooManyRequests" } }, { "retry-after": "2" });
      if (hits === 2) return json(503, { error: { code: "ServiceUnavailable" } });
      return json(200, { value: [] });
    });
    const client = new GraphClient(CREDS, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: fn, sleep });
    assert.deepEqual(await client.json("GET", "/users/x/messages"), { value: [] });
    assert.equal(hits, 3);
    // Retry-After: 2 s honoured; no header: exponential backoff (2nd attempt = 2 s).
    assert.deepEqual(noSleep.sleeps, [2000, 2000]);
  });

  it("caps Retry-After and gives up after the last retry", async () => {
    noSleep.sleeps = [];
    const { fn } = mockFetch((call) =>
      call.url === TOKEN ? tokenResponse(1) : json(429, { error: { code: "TooManyRequests", message: "slow down" } }, { "retry-after": "600" }),
    );
    const client = new GraphClient(CREDS, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: fn, sleep, maxRetries: 2 });
    await assert.rejects(client.json("GET", "/users/x/messages?$top=1"), /slow down/);
    assert.deepEqual(noSleep.sleeps, [30_000, 30_000]);
  });

  it("renews the token once on 401", async () => {
    let n = 0;
    let hits = 0;
    const { fn } = mockFetch((call) => {
      if (call.url === TOKEN) return tokenResponse(++n);
      hits += 1;
      return call.headers.authorization === "Bearer tok-1" ? json(401, { error: { code: "InvalidAuthenticationToken" } }) : json(200, {});
    });
    const client = new GraphClient(CREDS, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: fn });
    await client.json("GET", "/me");
    assert.equal(n, 2);
    assert.equal(hits, 2);
  });

  it("reads Retry-After as seconds or an HTTP date", () => {
    assert.equal(retryAfterMs("5", 0), 5000);
    assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 4_000), 6000);
    assert.equal(retryAfterMs("soon", 0), undefined);
    assert.equal(retryAfterMs(null, 0), undefined);
  });
});

describe("GraphSource (inbound)", () => {
  const config = { ...CREDS, mailbox: "support@arcus.test" };

  it("reads unread inbox mail as InboundMail, keeping threading headers", async () => {
    const mock = graphMock();
    const source = new GraphSource(config, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: mock.fn });
    assert.equal(source.kind, "graph");

    const mails = await source.fetch(25);
    assert.equal(mails.length, 2);

    const list = new URL(mock.calls.find((c) => c.url.includes("/mailFolders/inbox/messages"))!.url);
    assert.match(list.searchParams.get("$filter")!, /isRead eq false/);
    assert.equal(list.searchParams.get("$top"), "25");

    const [first, reply] = mails;
    assert.deepEqual(
      { id: first!.id, messageId: first!.messageId, from: first!.from, subject: first!.subject },
      {
        id: "AAMk-1",
        messageId: "<first@example.com>",
        from: { address: "ana.lopez@example.com", name: "Ana Lopez" },
        subject: "Printer jam",
      },
    );
    assert.match(first!.text, /floor 2 is jammed/);

    assert.equal(reply!.subject, "RE: [I-000123] VPN down");
    assert.equal(reply!.text.replace(/\s+/g, " ").trim(), "Still down");
    assert.equal(reply!.headers["in-reply-to"], "<ack-1@arcus.test>");
    assert.match(reply!.headers.references!, /<ack-0@arcus\.test>.*<ack-1@arcus\.test>/);
    // One sign-in for the whole run.
    assert.equal(mock.tokenCount(), 1);
  });

  it("marks a processed message read, so the next run skips it", async () => {
    const mock = graphMock();
    const source = new GraphSource(config, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: mock.fn });
    const [first] = await source.fetch(25);
    await source.markProcessed(first!);

    const patch = mock.calls.find((c) => c.method === "PATCH")!;
    assert.match(decodeURIComponent(patch.url), /\/users\/support@arcus\.test\/messages\/AAMk-1$/);
    assert.deepEqual(JSON.parse(patch.body), { isRead: true });
    assert.equal(patch.headers["content-type"], "application/json");
    assert.equal(mock.inbox["AAMk-1"]!.isRead, true);

    const again = await source.fetch(25);
    assert.deepEqual(
      again.map((m) => m.id),
      ["AAMk-2"],
    );
  });

  it("honours the batch size and rides out a 429 while listing", async () => {
    noSleep.sleeps = [];
    let throttled = false;
    const mock = graphMock((call) => {
      if (!throttled && call.url.includes("/mailFolders/inbox/messages")) {
        throttled = true;
        return json(429, { error: { code: "ApplicationThrottled" } }, { "retry-after": "1" });
      }
      return undefined;
    });
    const source = new GraphSource(config, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: mock.fn, sleep });
    const mails = await source.fetch(1);
    assert.deepEqual(
      mails.map((m) => m.id),
      ["AAMk-1"],
    );
    assert.deepEqual(noSleep.sleeps, [1000]);
  });

  for (const [where, parent] of [
    ["at the top of the mailbox", "/mailFolders"],
    ["inside the Inbox", "/mailFolders/inbox/childFolders"],
  ] as const) {
    it(`reads only the configured folder, ${where}`, async () => {
      const mock = graphMock((call) => {
        const url = new URL(call.url);
        const path = decodeURIComponent(url.pathname).replace("/v1.0/users/support@arcus.test", "");
        if (path === "/mailFolders" || path === "/mailFolders/inbox/childFolders") {
          assert.equal(url.searchParams.get("$filter"), "displayName eq 'Desk''s Test'");
          return json(200, { value: path === parent ? [{ id: "FOLDER/1=" }] : [] });
        }
        if (path === "/mailFolders/FOLDER/1=/messages") {
          return json(200, { value: [{ id: "AAMk-2", internetMessageId: "<reply@example.com>" }] });
        }
        return undefined;
      });
      const source = new GraphSource({ ...config, folder: "Desk's Test" }, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: mock.fn });
      assert.deepEqual((await source.fetch(25)).map((m) => m.id), ["AAMk-2"]);
      assert.ok(!mock.calls.some((c) => c.url.includes("/mailFolders/inbox/messages")));
    });
  }

  it("fails when the configured folder is missing, and never reads the Inbox instead", async () => {
    const mock = graphMock((call) =>
      /\/(mailFolders|childFolders)\?/.test(call.url) ? json(200, { value: [] }) : undefined,
    );
    const source = new GraphSource({ ...config, folder: "Gone" }, { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: mock.fn });
    await assert.rejects(source.fetch(25), /no folder "Gone" \(MAIL_GRAPH_FOLDER\)/);
    assert.ok(!mock.calls.some((c) => c.url.includes("/messages")));
  });

  it("is what createMailSource builds for source graph", () => {
    const source = createMailSource({
      source: "graph",
      address: "support@arcus.test",
      intervalMs: 60_000,
      unknownSenders: "create",
      acknowledge: true,
      batchSize: 25,
      graph: config,
    });
    assert.ok(source instanceof GraphSource);
  });
});

describe("GraphMailer (outbound)", () => {
  it("posts the message to sendMail as base64 MIME with our headers", async () => {
    const mock = graphMock();
    const mailer = new GraphMailer(
      { from: "Arcus Desk <support@arcus.test>", graph: { ...CREDS, sender: "support@arcus.test" } },
      { baseUrl: GRAPH, tokenUrl: TOKEN, fetch: mock.fn },
    );
    await mailer.send({
      to: "ana@example.com",
      subject: "[I-000124] Printer jam",
      text: "We have your request.",
      html: "<p>We have your request.</p>",
      headers: { "Auto-Submitted": "auto-generated", "In-Reply-To": "<first@example.com>" },
    });

    const post = mock.calls.find((c) => c.method === "POST" && c.url.startsWith(GRAPH))!;
    assert.match(decodeURIComponent(post.url), /\/users\/support@arcus\.test\/sendMail$/);
    assert.equal(post.headers["content-type"], "text/plain");
    assert.match(post.body, /^[A-Za-z0-9+/=]+$/);
    const mime = Buffer.from(post.body, "base64").toString("utf8");
    assert.match(mime, /^From: Arcus Desk <support@arcus\.test>$/m);
    assert.match(mime, /^To: ana@example\.com$/m);
    assert.match(mime, /^Subject: \[I-000124\] Printer jam$/m);
    assert.match(mime, /^Auto-Submitted: auto-generated$/m);
    assert.match(mime, /^In-Reply-To: <first@example\.com>$/m);
    assert.match(mime, /text\/plain/);
    assert.match(mime, /text\/html/);
  });

  it("is chosen by createMailer when the transport is graph", () => {
    const base = { from: "a@x.com", appBaseUrl: "https://desk.x.com", tokenTtlMs: 60_000 };
    assert.ok(createMailer({ ...base, transport: "graph", graph: { ...CREDS, sender: "a@x.com" } }) instanceof GraphMailer);
    assert.ok(
      createMailer({ ...base, smtp: { host: "smtp.x.com", port: 587, secure: false, requireTls: true } }) instanceof SmtpMailer,
    );
  });
});

/* ------------------------------------------------------------------------ */

describe("Graph mail configuration", () => {
  const KEYS = [
    "MAIL_INTAKE_SOURCE",
    "MAIL_INTAKE_ADDRESS",
    "MAIL_GRAPH_TENANT_ID",
    "MAIL_GRAPH_CLIENT_ID",
    "MAIL_GRAPH_CLIENT_SECRET",
    "MAIL_GRAPH_MAILBOX",
    "MAIL_GRAPH_FOLDER",
    "MAIL_GRAPH_SENDER",
    "MAIL_OUTBOUND",
    "MAIL_FROM",
    "APP_BASE_URL",
    "SMTP_HOST",
  ];
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  const set = (values: Record<string, string>) => {
    for (const k of KEYS) delete process.env[k];
    Object.assign(process.env, values);
  };
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  const graphEnv = {
    MAIL_GRAPH_TENANT_ID: "contoso.onmicrosoft.com",
    MAIL_GRAPH_CLIENT_ID: "11111111-2222-3333-4444-555555555555",
    MAIL_GRAPH_CLIENT_SECRET: "s3cret-value",
  };

  it("MAIL_INTAKE_SOURCE=graph reads the MAIL_GRAPH_* settings; the mailbox defaults to the address", () => {
    set({ MAIL_INTAKE_SOURCE: "graph", MAIL_INTAKE_ADDRESS: "Support@Arcus.test", ...graphEnv });
    const config = mailIntakeConfig()!;
    assert.equal(config.source, "graph");
    assert.deepEqual(config.graph, {
      tenantId: "contoso.onmicrosoft.com",
      clientId: "11111111-2222-3333-4444-555555555555",
      clientSecret: "s3cret-value",
      mailbox: "support@arcus.test",
    });
    set({ MAIL_INTAKE_SOURCE: "graph", MAIL_INTAKE_ADDRESS: "a@x.com", MAIL_GRAPH_MAILBOX: "desk@x.com", ...graphEnv });
    assert.equal(mailIntakeConfig()!.graph!.mailbox, "desk@x.com");
    set({ MAIL_INTAKE_SOURCE: "graph", MAIL_INTAKE_ADDRESS: "a@x.com", MAIL_GRAPH_FOLDER: " Servicedesk Test ", ...graphEnv });
    assert.equal(mailIntakeConfig()!.graph!.folder, "Servicedesk Test");
  });

  it("names the missing or bad setting, never the secret", () => {
    set({ MAIL_INTAKE_SOURCE: "graph", MAIL_INTAKE_ADDRESS: "a@x.com", ...graphEnv, MAIL_GRAPH_CLIENT_SECRET: "" });
    assert.throws(() => mailIntakeConfig(), /MAIL_INTAKE_SOURCE=graph needs MAIL_GRAPH_CLIENT_SECRET/);
    set({ MAIL_INTAKE_SOURCE: "graph", MAIL_INTAKE_ADDRESS: "a@x.com", ...graphEnv, MAIL_GRAPH_TENANT_ID: "bad tenant/x" });
    assert.throws(() => mailIntakeConfig(), /MAIL_GRAPH_TENANT_ID must be/);
    set({ MAIL_INTAKE_SOURCE: "graph", MAIL_INTAKE_ADDRESS: "a@x.com", ...graphEnv, MAIL_GRAPH_MAILBOX: "not-an-address" });
    assert.throws(() => mailIntakeConfig(), /MAIL_GRAPH_MAILBOX is not an email address/);
    set({ MAIL_INTAKE_SOURCE: "exchange", MAIL_INTAKE_ADDRESS: "a@x.com" });
    assert.throws(() => mailIntakeConfig(), /imap, graph, mailpit or off/);
  });

  it("MAIL_OUTBOUND=graph turns on outbound mail without SMTP, sending as the sender mailbox", () => {
    set({ MAIL_OUTBOUND: "graph", MAIL_FROM: "Desk <desk@x.com>", APP_BASE_URL: "https://desk.x.com/", ...graphEnv });
    const config = passwordResetConfig()!;
    assert.equal(config.transport, "graph");
    assert.equal(config.smtp, undefined);
    assert.equal(config.graph!.sender, "desk@x.com"); // from MAIL_FROM
    assert.equal(config.appBaseUrl, "https://desk.x.com");

    set({ MAIL_OUTBOUND: "graph", MAIL_FROM: "Desk <desk@x.com>", APP_BASE_URL: "https://d.x", MAIL_GRAPH_MAILBOX: "box@x.com", ...graphEnv });
    assert.equal(passwordResetConfig()!.graph!.sender, "box@x.com");
    set({ MAIL_OUTBOUND: "graph", MAIL_FROM: "Desk <desk@x.com>", APP_BASE_URL: "https://d.x", MAIL_GRAPH_MAILBOX: "box@x.com", MAIL_GRAPH_SENDER: "send@x.com", ...graphEnv });
    assert.equal(passwordResetConfig()!.graph!.sender, "send@x.com");
  });

  it("rejects a bad MAIL_OUTBOUND and incomplete Graph outbound settings; SMTP stays the default", () => {
    set({ MAIL_OUTBOUND: "ses" });
    assert.throws(() => passwordResetConfig(), /MAIL_OUTBOUND must be smtp or graph/);
    set({ MAIL_OUTBOUND: "graph", MAIL_FROM: "desk@x.com", ...graphEnv });
    assert.throws(() => passwordResetConfig(), /APP_BASE_URL is required when MAIL_OUTBOUND=graph/);
    set({ MAIL_OUTBOUND: "graph", MAIL_FROM: "desk@x.com", APP_BASE_URL: "https://d.x", MAIL_GRAPH_TENANT_ID: "t" });
    assert.throws(() => passwordResetConfig(), /MAIL_OUTBOUND=graph needs MAIL_GRAPH_CLIENT_ID/);
    set({});
    assert.equal(passwordResetConfig(), undefined);
    set({ SMTP_HOST: "smtp.x.com", MAIL_FROM: "desk@x.com", APP_BASE_URL: "https://d.x" });
    const smtp = passwordResetConfig()!;
    assert.equal(smtp.transport, undefined);
    assert.equal(smtp.smtp!.host, "smtp.x.com");
  });
});
