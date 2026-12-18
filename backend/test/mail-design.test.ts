import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { simpleParser } from "mailparser";

import type { ItopClient } from "../src/itop/client.js";
import { serviceAccountBound } from "../src/core/request-context.js";
import { bodyFromItop, bodyToItop } from "../src/platform/admin/notifications.service.js";
import { DesignedMailer, headlines, renderMail, type MailBrand, type TicketCard } from "../src/platform/auth/mail-design.js";
import { prepareRelayed } from "../src/platform/auth/mail-relay.js";
import { dayOf, stepOf, ticketReader } from "../src/platform/auth/mail-ticket.js";
import type { Mail } from "../src/platform/auth/mailer.js";
import { bilingualText, NOTIFICATION_TEMPLATES } from "../src/platform/baseline/content.js";

const brand: MailBrand = { name: "Intertec", platform: "Servicedesk", mark: "intertec" };
const card: TicketCard = { ref: "I-000005", title: "My <laptop> is slow", step: 1, details: [["Priority", "High"]] };
const FROM = { address: "desk@example.com", label: "Desk" };

describe("mail design", () => {
  it("takes the headline from the subject, without the reference, in both languages", () => {
    assert.deepEqual(headlines("[I-000005] We received your request | استلمنا طلبك"), { title: "We received your request", second: "استلمنا طلبك" });
    assert.deepEqual(headlines("Your approval is requested: R-000012"), { title: "Your approval is requested" });
    assert.deepEqual(headlines("Printer | floor 3"), { title: "Printer | floor 3" });
  });

  it("escapes what people wrote, makes a lone link the button and keeps links inside a sentence", () => {
    const { html, images } = renderMail({
      brand,
      subject: "[I-000005] <b>Hi</b>",
      html: '<p>See <a href="https://x.test/a">this</a>.</p><p><a href="https://x.test/b">Open the ticket</a></p><blockquote>News</blockquote>',
      ticket: card,
      repliesFiled: true,
    });
    assert.match(html, /&lt;b&gt;Hi&lt;\/b&gt;/);
    assert.match(html, /My &lt;laptop&gt; is slow/);
    assert.equal(html.match(/class="b"/g)?.length, 1);
    assert.match(html, /href="https:\/\/x\.test\/b"[^>]*>Open the ticket/);
    assert.match(html, /Keep \[I-000005\] in the subject/);
    assert.deepEqual(images, ["intertec", "done", "now", "next"]);
  });

  it("keeps a button's label white whatever its link holds", () => {
    const { html } = renderMail({ brand, subject: "Hi", html: '<p><a href="https://x.test/$this->id$">Open it</a></p>' });
    assert.equal(html.match(/<a /g)?.length, 1);
    assert.match(html, /<a href="[^"]*" style="[^"]*color:#ffffff[^"]*">Open it<\/a>/);
  });

  it("shows no progress line for an email that is not about a ticket", () => {
    const { html, images } = renderMail({ brand, subject: "Reset your password", html: "<p>Hello,</p>" });
    assert.doesNotMatch(html, /In progress/);
    assert.deepEqual(images, ["intertec"]);
  });

  it("keeps both languages of every ready-made notification, Arabic right to left with its own button", () => {
    for (const t of NOTIFICATION_TEMPLATES) {
      const { subject, body } = bilingualText(t);
      const { html } = renderMail({ brand, subject, html: bodyToItop(body, "Incident", "https://desk.test") });
      assert.match(html, /dir="rtl" align="right"/, t.key);
      assert.match(html, /عرض التذكرة/, t.key);
      assert.match(html, /View the ticket/, t.key);
      assert.ok(html.includes(t.subject.ar), t.key);
      assert.doesNotMatch(html, /———/, t.key);
    }
  });

  it("drops the engine's wrapper, which would straddle the two languages", () => {
    const { html } = renderMail({ brand, subject: "Hi | مرحبا", html: '<div class="email-is-html-content"><p>Hello</p><p>———</p><p dir="rtl">مرحبا</p></div>' });
    assert.doesNotMatch(html, /email-is-html-content/);
  });

  it("puts the latest update in a box, and the Notifications screen still reads it back", () => {
    const text = "Hello {{caller}},\n\n{{latest_update}}\n\n{{link}}";
    const stored = bodyToItop(text, "Incident", "https://desk.test");
    assert.match(stored, /<blockquote>\$this->head_html\(public_log\)\$<\/blockquote>/);
    assert.equal(bodyFromItop(stored), text);
  });
});

describe("DesignedMailer", () => {
  const harness = (ticket?: (s: string) => Promise<TicketCard | undefined>, ticketTimeoutMs?: number) => {
    const sent: Mail[] = [];
    const mailer = new DesignedMailer(
      { send: async (m) => void sent.push(m) },
      { brand, ...(ticket ? { ticket } : {}), ...(ticketTimeoutMs ? { ticketTimeoutMs } : {}) },
    );
    return { mailer, sent };
  };
  const plain: Mail = { to: "a@x.test", subject: "[I-000005] Hi", text: "Hello", html: "<p>Hello</p>" };

  it("adds the ticket, the pictures and keeps the email's own files", async () => {
    const h = harness(async () => card);
    await h.mailer.send({ ...plain, design: { title: "We got it" }, attachments: [{ filename: "r.csv", content: "a", contentType: "text/csv" }] });
    const mail = h.sent[0]!;
    assert.match(mail.html, /We got it/);
    assert.match(mail.html, /Assigned/);
    assert.equal(mail.text, "Hello");
    assert.equal("design" in mail, false);
    assert.deepEqual(mail.attachments?.map((a) => a.filename), ["r.csv", "intertec.png", "done.png", "now.png", "next.png"]);
  });

  it("still sends when the ticket cannot be read or takes too long", async () => {
    const failing = harness(async () => Promise.reject(new Error("engine down")));
    await failing.mailer.send(plain);
    assert.match(failing.sent[0]!.html, /Hello/);
    const slow = harness(() => new Promise(() => {}), 20);
    await slow.mailer.send(plain);
    assert.match(slow.sent[0]!.html, /Hello/);
  });

  const raw = (type: string, body: string) =>
    Buffer.from(
      `From: engine@x.test\r\nTo: ana@x.test\r\nSubject: =?UTF-8?B?${Buffer.from("[I-000005] Assigned | تم").toString("base64")}?=\r\n` +
        `Message-ID: <m1@engine>\r\nReferences: <t5@engine>\r\nMIME-Version: 1.0\r\nContent-Type: ${type}\r\n\r\n${body}`,
    );

  it("gives the engine's email our design and keeps its headers, recipients and files", async () => {
    const body =
      '--b\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hello Zoë</p><p><a href="https://d.test/records/Incident/5">Open it in the helpdesk</a></p>\r\n' +
      "--b\r\nContent-Type: application/pdf; name=a.pdf\r\nContent-Disposition: attachment; filename=a.pdf\r\nContent-Transfer-Encoding: base64\r\n\r\nUERG\r\n--b--\r\n";
    const { mime } = prepareRelayed(raw("multipart/mixed; boundary=b", body), { from: FROM, recipients: ["ana@x.test", "hidden@x.test"] });
    const h = harness(async () => card);
    await h.mailer.send({ to: "ana@x.test", subject: "s", text: "", html: "", relayed: { mime: mime.toString("base64"), from: FROM.address, recipients: ["ana@x.test"] } });
    const out = await simpleParser(Buffer.from(h.sent[0]!.relayed!.mime, "base64"), { skipImageLinks: true });
    assert.equal(out.messageId, "<m1@engine>");
    assert.equal(out.references, "<t5@engine>");
    assert.equal(out.subject, "[I-000005] Assigned | تم");
    assert.equal(out.from?.value[0]?.address, FROM.address);
    assert.match(JSON.stringify(out.bcc), /hidden@x\.test/);
    assert.match(String(out.html), /Hello Zoë/);
    assert.match(String(out.html), /View the ticket/);
    assert.match(String(out.text), /https:\/\/d\.test\/records\/Incident\/5/);
    assert.equal(out.attachments.find((a) => a.filename === "a.pdf")?.content.toString(), "PDF");
    assert.equal(out.attachments.filter((a) => a.related).length, 4);
  });

  it("leaves an invitation exactly as it is", async () => {
    const { mime } = prepareRelayed(
      raw("multipart/mixed; boundary=b", "--b\r\nContent-Type: text/html\r\n\r\n<p>CAB</p>\r\n--b\r\nContent-Type: text/calendar\r\n\r\nBEGIN:VCALENDAR\r\n--b--\r\n"),
      { from: FROM, recipients: ["ana@x.test"] },
    );
    const h = harness();
    const relayed = { mime: mime.toString("base64"), from: FROM.address, recipients: ["ana@x.test"] };
    await h.mailer.send({ to: "ana@x.test", subject: "s", text: "", html: "", relayed });
    assert.equal(h.sent[0]!.relayed!.mime, relayed.mime);
  });
});

describe("the ticket an email is about", () => {
  it("places each status on the line", () => {
    assert.deepEqual(["new", "dispatched", "waiting_for_approval", "assigned", "escalated_ttr", "pending", "resolved", "closed"].map((s) => stepOf(s, false)), [0, 0, 0, 1, 1, 2, 3, 3]);
    assert.equal(stepOf("assigned", true), 2);
    assert.equal(stepOf("rejected", true), undefined);
  });

  it("is read with the service account, from the reference in the subject", async () => {
    const asked: Array<Record<string, unknown>> = [];
    const client = {
      call: async (_verb: string, p: Record<string, unknown>) => {
        assert.equal(serviceAccountBound(), true);
        asked.push(p);
        return { code: 0, message: "", objects: { "UserRequest::7": { code: 0, message: "", class: "UserRequest", key: "7", fields: { ref: "R-000007", title: "New laptop", status: "assigned", priority: "2", start_date: "2026-12-16 09:00:00", agent_id_friendlyname: " Sara ", public_log: { entries: [] } } } } };
      },
    } as unknown as ItopClient;
    const read = ticketReader(client);
    assert.equal(await read("Your weekly report"), undefined);
    assert.deepEqual(await read("[R-000007] Assigned to you"), {
      ref: "R-000007", title: "New laptop", step: 1,
      details: [["Priority", "High"], ["Received", "16 Dec 2026"], ["Assigned to", "Sara"]],
    });
    assert.match(String(asked[0]?.["key"]), /UserRequest WHERE ref = 'R-000007'/);
    assert.equal(dayOf("rubbish"), "");
  });
});
