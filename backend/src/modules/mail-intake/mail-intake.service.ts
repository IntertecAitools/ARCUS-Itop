import type { MailIntakeConfig } from "../../config/env.js";
import { runAsServiceAccount, runInLane } from "../../core/request-context.js";
import type { Logger } from "../../itop/client.js";
import type { Mailer } from "../../platform/auth/mailer.js";
import type { ObjectsService } from "../../platform/objects/objects.service.js";
import type { DefaultOrganization } from "../../shared/default-organization.js";
import { oqlString, str } from "../../shared/ticket-mapping.js";
import type { IncidentsService } from "../incidents/index.js";
import type { AttachmentUpload } from "../attachments/attachments.types.js";
import type {
  InboundFile,
  InboundMail,
  IntakeAction,
  IntakeOutcome,
  IntakeRun,
  IntakeStatus,
  MailSource,
  TicketClass,
} from "./mail-intake.types.js";
import { MemoryProcessedMailStore, type MailRecord, type ProcessedMailStore } from "./processed-mail.store.js";
import { cleanSubject, clip, findTicketRef, isAutomatic, htmlToText, stripQuotedReply, textToHtml } from "./parse.js";

/** iTop's description and log entries; the create form allows 10,000. */
const BODY_MAX = 9_000;
/** A message that fails this many runs is set aside (marked processed). */
const MAX_ATTEMPTS = 3;
/** Most files one email adds to a ticket. */
const MAX_FILES = 20;

/** How files reach a ticket: the same checks and storage as an upload on the screen. */
export interface IntakeFiles {
  /** Throws, with a reason to show, when the file type is refused or it holds malware. */
  screen(file: AttachmentUpload): Promise<void>;
  attach(className: TicketClass, id: string, file: AttachmentUpload, from: { contactId: number; address: string }): Promise<void>;
  /** What the ticket already has, so a repeated run or a quoted picture is not attached twice. */
  existing(className: TicketClass, id: string): Promise<Array<{ filename: string; size: number }>>;
}

interface Ticket {
  className: TicketClass;
  id: string;
  ref: string;
  status: string;
}

const outcomeOf = (t: Pick<Ticket, "className" | "id" | "ref">) => ({
  ref: t.ref,
  recordType: t.className,
  recordId: t.id,
  ...(t.className === "Incident" ? { incidentId: t.id } : {}),
});

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Email to ticket: reads the support mailbox and turns each new email into
 * an incident (or a service request: MAIL_INTAKE_TICKET), or into a public-log
 * entry on the ticket its subject names (`[I-000123]`, `[R-000123]`), with the
 * files it carried. Runs as the BFF's service account, outside any request.
 *
 * Mail the platform sent itself, auto-replies, bounces and list mail are
 * skipped, so an acknowledgement can never start a loop.
 */
export class MailIntakeService {
  /**
   * Message-IDs handled, claimed or failing (HA-08). In the BFF database when
   * there is one (useStore), so a restart or another instance never refiles.
   */
  private processed: ProcessedMailStore = new MemoryProcessedMailStore();
  /** How long a claim keeps another instance away; a crashed run's claim is retaken after it. */
  private claimLeaseMs = 10 * 60_000;
  private readonly totals: Record<IntakeAction, number> = { created: 0, updated: 0, skipped: 0, failed: 0 };
  private lastRun?: IntakeRun;
  private inFlight?: Promise<IntakeRun>;
  private timer?: NodeJS.Timeout;
  /** Addresses whose mail is never a ticket: the mailbox and our own sender. */
  private readonly ownAddresses: Set<string>;
  /** The organisation an unknown sender's email domain belongs to (a tenant's claimed domain). */
  private orgOfDomain: (email: string) => Promise<string | undefined> = async () => undefined;

  constructor(
    private readonly config: MailIntakeConfig,
    private readonly source: MailSource,
    private readonly objects: ObjectsService,
    private readonly incidents: IncidentsService,
    private readonly defaultOrganization: DefaultOrganization,
    private readonly mailer?: Mailer,
    ownSender?: string,
    private readonly logger?: Logger,
  ) {
    // MAIL_FROM may be "Label <address>".
    const sender = ownSender ? (/<([^>]+)>/.exec(ownSender)?.[1] ?? ownSender) : undefined;
    this.ownAddresses = new Set([config.address, ...(sender ? [sender] : [])].map((a) => a.trim().toLowerCase()));
  }

  /** Where Message-IDs are remembered: the BFF database in production. */
  useStore(store: ProcessedMailStore, leaseMs = 10 * 60_000): void {
    this.processed = store;
    this.claimLeaseMs = leaseMs;
  }

  /** With tenancy on: a sender no contact matches lands in their domain's organisation. */
  useSenderDomains(lookup: (email: string) => Promise<string | undefined>): void {
    this.orgOfDomain = lookup;
  }

  private appBaseUrl?: string;
  /** With the platform's address, an acknowledgement to a contact links to their ticket. */
  useLinks(appBaseUrl: string): void {
    this.appBaseUrl = appBaseUrl;
  }

  private files?: IntakeFiles;
  /** Without this, files that came with an email are not copied to its ticket. */
  useFiles(files: IntakeFiles): void {
    this.files = files;
  }

  status(): IntakeStatus {
    return {
      enabled: true,
      source: this.source.kind,
      address: this.config.address,
      intervalSeconds: Math.round(this.config.intervalMs / 1000),
      ...(this.lastRun ? { lastRun: this.lastRun } : {}),
      totals: { ...this.totals },
    };
  }

  /** Polls every interval until stop(). The first run starts at once. */
  start(): void {
    if (this.timer) return;
    const tick = () =>
      void this.run().catch((error: unknown) => this.logger?.error?.({ err: error }, "mail intake run failed"));
    this.timer = setInterval(tick, this.config.intervalMs);
    this.timer.unref?.();
    tick();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.inFlight?.catch(() => undefined);
    await this.source.close?.();
  }

  /**
   * One pass over the mailbox. Overlapping calls share the pass in flight.
   * Always as the service account: the poller has no signed-in user, and the
   * engine refuses a call that names nobody.
   */
  run(): Promise<IntakeRun> {
    this.inFlight ??= runInLane("background", () => runAsServiceAccount(() => this.runOnce())).finally(() => {
      this.inFlight = undefined;
    });
    return this.inFlight;
  }

  private async runOnce(): Promise<IntakeRun> {
    const startedAt = new Date().toISOString();
    const outcomes: IntakeOutcome[] = [];
    let error: string | undefined;
    try {
      const mails = await this.source.fetch(this.config.batchSize);
      for (const mail of mails) {
        const outcome = await this.handle(mail);
        // Being filed by another instance: its run records it.
        if (outcome.deferred) continue;
        outcomes.push(outcome);
        this.totals[outcome.action] += 1;
        try {
          if (outcome.action === "failed") {
            const context = { messageId: mail.messageId, reason: outcome.reason };
            // The engine is down or refuses us: not this email's fault. It
            // stays unread and uncounted, and the rest waits with it.
            const down = await this.engineProblem();
            if (down) {
              error = `the engine could not be used, so emails wait in the mailbox: ${down}`;
              this.logger?.error?.(context, "emails are waiting: the engine could not be used");
              break;
            }
            const tries = mail.messageId ? await this.processed.failed(mail.messageId) : MAX_ATTEMPTS;
            // Left unread to be tried again, unless it keeps failing.
            if (tries < MAX_ATTEMPTS) {
              this.logger?.warn?.({ ...context, tries }, "an email could not be filed; it will be tried again");
              continue;
            }
            this.logger?.error?.({ ...context, tries }, "an email was set aside without a ticket: file it by hand");
            outcome.reason = `${outcome.reason ?? "failed"}; set aside after ${tries} attempts`;
          }
          if (mail.messageId) await this.processed.done(mail.messageId, outcome.action, outcome.ref);
        } catch (storeError) {
          // Unread mail is fetched again; the claim (if written) still guards it.
          this.logger?.warn?.({ err: storeError, messageId: mail.messageId }, "could not record an email as processed");
          continue;
        }
        try {
          await this.source.markProcessed(mail);
        } catch (markError) {
          this.logger?.warn?.({ err: markError, messageId: mail.messageId }, "could not mark an email processed");
        }
      }
    } catch (readError) {
      error = readError instanceof Error ? readError.message : String(readError);
      this.logger?.error?.({ err: readError }, "the support mailbox could not be read");
    } finally {
      await this.source.close?.().catch(() => undefined);
    }
    this.lastRun = { startedAt, finishedAt: new Date().toISOString(), outcomes, ...(error ? { error } : {}) };
    return this.lastRun;
  }

  /** Why the engine cannot be used right now, or undefined when it answers. */
  private async engineProblem(): Promise<string | undefined> {
    try {
      await this.objects.list("Organization", { page: 1, limit: 1, oql: "SELECT Organization", fields: "id" });
      return undefined;
    } catch (probeError) {
      return probeError instanceof Error ? probeError.message : String(probeError);
    }
  }

  /** What one email does: file it, add it to a ticket, or skip it. */
  async handle(mail: InboundMail): Promise<IntakeOutcome> {
    const base = { messageId: mail.messageId, from: mail.from.address, subject: mail.subject };
    const skip = (reason: string): IntakeOutcome => ({ ...base, action: "skipped", reason });

    let record: MailRecord | undefined;
    try {
      record = mail.messageId ? await this.processed.get(mail.messageId) : undefined;
    } catch (error) {
      return { ...base, action: "failed", reason: `the processed-mail record could not be read: ${String(error)}` };
    }
    if (record?.state === "done") return skip("already processed");
    // A claim with a time: an earlier run stopped while writing this one.
    if (record && record.leaseUntil > Date.now()) return { ...skip("being filed by another server"), deferred: true };
    // An unfinished claim: an earlier run stopped (or timed out) while writing this one.
    const inDoubt = record?.state === "claimed" && record.intent ? record : undefined;
    if (!mail.from.address.includes("@")) return skip("no sender address");
    if (this.ownAddresses.has(mail.from.address)) return skip("sent by the platform itself");
    if (isAutomatic(mail.from.address, mail.headers)) return skip("automatic message (auto-reply, bounce or list)");

    try {
      const named = findTicketRef(mail.subject);
      const person = await this.findPerson(mail.from.address);
      const contactId = Number(person?.id ?? 0);
      let closed: Ticket | undefined;
      if (named) {
        const existing = await this.findTicket(named.className, named.ref);
        if (existing && existing.status !== "closed") {
          const { usable, refused } = await this.screenFiles(mail.files);
          const sender = mail.from.name ? `${mail.from.name} <${mail.from.address}>` : mail.from.address;
          const entry =
            `Email from ${sender}:\n\n${clip(stripQuotedReply(mail.text), BODY_MAX)}` +
            refused.map((r) => `\n\nNot attached: ${r}`).join("");
          const intent = `update:${existing.id}`;
          const repeated = inDoubt?.intent === intent && (await this.logHas(existing, entry));
          if (!(await this.claim(mail, intent))) return { ...skip("being filed by another server"), deferred: true };
          if (!repeated) await this.addLogEntry(existing, entry);
          const attached = await this.attachFiles(existing, usable, contactId, mail.from.address, true);
          if (person && existing.status === "resolved" && this.config.reopenOnReply !== false) await this.reopen(existing);
          return {
            ...base,
            action: "updated",
            ...outcomeOf(existing),
            ...(attached ? { attached } : {}),
            ...(repeated ? { reason: "already added before a restart" } : {}),
          };
        }
        closed = existing;
      }

      if (!person && this.config.unknownSenders === "ignore") return skip("no contact has this address");

      const organizationId =
        person?.orgId ??
        (await this.orgOfDomain(mail.from.address)) ??
        this.config.orgId ??
        (await this.defaultOrganization.resolve());
      const notes: string[] = [];
      if (closed) notes.push(`Follows up on ${closed.ref}, which is closed.`);
      if (!person) notes.push(`From ${mail.from.name ? `${mail.from.name} ` : ""}<${mail.from.address}>: no contact has this address.`);
      const { usable, refused } = await this.screenFiles(mail.files);
      for (const r of refused) notes.push(`Not attached: ${r}`);
      const body = clip(mail.text.trim() || "(the email had no text)", BODY_MAX);
      const description = notes.map((n) => `<p><em>${escapeHtml(n)}</em></p>`).join("") + textToHtml(body);
      const title = cleanSubject(mail.subject);
      // A follow-up is the same kind of ticket as the closed one. A request
      // must name its caller, so mail from an unknown address is an incident.
      const className: TicketClass =
        person && (closed ? closed.className === "UserRequest" : this.config.newTicket === "request") ? "UserRequest" : "Incident";

      if (inDoubt?.intent === "create") {
        const filed = await this.findFiled(className, title, mail.from.address, person?.id);
        if (filed) {
          const attached = await this.attachFiles(filed, usable, contactId, mail.from.address, true);
          // The acknowledgement goes through the outbox under a key of its
          // own, so asking again never sends it twice.
          await this.acknowledge(mail, filed, title, Boolean(person));
          return {
            ...base,
            action: "created",
            ...outcomeOf(filed),
            ...(attached ? { attached } : {}),
            reason: "already filed before a restart",
          };
        }
      }
      if (!(await this.claim(mail, "create"))) return { ...skip("being filed by another server"), deferred: true };
      const created =
        className === "UserRequest"
          ? await this.createRequest(title, description, organizationId, contactId)
          : await this.incidents.create({
              title,
              description,
              organizationId,
              ...(person ? { callerId: person.id } : {}),
              origin: "mail",
            });
      const ticket = { className, id: created.id, ref: created.ref };
      const attached = await this.attachFiles(ticket, usable, contactId, mail.from.address, false);
      await this.acknowledge(mail, created, title, Boolean(person));
      return { ...base, action: "created", ...outcomeOf(ticket), ...(attached ? { attached } : {}) };
    } catch (error) {
      return { ...base, action: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /** True when this instance now holds the message (always, for mail without a Message-ID). */
  private async claim(mail: InboundMail, intent: string): Promise<boolean> {
    return mail.messageId ? this.processed.claim(mail.messageId, intent, Date.now(), this.claimLeaseMs) : true;
  }

  private async createRequest(title: string, description: string, orgId: string, callerId: number): Promise<{ id: string; ref: string }> {
    const { object } = await this.objects.create(
      "UserRequest",
      {
        title,
        description,
        org_id: Number(orgId),
        caller_id: callerId,
        origin: "mail",
        urgency: "3",
        impact: "2",
        // NOT NULL in the datamodel, recomputed by iTop from impact x urgency.
        priority: "3",
      },
      { fields: "ref", comment: "Raised by email" },
    );
    return { id: String(object.id), ref: str(object.fields["ref"]) };
  }

  /** iTop's log is HTML: unescaped, "Ana <ana@example.com>" reads as a tag and takes the text after it along. */
  private async addLogEntry(ticket: Ticket, entry: string): Promise<void> {
    const html = textToHtml(entry);
    if (ticket.className === "Incident") await this.incidents.addLogEntry(ticket.id, html);
    else {
      await this.objects.update("UserRequest", Number(ticket.id), { public_log: html }, { fields: "id", comment: "Comment added by email" });
    }
  }

  /** The reply is on the ticket already; failing to reopen it must not file it again. */
  private async reopen(ticket: Ticket): Promise<void> {
    try {
      await this.objects.applyStimulus(ticket.className, Number(ticket.id), "ev_reopen", {}, { comment: "Reopened by an email reply" });
    } catch (error) {
      this.logger?.warn?.({ err: error, ref: ticket.ref }, "a reply to a resolved ticket could not reopen it");
    }
  }

  /** Which of an email's files may be attached, and why the others may not. */
  private async screenFiles(files: InboundFile[] = []): Promise<{ usable: InboundFile[]; refused: string[] }> {
    const usable: InboundFile[] = [];
    const refused: string[] = [];
    if (!this.files) return { usable, refused };
    for (const file of files) {
      if (usable.length >= MAX_FILES) {
        refused.push(`${file.filename} (an email adds at most ${MAX_FILES} files)`);
        continue;
      }
      try {
        if (!file.content.length) continue;
        await this.files.screen(file);
        usable.push(file);
      } catch (error) {
        refused.push(`${file.filename} (${error instanceof Error ? error.message : String(error)})`);
      }
    }
    return { usable, refused };
  }

  /** Copies the files to the ticket. One that fails is logged: the ticket itself stands. */
  private async attachFiles(
    ticket: Pick<Ticket, "className" | "id" | "ref">,
    files: InboundFile[],
    contactId: number,
    address: string,
    /** The ticket may have some of them already. */
    check: boolean,
  ): Promise<number> {
    if (!this.files || !files.length) return 0;
    const have = new Set<string>();
    if (check) {
      try {
        for (const f of await this.files.existing(ticket.className, ticket.id)) have.add(`${f.filename}:${f.size}`);
      } catch (error) {
        this.logger?.warn?.({ err: error, ref: ticket.ref }, "could not read a ticket's attachments");
      }
    }
    let attached = 0;
    for (const file of files) {
      const key = `${file.filename}:${file.content.length}`;
      if (have.has(key)) continue;
      try {
        await this.files.attach(ticket.className, ticket.id, file, { contactId, address });
        have.add(key);
        attached += 1;
      } catch (error) {
        this.logger?.warn?.({ err: error, ref: ticket.ref, file: file.filename }, "a file from an email could not be attached");
      }
    }
    return attached;
  }

  /** The ticket an interrupted run filed for this email, if it got that far. */
  private async findFiled(className: TicketClass, title: string, address: string, callerId?: string): Promise<Ticket | undefined> {
    const who = callerId ? `caller_id = ${Number(callerId)}` : `description LIKE '%${oqlString(address)}%'`;
    const result = await this.objects.list(className, {
      page: 1,
      limit: 50,
      oql: `SELECT ${className} WHERE origin = 'mail' AND title = '${oqlString(title)}' AND ${who}`,
      fields: "ref",
    });
    const newest = [...result.items].sort((a, b) => Number(b.id) - Number(a.id))[0];
    return newest ? { className, id: String(newest.id), ref: str(newest.fields["ref"]), status: "new" } : undefined;
  }

  /** Whether the ticket's public log already has this entry (compared loosely: the engine re-encodes it). */
  private async logHas({ className, id }: Ticket, entry: string): Promise<boolean> {
    const result = await this.objects.list(className, {
      page: 1,
      limit: 1,
      oql: `SELECT ${className} WHERE id = ${Number(id)}`,
      fields: "public_log",
    });
    // Tags go, and with them an address written as <ana@example.com>, on both sides.
    const flat = (t: string) =>
      htmlToText(t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\\n|\\r/g, " ")).replace(/[^\p{L}\p{N}@.]+/gu, " ").replace(/\s+/g, " ").trim();
    const want = flat(entry).slice(0, 160);
    return want.length > 0 && flat(JSON.stringify(result.items[0]?.fields["public_log"] ?? "")).includes(want);
  }

  private async findTicket(className: TicketClass, ref: string): Promise<Ticket | undefined> {
    const result = await this.objects.list(className, {
      page: 1,
      limit: 1,
      oql: `SELECT ${className} WHERE ref = '${oqlString(ref)}'`,
      fields: "ref,status",
    });
    const row = result.items[0];
    return row ? { className, ref, id: String(row.id), status: str(row.fields["status"]) } : undefined;
  }

  private async findPerson(email: string): Promise<{ id: string; orgId?: string } | undefined> {
    const result = await this.objects.list("Person", {
      page: 1,
      limit: 1,
      oql: `SELECT Person WHERE email = '${oqlString(email)}'`,
      fields: "org_id",
    });
    const row = result.items[0];
    if (!row) return undefined;
    const orgId = str(row.fields["org_id"]);
    return { id: String(row.id), ...(orgId && orgId !== "0" ? { orgId } : {}) };
  }

  /**
   * Tells the sender their ref, with it in brackets in the subject so a
   * reply lands on the same ticket. Marked auto-generated, so a mailbox
   * that respects it does not answer, and we skip it if one does.
   */
  private async acknowledge(mail: InboundMail, ticket: { id: string; ref: string }, title: string, known: boolean): Promise<void> {
    if (!this.config.acknowledge || !this.mailer) return;
    const { ref } = ticket;
    const link = known && this.appBaseUrl ? `${this.appBaseUrl}/portal/requests/${ticket.id}` : undefined;
    const greeting = known && mail.from.name ? `Hello ${mail.from.name},` : "Hello,";
    const subject = `[${ref}] ${title}`.slice(0, 200);
    const text =
      `${greeting}\n\nThank you for getting in touch. We have logged your email as ${ref} and our service desk will look at it.\n\n` +
      (link ? `View your ticket: ${link}\n\n` : "") +
      `To add to it, reply to this email and keep [${ref}] in the subject.`;
    try {
      await this.mailer.send({
        to: mail.from.address,
        subject,
        text,
        html: `<p>${escapeHtml(greeting)}</p>` +
          `<p>Thank you for getting in touch. We have logged your email as <strong>${escapeHtml(ref)}</strong> and our service desk will look at it.</p>` +
          (link ? `<p><a href="${escapeHtml(link)}">View your ticket</a></p>` : "") +
          `<p>Something to add? Reply to this email and we will put it on your ticket.</p>`,
        design: { title: "We received your request" },
        headers: { "Auto-Submitted": "auto-generated", ...(mail.messageId ? { "In-Reply-To": mail.messageId } : {}) },
        ...(mail.messageId ? { dedupeKey: `mail-ack:${mail.messageId}` } : {}),
      });
    } catch (error) {
      // The ticket exists; a lost acknowledgement must not refile it.
      this.logger?.warn?.({ err: error, ref }, "could not send the acknowledgement");
    }
  }
}
