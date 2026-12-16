import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { MailIntakeConfig } from "../src/config/env.js";
import { serviceAccountBound } from "../src/core/request-context.js";
import type { IncidentsService } from "../src/modules/incidents/index.js";
import { MailIntakeService, type InboundMail, type MailSource } from "../src/modules/mail-intake/index.js";
import {
  cleanSubject,
  findTicketRef,
  htmlToText,
  isAutomatic,
  stripQuotedReply,
  textToHtml,
} from "../src/modules/mail-intake/parse.js";
import { fromMime } from "../src/modules/mail-intake/sources.js";
import type { Mail, Mailer } from "../src/platform/auth/mailer.js";
import { MemoryOutboxStore, OutboxMailer } from "../src/platform/auth/mail-outbox.js";
import {
  MemoryProcessedMailStore,
  type ProcessedMailStore,
} from "../src/modules/mail-intake/processed-mail.store.js";
import type { ObjectsService } from "../src/platform/objects/objects.service.js";
import type { DefaultOrganization } from "../src/shared/default-organization.js";

describe("mail-intake parsing", () => {
  it("finds the incident ref in our bracketed form first, then a bare one", () => {
    assert.equal(findTicketRef("RE: [I-000123] Printer jam")?.ref, "I-000123");
    assert.equal(findTicketRef("Re: still broken (i-000042)")?.ref, "I-000042");
    assert.equal(findTicketRef("[ I-0042 ] short")?.ref, "I-0042");
    assert.deepEqual(findTicketRef("RE: [R-000077] New laptop"), { ref: "R-000077", className: "UserRequest" });
    assert.equal(findTicketRef("Invoice I-42 attached"), undefined);
    assert.equal(findTicketRef("New laptop please"), undefined);
  });

  it("cleans a subject into a title", () => {
    assert.equal(cleanSubject("RE: Fwd: AW: [I-000123] Printer jam"), "Printer jam");
    assert.equal(cleanSubject("Re[2]:  VPN\r\n down"), "VPN down");
    assert.equal(cleanSubject("   "), "(no subject)");
    assert.equal(cleanSubject("x".repeat(400)).length, 255);
  });

  it("keeps what the person wrote and drops the quoted thread", () => {
    assert.equal(
      stripQuotedReply("Still down.\n\nOn Mon, 26 Oct 2026 at 09:00, Desk <desk@x.com> wrote:\n> old"),
      "Still down.",
    );
    assert.equal(
      stripQuotedReply("Works now, thanks\r\n\r\nFrom: Service Desk\r\nSent: Monday\r\nSubject: x\r\nold"),
      "Works now, thanks",
    );
    assert.equal(stripQuotedReply("Hi\n-----Original Message-----\nold"), "Hi");
    assert.equal(stripQuotedReply("> only\n> quoting"), "> only\n> quoting");
  });

  it("recognises machine mail that must never become a ticket", () => {
    assert.equal(isAutomatic("a@x.com", { "auto-submitted": "auto-replied" }), true);
    assert.equal(isAutomatic("a@x.com", { "auto-submitted": "no" }), false);
    assert.equal(isAutomatic("a@x.com", { precedence: "bulk" }), true);
    assert.equal(isAutomatic("a@x.com", { "x-auto-response-suppress": "All" }), true);
    assert.equal(isAutomatic("a@x.com", { "list-id": "<it.x.com>" }), true);
    assert.equal(isAutomatic("MAILER-DAEMON@x.com", {}), true);
    assert.equal(isAutomatic("ana@x.com", {}), false);
  });

  it("turns HTML into text and text into safe HTML", () => {
    assert.equal(htmlToText("<style>p{}</style><p>Hi&nbsp;there</p><p>a &lt;b&gt;</p>"), "Hi there\na <b>");
    assert.equal(textToHtml("a <script>\nb\n\nc"), "<p>a &lt;script&gt;<br>b</p><p>c</p>");
  });
});

/* ------------------------------------------------------------------------ */

const CONFIG: MailIntakeConfig = {
  source: "mailpit",
  address: "support@arcus.test",
  intervalMs: 60_000,
  unknownSenders: "create",
  acknowledge: true,
  batchSize: 25,
  mailpit: { url: "http://mailpit.test" },
};

let next = 0;
function mail(overrides: Partial<InboundMail> = {}): InboundMail {
  next += 1;
  return {
    id: `m${next}`,
    messageId: `<m${next}@x.com>`,
    from: { address: "ana@example.com", name: "Ana" },
    subject: "Printer jam",
    text: "The printer on floor 2 is jammed.",
    headers: {},
    ...overrides,
  };
}

function harness(options: {
  config?: Partial<MailIntakeConfig>;
  incidents?: Array<{ id: number; ref: string; status: string }>;
  requests?: Array<{ id: number; ref: string; status: string }>;
  people?: Array<{ id: number; email: string; org_id: string }>;
  failCreate?: number;
  /** The engine writes the incident, then the call fails anyway (a timeout). */
  createThenFail?: number;
  store?: ProcessedMailStore;
  mailer?: Mailer;
  /** Claim lease; 0 lets a "restarted" process retake a crashed run's claim at once. */
  leaseMs?: number;
} = {}) {
  const incidents = options.incidents ?? [];
  const people = options.people ?? [{ id: 50, email: "ana@example.com", org_id: "3" }];
  const created: Array<Record<string, unknown>> = [];
  const logged: Array<{ id: string; message: string }> = [];
  const sent: Mail[] = [];
  const requested: Array<Record<string, unknown>> = [];
  const updated: Array<Record<string, unknown>> = [];
  const stimuli: string[] = [];
  const attached: Array<{ to: string; filename: string; size: number; contactId: number }> = [];
  const processed: string[] = [];
  let failures = options.failCreate ?? 0;
  let lateFailures = options.createThenFail ?? 0;
  const store = options.store ?? new MemoryProcessedMailStore();

  const objects = {
    list: async (className: string, query: { oql: string }) => {
      const value = /'([^']*)'/.exec(query.oql)?.[1] ?? "";
      const filed = /origin = 'mail' AND title = '([^']*)'/.exec(query.oql);
      const items = filed
        ? created
            .map((c, i) => ({ id: 101 + i, fields: { ref: `I-0001${String(i + 1).padStart(2, "0")}` }, title: c["title"] }))
            .filter((c) => c.title === filed[1])
        : className === "Incident" || className === "UserRequest"
          ? (className === "Incident" ? incidents : (options.requests ?? [])).filter((i) => i.ref === value).map((i) => ({ id: i.id, fields: { ref: i.ref, status: i.status } }))
          : people.filter((p) => p.email === value).map((p) => ({ id: p.id, fields: { org_id: p.org_id } }));
      return { items, total: items.length };
    },
    create: async (className: string, fields: Record<string, unknown>) => {
      requested.push({ className, ...fields });
      return { object: { id: 900, fields: { ref: "R-000900" } } };
    },
    update: async (className: string, id: number, fields: Record<string, unknown>) => {
      updated.push({ className, id, ...fields });
    },
    applyStimulus: async (className: string, id: number, stimulus: string) => {
      stimuli.push(`${className}:${id}:${stimulus}`);
    },
  } as unknown as ObjectsService;

  const incidentsService = {
    create: async (input: Record<string, unknown>) => {
      if (failures > 0) {
        failures -= 1;
        throw new Error("iTop is down");
      }
      created.push(input);
      if (lateFailures > 0) {
        lateFailures -= 1;
        throw new Error("socket hang up");
      }
      return { id: String(100 + created.length), ref: `I-0001${String(created.length).padStart(2, "0")}` };
    },
    addLogEntry: async (id: string, message: string) => {
      logged.push({ id, message });
    },
  } as unknown as IncidentsService;

  const inbox: InboundMail[] = [];
  const source: MailSource = {
    kind: "fake",
    fetch: async () => inbox.filter((m) => !processed.includes(m.id)),
    markProcessed: async (m) => void processed.push(m.id),
  };
  const mailer: Mailer = options.mailer ?? { send: async (m) => void sent.push(m) };
  const defaultOrg = { resolve: async () => "1" } as unknown as DefaultOrganization;

  /** A BFF process: a fresh service, the same database, mailbox and engine. */
  const start = () => {
    const service = new MailIntakeService(
      { ...CONFIG, ...options.config },
      source,
      objects,
      incidentsService,
      defaultOrg,
      mailer,
      "Arcus Servicedesk <desk@arcus.test>",
    );
    service.useStore(store, options.leaseMs ?? 0);
    service.useFiles({
      screen: async (f) => {
        if (f.filename.endsWith(".exe")) throw new Error("Files of this type (.exe) cannot be attached.");
      },
      attach: async (className, id, f, from) =>
        void attached.push({ to: `${className}:${id}`, filename: f.filename, size: f.content.length, contactId: from.contactId }),
      existing: async (className, id) => attached.filter((a) => a.to === `${className}:${id}`),
    });
    return service;
  };
  const svc = start();
  return { svc, inbox, created, requested, updated, stimuli, attached, logged, sent, processed, restart: start, store };
}

describe("MailIntakeService", () => {
  it("files a new email as an incident from its sender, and acknowledges it with the ref", async () => {
    const h = harness();
    const outcome = await h.svc.handle(mail({ subject: "RE: Printer jam", text: "Jammed <again>" }));
    assert.equal(outcome.action, "created");
    assert.deepEqual(h.created[0], {
      title: "Printer jam",
      description: "<p>Jammed &lt;again&gt;</p>",
      organizationId: "3",
      callerId: "50",
      origin: "mail",
    });
    assert.equal(h.sent[0]?.to, "ana@example.com");
    assert.equal(h.sent[0]?.subject, "[I-000101] Printer jam");
    assert.equal(h.sent[0]?.headers?.["Auto-Submitted"], "auto-generated");
  });

  it("adds a reply to the incident its subject names, without the quoted thread", async () => {
    const h = harness({ incidents: [{ id: 7, ref: "I-000007", status: "assigned" }] });
    const outcome = await h.svc.handle(
      mail({ subject: "Re: [I-000007] Printer jam", text: "Still jammed.\n\nOn Monday, Desk wrote:\n> old" }),
    );
    assert.equal(outcome.action, "updated");
    assert.equal(outcome.incidentId, "7");
    assert.deepEqual(h.logged, [{ id: "7", message: "<p>Email from Ana &lt;ana@example.com&gt;:</p><p>Still jammed.</p>" }]);
    assert.equal(h.created.length, 0);
    assert.equal(h.sent.length, 0);
  });

  it("opens a new incident when the one named is closed, saying which it follows", async () => {
    const h = harness({ incidents: [{ id: 7, ref: "I-000007", status: "closed" }] });
    const outcome = await h.svc.handle(mail({ subject: "[I-000007] Printer jam" }));
    assert.equal(outcome.action, "created");
    assert.match(String(h.created[0]?.["description"]), /Follows up on I-000007, which is closed/);
  });

  it("files mail from an unknown address under the default organisation, noting the sender", async () => {
    const h = harness();
    await h.svc.handle(mail({ from: { address: "new@else.com", name: "Neo" } }));
    assert.equal(h.created[0]?.["organizationId"], "1");
    assert.equal(h.created[0]?.["callerId"], undefined);
    assert.match(String(h.created[0]?.["description"]), /From Neo &lt;new@else.com&gt;: no contact has this address/);
  });

  it("files mail from an unknown address at a customer's email domain under that customer's organisation", async () => {
    const h = harness();
    h.svc.useSenderDomains(async (email) => (email.endsWith("@acme.com") ? "13" : undefined));
    await h.svc.handle(mail({ messageId: "<acme-1@x>", from: { address: "pat@acme.com", name: "Pat" } }));
    await h.svc.handle(mail({ messageId: "<else-1@x>", from: { address: "new@else.com", name: "Neo" } }));
    assert.equal(h.created[0]?.["organizationId"], "13");
    assert.equal(h.created[1]?.["organizationId"], "1");
    // A known contact keeps their own organisation, whatever their domain.
    h.svc.useSenderDomains(async () => "13");
    await h.svc.handle(mail({ messageId: "<ana-1@x>" }));
    assert.equal(h.created[2]?.["organizationId"], "3");
  });

  it("leaves unknown senders alone when told to", async () => {
    const h = harness({ config: { unknownSenders: "ignore" } });
    const outcome = await h.svc.handle(mail({ from: { address: "new@else.com", name: "" } }));
    assert.equal(outcome.action, "skipped");
    assert.equal(h.created.length, 0);
  });

  it("never files the platform's own mail or automatic replies", async () => {
    const h = harness();
    assert.equal((await h.svc.handle(mail({ from: { address: "desk@arcus.test", name: "" } }))).action, "skipped");
    assert.equal((await h.svc.handle(mail({ from: { address: "support@arcus.test", name: "" } }))).action, "skipped");
    assert.equal(
      (await h.svc.handle(mail({ headers: { "auto-submitted": "auto-replied" } }))).action,
      "skipped",
    );
    assert.equal(h.created.length, 0);
  });

  it("marks handled mail processed and files each email once", async () => {
    const h = harness();
    const first = mail();
    h.inbox.push(first, mail({ subject: "Second" }));
    const run = await h.svc.run();
    assert.deepEqual(run.outcomes.map((o) => o.action), ["created", "created"]);
    assert.equal(h.processed.length, 2);
    // Delivered again (a mark that did not stick): recognised, not refiled.
    assert.equal((await h.svc.handle(first)).reason, "already processed");
    assert.equal(h.svc.status().totals.created, 2);
  });

  it("leaves a failed email unread to retry, and sets it aside after three tries", async () => {
    const h = harness({ failCreate: 5 });
    h.inbox.push(mail());
    for (let i = 0; i < 2; i++) {
      const run = await h.svc.run();
      assert.equal(run.outcomes[0]?.action, "failed");
      assert.equal(h.processed.length, 0);
    }
    const third = await h.svc.run();
    assert.match(String(third.outcomes[0]?.reason), /set aside after 3 attempts/);
    assert.equal(h.processed.length, 1);
  });

  it("the timer files mail as the service account: nobody is signed in then", async () => {
    const h = harness();
    const objects = (h.svc as unknown as { objects: { list: (...a: unknown[]) => Promise<unknown> } }).objects;
    const list = objects.list;
    objects.list = async (...args) => {
      if (!serviceAccountBound()) throw new Error("Sign in to continue.");
      return list(...args);
    };
    h.inbox.push(mail());
    h.svc.start();
    await h.svc.stop();
    assert.equal(h.svc.status().lastRun?.outcomes[0]?.action, "created");
    assert.equal(h.sent.length, 1);
  });

  it("keeps every email unread while the engine is down, however long, and files it afterwards", async () => {
    const h = harness();
    const objects = (h.svc as unknown as { objects: { list: (...a: unknown[]) => Promise<unknown> } }).objects;
    const list = objects.list;
    objects.list = async () => Promise.reject(new Error("engine down"));
    h.inbox.push(mail(), mail({ subject: "Second" }));
    for (let i = 0; i < 5; i += 1) assert.match(String((await h.svc.run()).error), /wait in the mailbox: engine down/);
    assert.equal(h.processed.length, 0);
    objects.list = list;
    await h.svc.run();
    assert.equal(h.created.length, 2);
    assert.equal(h.processed.length, 2);
  });

  it("reports a mailbox it cannot read without throwing", async () => {
    const h = harness();
    const broken = new MailIntakeService(
      CONFIG,
      { kind: "broken", fetch: async () => Promise.reject(new Error("login failed")), markProcessed: async () => {} },
      {} as ObjectsService,
      {} as IncidentsService,
      {} as DefaultOrganization,
    );
    const run = await broken.run();
    assert.equal(run.error, "login failed");
    assert.equal(h.created.length, 0);
  });
});

describe("MailIntakeService: service requests, reopening and files", () => {
  const file = (filename: string, size = 10) => ({ filename, mimeType: "application/octet-stream", content: Buffer.alloc(size, 1) });

  it("adds a reply to the request its subject names, instead of a new incident", async () => {
    const h = harness({ requests: [{ id: 42, ref: "R-000042", status: "assigned" }] });
    const outcome = await h.svc.handle(mail({ subject: "RE: [R-000042] New laptop", text: "Any news?" }));
    assert.equal(outcome.action, "updated");
    assert.equal(outcome.recordType, "UserRequest");
    assert.equal(outcome.recordId, "42");
    assert.equal(outcome.incidentId, undefined);
    assert.deepEqual(h.updated, [{ className: "UserRequest", id: 42, public_log: "<p>Email from Ana &lt;ana@example.com&gt;:</p><p>Any news?</p>" }]);
    assert.equal(h.created.length, 0);
    assert.deepEqual(h.stimuli, []);
  });

  it("files new emails as requests when told to, and follows a closed request with a request", async () => {
    const h = harness({ config: { newTicket: "request" } });
    const outcome = await h.svc.handle(mail({ subject: "New laptop" }));
    assert.equal(outcome.ref, "R-000900");
    assert.equal(h.requested[0]?.["className"], "UserRequest");
    assert.equal(h.requested[0]?.["caller_id"], 50);
    assert.equal(h.requested[0]?.["org_id"], 3);
    assert.equal(h.sent[0]?.subject, "[R-000900] New laptop");

    const closed = harness({ requests: [{ id: 42, ref: "R-000042", status: "closed" }] });
    await closed.svc.handle(mail({ subject: "RE: [R-000042] New laptop" }));
    assert.match(String(closed.requested[0]?.["description"]), /Follows up on R-000042, which is closed/);
  });

  it("files an unknown sender's email as an incident even then: a request must name its caller", async () => {
    const h = harness({ config: { newTicket: "request" } });
    await h.svc.handle(mail({ from: { address: "new@else.com", name: "Neo" } }));
    assert.equal(h.requested.length, 0);
    assert.equal(h.created.length, 1);
  });

  it("reopens a resolved ticket on its customer's reply, but not a stranger's, and not when off", async () => {
    const incidents = [{ id: 7, ref: "I-000007", status: "resolved" }];
    const reply = { subject: "RE: [I-000007] Printer jam", text: "Still jammed." };
    const h = harness({ incidents });
    await h.svc.handle(mail(reply));
    assert.deepEqual(h.stimuli, ["Incident:7:ev_reopen"]);
    await h.svc.handle(mail({ ...reply, from: { address: "new@else.com", name: "" } }));
    assert.equal(h.stimuli.length, 1);
    const off = harness({ incidents, config: { reopenOnReply: false } });
    await off.svc.handle(mail(reply));
    assert.deepEqual(off.stimuli, []);
    assert.equal(off.logged.length, 1);
  });

  it("copies files to the new ticket, and says which were refused", async () => {
    const h = harness();
    const outcome = await h.svc.handle(mail({ files: [file("photo.png"), file("setup.exe")] }));
    assert.equal(outcome.attached, 1);
    assert.deepEqual(h.attached, [{ to: "Incident:101", filename: "photo.png", size: 10, contactId: 50 }]);
    assert.match(String(h.created[0]?.["description"]), /Not attached: setup\.exe \(Files of this type/);
  });

  it("copies a reply's files once, however often the thread quotes them", async () => {
    const h = harness({ requests: [{ id: 42, ref: "R-000042", status: "assigned" }] });
    const subject = "RE: [R-000042] New laptop";
    await h.svc.handle(mail({ subject, files: [file("screen.png", 20)] }));
    const second = await h.svc.handle(mail({ subject, files: [file("screen.png", 20), file("new.pdf", 30)] }));
    assert.equal(second.attached, 1);
    assert.deepEqual(h.attached.map((a) => a.filename), ["screen.png", "new.pdf"]);
  });

  it("reads files from the email: keeps attachments and screenshots, drops signature logos", async () => {
    const b64 = (n: number) => Buffer.alloc(n, 7).toString("base64").replace(/(.{76})/g, "$1\r\n");
    const part = (headers: string[], size: number) => ["--b", ...headers, "Content-Transfer-Encoding: base64", "", b64(size)];
    const mime = [
      "From: Ana <ana@example.com>",
      "Subject: Files",
      "List-Id: <news.example.com>",
      "MIME-Version: 1.0",
      'Content-Type: multipart/related; boundary="b"',
      "",
      "--b",
      "Content-Type: text/html",
      "",
      '<p>See</p><img src="cid:logo"><img src="cid:shot">',
      ...part(["Content-Type: image/png; name=logo.png", "Content-ID: <logo>", "Content-Disposition: inline"], 2_000),
      ...part(["Content-Type: image/png; name=shot.png", "Content-ID: <shot>", "Content-Disposition: inline"], 40_000),
      ...part(["Content-Type: application/pdf", 'Content-Disposition: attachment; filename="../../etc/invoice.pdf"'], 500),
      "--b--",
      "",
    ].join("\r\n");
    const parsed = await fromMime("1", Buffer.from(mime), "x");
    assert.deepEqual(parsed.files?.map((f) => [f.filename, f.content.length]), [["shot.png", 40_000], ["invoice.pdf", 500]]);
    assert.equal(isAutomatic(parsed.from.address, parsed.headers), true, "a newsletter is recognised by List-Id");
  });
});

/* ------------------------------------------------------------------------ */

/**
 * HA-08: the intake is killed part-way and started again. Each case would
 * have filed the email twice when the processed list lived in memory.
 */
describe("MailIntakeService after a crash (HA-08)", () => {
  /** The store works until `killAt` calls of `done`: the process dies there. */
  function dyingStore(inner: ProcessedMailStore, killAt = 1): ProcessedMailStore {
    let calls = 0;
    return {
      ready: () => inner.ready(),
      get: (id) => inner.get(id),
      claim: (id, intent, at, lease) => inner.claim(id, intent, at, lease),
      failed: (id) => inner.failed(id),
      done: async (id, action, ref) => {
        calls += 1;
        if (calls === killAt) throw new Error("process killed");
        return inner.done(id, action, ref);
      },
    };
  }

  it("a restart after the incident was written but before the mail was marked does not refile it", async () => {
    const db = new MemoryProcessedMailStore();
    const h = harness({ store: dyingStore(db) });
    h.inbox.push(mail());
    const first = await h.svc.run();
    assert.equal(first.outcomes[0]?.action, "created");
    // Killed before the "done" record and the mailbox mark.
    assert.equal(h.processed.length, 0);

    const again = await h.restart().run();
    assert.equal(again.outcomes[0]?.action, "created");
    assert.match(String(again.outcomes[0]?.reason), /already filed before a restart/);
    assert.equal(h.created.length, 1, "one incident, not two");
    assert.equal(again.outcomes[0]?.ref, "I-000101");
    assert.equal(h.processed.length, 1);
  });

  it("a write that timed out but landed is found, not repeated", async () => {
    const h = harness({ createThenFail: 1 });
    h.inbox.push(mail());
    const first = await h.svc.run();
    assert.equal(first.outcomes[0]?.action, "failed");
    const second = await h.restart().run();
    assert.equal(second.outcomes[0]?.action, "created");
    assert.equal(h.created.length, 1);
  });

  it("a message delivered again after a restart is recognised from the database", async () => {
    const h = harness();
    const m = mail();
    h.inbox.push(m);
    await h.svc.run();
    const restarted = h.restart();
    assert.equal((await restarted.handle(m)).reason, "already processed");
    assert.equal(h.created.length, 1);
  });

  it("failed attempts are counted across restarts, so a poison message is still set aside", async () => {
    const h = harness({ failCreate: 9 });
    h.inbox.push(mail());
    await h.svc.run();
    await h.restart().run();
    const third = await h.restart().run();
    assert.match(String(third.outcomes[0]?.reason), /set aside after 3 attempts/);
  });

  it("a reply added before the crash is not added twice", async () => {
    const db = new MemoryProcessedMailStore();
    const h = harness({ store: dyingStore(db), incidents: [{ id: 7, ref: "I-000007", status: "assigned" }] });
    h.inbox.push(mail({ subject: "Re: [I-000007] Printer jam", text: "Still jammed." }));
    await h.svc.run();
    assert.equal(h.logged.length, 1);
    // The engine's log now holds the entry; the restarted run reads it.
    const objectsList = h.logged.map((l) => l.message);
    const restarted = h.restart();
    (restarted as unknown as { objects: { list: unknown } }).objects.list = async (_c: string, q: { oql: string; fields?: string }) =>
      q.fields === "public_log"
        ? { items: [{ id: 7, fields: { public_log: { entries: objectsList.map((message) => ({ message })) } } }], total: 1 }
        : { items: [{ id: 7, fields: { ref: "I-000007", status: "assigned" } }], total: 1 };
    const again = await restarted.run();
    assert.equal(again.outcomes[0]?.action, "updated");
    assert.match(String(again.outcomes[0]?.reason), /already added before a restart/);
    assert.equal(h.logged.length, 1);
  });

  it("two servers reading the same mailbox at once file each email once", async () => {
    const h = harness({ leaseMs: 10 * 60_000 });
    h.inbox.push(mail(), mail({ subject: "Second" }), mail({ subject: "Third" }));
    const [a, b] = await Promise.all([h.restart().run(), h.restart().run()]);
    assert.equal(h.created.length, 3, "three emails, three incidents");
    const filed = [...a.outcomes, ...b.outcomes].filter((o) => o.action === "created");
    assert.equal(filed.length, 3);
  });

  it("a crashed run's claim keeps others away until its lease runs out", async () => {
    const db = new MemoryProcessedMailStore();
    const m = mail();
    // Process 1 claimed the email and died before writing anything.
    assert.equal(await db.claim(m.messageId, "create", Date.now(), 60_000), true);
    const h = harness({ store: db, leaseMs: 60_000 });
    h.inbox.push(m);
    const run = await h.svc.run();
    assert.equal(run.outcomes.length, 0, "left alone while the lease holds");
    assert.equal(h.created.length, 0);
    assert.equal(h.processed.length, 0, "still unread, so it comes back");
  });

  it("the acknowledgement is sent once even when the run is repeated (outbox key)", async () => {
    const delivered: Mail[] = [];
    const outbox = new OutboxMailer({ send: async (m) => void delivered.push(m) }, new MemoryOutboxStore());
    const db = new MemoryProcessedMailStore();
    const h = harness({ store: dyingStore(db), mailer: outbox });
    h.inbox.push(mail());
    await h.svc.run();
    await h.restart().run();
    assert.equal(h.created.length, 1);
    assert.equal(delivered.length, 1, "one acknowledgement");
    assert.equal(delivered[0]?.dedupeKey, undefined, "the key is not sent");
    assert.match(String(delivered[0]?.headers?.["Message-ID"]), /@outbox\.arcus>$/);
  });
});
