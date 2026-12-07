import type { MailIntakeConfig } from "../../config/env.js";
import type { Logger } from "../../itop/client.js";
import type { Mailer } from "../../platform/auth/mailer.js";
import type { ObjectsService } from "../../platform/objects/objects.service.js";
import type { DefaultOrganization } from "../../shared/default-organization.js";
import { oqlString, str } from "../../shared/ticket-mapping.js";
import type { IncidentsService } from "../incidents/index.js";
import type {
  InboundMail,
  IntakeAction,
  IntakeOutcome,
  IntakeRun,
  IntakeStatus,
  MailSource,
} from "./mail-intake.types.js";
import { MemoryProcessedMailStore, type MailRecord, type ProcessedMailStore } from "./processed-mail.store.js";
import { cleanSubject, clip, findIncidentRef, isAutomatic, stripQuotedReply, textToHtml } from "./parse.js";

/** iTop's description and log entries; the create form allows 10,000. */
const BODY_MAX = 9_000;
/** A message that fails this many runs is set aside (marked processed). */
const MAX_ATTEMPTS = 3;

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Email to ticket: reads the support mailbox and turns each new email into
 * an incident, or into a public-log entry on the incident its subject names
 * (`[I-000123]`). Runs as the BFF's service account, outside any request.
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

  /** One pass over the mailbox. Overlapping calls share the pass in flight. */
  run(): Promise<IntakeRun> {
    this.inFlight ??= this.runOnce().finally(() => {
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
            const tries = mail.messageId ? await this.processed.failed(mail.messageId) : MAX_ATTEMPTS;
            // Left unread to be tried again, unless it keeps failing.
            if (tries < MAX_ATTEMPTS) continue;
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

  /** What one email does: file it, add it to an incident, or skip it. */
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
      const ref = findIncidentRef(mail.subject);
      let closedRef: string | undefined;
      if (ref) {
        const existing = await this.findIncident(ref);
        if (existing && existing.status !== "closed") {
          const sender = mail.from.name ? `${mail.from.name} <${mail.from.address}>` : mail.from.address;
          const entry = `Email from ${sender}:\n\n${clip(stripQuotedReply(mail.text), BODY_MAX)}`;
          const intent = `update:${existing.id}`;
          if (inDoubt?.intent === intent && (await this.logHas(existing.id, entry))) {
            return { ...base, action: "updated", ref, incidentId: existing.id, reason: "already added before a restart" };
          }
          if (!(await this.claim(mail, intent))) return { ...skip("being filed by another server"), deferred: true };
          await this.incidents.addLogEntry(existing.id, entry);
          return { ...base, action: "updated", ref, incidentId: existing.id };
        }
        if (existing) closedRef = ref;
      }

      const person = await this.findPerson(mail.from.address);
      if (!person && this.config.unknownSenders === "ignore") return skip("no contact has this address");

      const organizationId =
        person?.orgId ??
        (await this.orgOfDomain(mail.from.address)) ??
        this.config.orgId ??
        (await this.defaultOrganization.resolve());
      const notes: string[] = [];
      if (closedRef) notes.push(`Follows up on ${closedRef}, which is closed.`);
      if (!person) notes.push(`From ${mail.from.name ? `${mail.from.name} ` : ""}<${mail.from.address}>: no contact has this address.`);
      const body = clip(mail.text.trim() || "(the email had no text)", BODY_MAX);
      const description = notes.map((n) => `<p><em>${escapeHtml(n)}</em></p>`).join("") + textToHtml(body);
      const title = cleanSubject(mail.subject);

      if (inDoubt?.intent === "create") {
        const filed = await this.findFiled(title, mail.from.address, person?.id);
        if (filed) {
          // The acknowledgement goes through the outbox under a key of its
          // own, so asking again never sends it twice.
          await this.acknowledge(mail, filed.ref, title);
          return { ...base, action: "created", ref: filed.ref, incidentId: filed.id, reason: "already filed before a restart" };
        }
      }
      if (!(await this.claim(mail, "create"))) return { ...skip("being filed by another server"), deferred: true };
      const created = await this.incidents.create({
        title,
        description,
        organizationId,
        ...(person ? { callerId: person.id } : {}),
        origin: "mail",
      });
      await this.acknowledge(mail, created.ref, title);
      return { ...base, action: "created", ref: created.ref, incidentId: created.id };
    } catch (error) {
      return { ...base, action: "failed", reason: error instanceof Error ? error.message : String(error) };
    }
  }

  /** True when this instance now holds the message (always, for mail without a Message-ID). */
  private async claim(mail: InboundMail, intent: string): Promise<boolean> {
    return mail.messageId ? this.processed.claim(mail.messageId, intent, Date.now(), this.claimLeaseMs) : true;
  }

  /** The incident an interrupted run filed for this email, if it got that far. */
  private async findFiled(title: string, address: string, callerId?: string): Promise<{ id: string; ref: string } | undefined> {
    const who = callerId ? `caller_id = ${Number(callerId)}` : `description LIKE '%${oqlString(address)}%'`;
    const result = await this.objects.list("Incident", {
      page: 1,
      limit: 50,
      oql: `SELECT Incident WHERE origin = 'mail' AND title = '${oqlString(title)}' AND ${who}`,
      fields: "ref",
    });
    const newest = [...result.items].sort((a, b) => Number(b.id) - Number(a.id))[0];
    return newest ? { id: String(newest.id), ref: str(newest.fields["ref"]) } : undefined;
  }

  /** Whether the incident's public log already has this entry (compared loosely: the engine re-encodes it). */
  private async logHas(id: string, entry: string): Promise<boolean> {
    const result = await this.objects.list("Incident", {
      page: 1,
      limit: 1,
      oql: `SELECT Incident WHERE id = ${Number(id)}`,
      fields: "public_log",
    });
    const flat = (t: string) => t.replace(/\\n|\\r/g, " ").replace(/[^\p{L}\p{N}@.]+/gu, " ").replace(/\s+/g, " ").trim();
    const want = flat(entry).slice(0, 160);
    return want.length > 0 && flat(JSON.stringify(result.items[0]?.fields["public_log"] ?? "")).includes(want);
  }

  private async findIncident(ref: string): Promise<{ id: string; status: string } | undefined> {
    const result = await this.objects.list("Incident", {
      page: 1,
      limit: 1,
      oql: `SELECT Incident WHERE ref = '${oqlString(ref)}'`,
      fields: "ref,status",
    });
    const row = result.items[0];
    return row ? { id: String(row.id), status: str(row.fields["status"]) } : undefined;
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
   * reply lands on the same incident. Marked auto-generated, so a mailbox
   * that respects it does not answer, and we skip it if one does.
   */
  private async acknowledge(mail: InboundMail, ref: string, title: string): Promise<void> {
    if (!this.config.acknowledge || !this.mailer) return;
    const subject = `[${ref}] ${title}`.slice(0, 200);
    const text =
      `We have logged your email as ${ref}.\n\n` +
      `To add to it, reply to this email and keep [${ref}] in the subject.`;
    try {
      await this.mailer.send({
        to: mail.from.address,
        subject,
        text,
        html: `<p>We have logged your email as <strong>${escapeHtml(ref)}</strong>.</p>` +
          `<p>To add to it, reply to this email and keep [${escapeHtml(ref)}] in the subject.</p>`,
        headers: { "Auto-Submitted": "auto-generated", ...(mail.messageId ? { "In-Reply-To": mail.messageId } : {}) },
        ...(mail.messageId ? { dedupeKey: `mail-ack:${mail.messageId}` } : {}),
      });
    } catch (error) {
      // The incident exists; a lost acknowledgement must not refile it.
      this.logger?.warn?.({ err: error, ref }, "could not send the acknowledgement");
    }
  }
}
