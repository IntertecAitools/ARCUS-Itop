import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createTransport } from "nodemailer";

import { mailRelayConfig, type PasswordResetConfig } from "../src/config/env.js";
import { GraphClient, GraphMailer } from "../src/platform/auth/graph-mail.js";
import { MemoryOutboxStore, OutboxMailer } from "../src/platform/auth/mail-outbox.js";
import { MailRelay, prepareRelayed } from "../src/platform/auth/mail-relay.js";
import type { Mail } from "../src/platform/auth/mailer.js";

const FROM = { address: "support@arcus.test", label: "Arcus Servicedesk" };
const PASSWORD = "a-long-relay-password";
const relays: MailRelay[] = [];
afterEach(async () => {
  await Promise.all(relays.splice(0).map((r) => r.stop()));
});

async function relay(accept: (mail: Mail) => Promise<void>, maxBytes = 100_000) {
  const r = new MailRelay({ host: "127.0.0.1", port: 0, user: "engine", password: PASSWORD, from: FROM, maxBytes }, accept);
  relays.push(r);
  await r.start();
  /** The engine's side: SMTP, no TLS, with sign-in, as iTop's mailer does. */
  const engine = (pass: string | null = PASSWORD) =>
    createTransport({ host: "127.0.0.1", port: r.port, secure: false, ignoreTLS: true, ...(pass === null ? {} : { auth: { user: "engine", pass } }) });
  return { r, engine };
}

const NOTICE = {
  from: '"Old sender" <old@elsewhere.test>',
  to: "ana@example.com",
  cc: "ben@example.com",
  bcc: "hidden@example.com",
  subject: "[R-000042] تحديث جديد",
  html: "<p>Hello Ana</p>",
  messageId: "<iTop_UserRequest_42_1700000000.123456@env.openitop.org>",
};

const mimeOf = (mail: Mail) => Buffer.from(mail.relayed!.mime, "base64").toString("utf8");

describe("prepareRelayed", () => {
  const raw = (head: string, body = "Hi\r\n") => Buffer.from(`${head}\r\n\r\n${body}`, "utf8");

  it("replaces the sender, folded or not, and keeps the body byte for byte", () => {
    const body = "Grüße\r\n\r\nFrom: not a header\r\n";
    const out = prepareRelayed(raw("From: A\r\n <a@x.test>\r\nSender: a@x.test\r\nReturn-Path: <a@x.test>\r\nTo: b@x.test\r\nSubject: Hi", body), {
      from: FROM,
      recipients: ["b@x.test"],
    });
    const text = out.mime.toString("utf8");
    const [head] = text.split("\r\n\r\n");
    assert.match(head!, /^From: "Arcus Servicedesk" <support@arcus\.test>\r\n/);
    assert.doesNotMatch(head!, /a@x\.test|Sender:|Return-Path:/);
    assert.ok(text.endsWith(`\r\n\r\n${body}`));
  });

  it("names hidden recipients in Bcc, and only them", () => {
    const out = prepareRelayed(raw("To: Ana <Ana@x.test>,\r\n ben@x.test\r\nCc: c@x.test"), {
      from: FROM,
      recipients: ["ana@x.test", "ben@x.test", "c@x.test", "d@x.test"],
    });
    assert.match(out.mime.toString(), /\r\nBcc: d@x\.test\r\n/);
    const none = prepareRelayed(raw("To: ana@x.test"), { from: FROM, recipients: ["ana@x.test"] });
    assert.doesNotMatch(none.mime.toString(), /Bcc:/);
  });

  it("marks the email automatic, once, and encodes a label that is not ASCII", () => {
    const out = prepareRelayed(raw("To: a@x.test\r\nAuto-Submitted: auto-replied"), {
      from: { address: "s@x.test", label: "مكتب" },
      recipients: ["a@x.test"],
    }).mime.toString();
    assert.equal(out.match(/Auto-Submitted:/g)?.length, 1);
    assert.match(out, /X-Auto-Response-Suppress: All/);
    assert.match(out, /^From: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <s@x\.test>/);
  });
});

describe("MailRelay", () => {
  it("takes the engine's email and passes it on with every recipient", async () => {
    const taken: Mail[] = [];
    const { engine } = await relay(async (m) => void taken.push(m));
    await engine().sendMail(NOTICE);
    assert.equal(taken.length, 1);
    assert.deepEqual(taken[0]!.relayed!.recipients, ["ana@example.com", "ben@example.com", "hidden@example.com"]);
    const mime = mimeOf(taken[0]!);
    assert.match(mime, /From: "Arcus Servicedesk" <support@arcus\.test>/);
    assert.match(mime, /Message-ID: <iTop_UserRequest_42_/);
    assert.doesNotMatch(mime, /old@elsewhere/);
  });

  it("refuses a wrong password and an email without sign-in", async () => {
    const taken: Mail[] = [];
    const { engine } = await relay(async (m) => void taken.push(m));
    await assert.rejects(engine("wrong").sendMail(NOTICE), /535/);
    await assert.rejects(engine(null).sendMail(NOTICE), /530|authentication/i);
    assert.equal(taken.length, 0);
  });

  it("refuses a message over the limit", async () => {
    const taken: Mail[] = [];
    const { engine } = await relay(async (m) => void taken.push(m), 2_000);
    await assert.rejects(engine().sendMail({ ...NOTICE, html: "x".repeat(5_000) }), /552|large|size/i);
    assert.equal(taken.length, 0);
  });

  it("answers 'try again' when the email cannot be queued, so the engine keeps it", async () => {
    const { engine } = await relay(async () => Promise.reject(new Error("database is down")));
    await assert.rejects(engine().sendMail(NOTICE), /451/);
  });
});

describe("the engine's email, through the outbox to Microsoft Graph", () => {
  it("is posted as the mailbox, retried after a failure, and never sent twice", async () => {
    const posts: string[] = [];
    let refuse = 1;
    const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/oauth2/")) return Response.json({ access_token: "t", expires_in: 3600, token_type: "Bearer" });
      assert.match(decodeURIComponent(url), /\/users\/support@arcus\.test\/sendMail$/);
      if (refuse-- > 0) return Response.json({ error: { code: "ErrorAccessDenied", message: "no" } }, { status: 403 });
      posts.push(Buffer.from(String(init?.body), "base64").toString("utf8"));
      return new Response(null, { status: 202 });
    }) as typeof fetch;
    const creds = { tenantId: "t1", clientId: "c1", clientSecret: "s1" };
    const graph = new GraphMailer(
      { from: "Arcus <support@arcus.test>", graph: { ...creds, sender: "support@arcus.test" } },
      new GraphClient(creds, { fetch: fetchFn } as never),
    );
    let now = 1_000_000;
    const outbox = new OutboxMailer(graph, new MemoryOutboxStore(), undefined, { now: () => now });
    const { engine } = await relay((m) => outbox.queue(m));
    await engine().sendMail(NOTICE);
    await outbox.drain();
    assert.equal((await outbox.stats()).pending, 1, "refused once: still queued");

    // The engine did not get the answer and sends the same message again.
    await engine().sendMail(NOTICE);
    now += 2 * 60_000;
    await outbox.drain();
    assert.equal(posts.length, 1);
    assert.match(posts[0]!, /Bcc: hidden@example\.com/);
    assert.equal((await outbox.stats()).pending, 0);
  });
});

describe("mailRelayConfig", () => {
  const graph = { transport: "graph", from: "Desk <support@arcus.test>" } as PasswordResetConfig;
  const keep = process.env["MAIL_RELAY_PASSWORD"];
  afterEach(() => {
    if (keep === undefined) delete process.env["MAIL_RELAY_PASSWORD"];
    else process.env["MAIL_RELAY_PASSWORD"] = keep;
  });

  it("is off without a password, and refuses a short one or no outbound mail", () => {
    delete process.env["MAIL_RELAY_PASSWORD"];
    assert.equal(mailRelayConfig(graph, "127.0.0.1"), undefined);
    process.env["MAIL_RELAY_PASSWORD"] = "short";
    assert.throws(() => mailRelayConfig(graph, "127.0.0.1"), /at least 16/);
    process.env["MAIL_RELAY_PASSWORD"] = PASSWORD;
    assert.throws(() => mailRelayConfig(undefined, "127.0.0.1"), /outbound mail/);
    const on = mailRelayConfig(graph, "0.0.0.0")!;
    assert.deepEqual(on.from, { address: "support@arcus.test", label: "Desk" });
    assert.equal(on.port, 2525);
  });
});
