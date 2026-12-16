import { createHash, timingSafeEqual } from "node:crypto";

import { SMTPServer } from "smtp-server";

import type { Logger } from "../../itop/client.js";
import type { Mail } from "./mailer.js";

/**
 * Mail relay: the engine's own emails (notification rules, approval requests
 * and reminders) leave through the BFF, so they use the same outbox, retries
 * and Microsoft 365 mailbox as everything else.
 *
 * The engine speaks SMTP only, and Microsoft 365 tenants increasingly refuse
 * SMTP sign-in. So the BFF listens for SMTP on the internal network
 * (MAIL_RELAY_PORT, never published), takes the message, and sends it with
 * MAIL_OUTBOUND (Graph or SMTP).
 *
 * It is not an open relay: signing in is required (MAIL_RELAY_PASSWORD), and
 * whatever From the engine wrote is replaced by MAIL_FROM, so the only
 * identity it can ever send as is the helpdesk's.
 */
export interface MailRelayConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  /** The From on every relayed email: MAIL_FROM's address and label. */
  from: { address: string; label: string };
  /** Largest message accepted, in bytes. */
  maxBytes: number;
}

/** Most recipients one message may have (a team rule emails every member). */
const MAX_RECIPIENTS = 200;
const ADDRESS = /[^\s<>",;:()]+@[^\s<>",;:()]+/g;

/** A header value with the label encoded when it is not plain ASCII (RFC 2047). */
function fromHeader({ address, label }: { address: string; label: string }): string {
  const clean = label.replace(/[\r\n"\\]/g, " ").trim();
  if (!clean) return address;
  // eslint-disable-next-line no-control-regex
  if (/^[\x20-\x7e]*$/.test(clean)) return `"${clean}" <${address}>`;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?= <${address}>`;
}

export interface RelayedMessage {
  mime: Buffer;
  subject: string;
  messageId?: string;
}

/**
 * The engine's message, ready to send: From is the helpdesk's, recipients
 * that only the envelope names (Bcc) get a Bcc header (Graph reads recipients
 * from the headers alone), and it is marked automatic so that mailboxes do
 * not answer it. The body is untouched.
 */
export function prepareRelayed(
  raw: Buffer,
  options: { from: { address: string; label: string }; recipients: string[] },
): RelayedMessage {
  // latin1 maps every byte to one character and back, so nothing is altered.
  const text = raw.toString("latin1");
  const split = /\r?\n\r?\n/.exec(text);
  const head = split ? text.slice(0, split.index) : text.replace(/(\r?\n)+$/, "");
  const body = split ? text.slice(split.index + split[0].length) : "";
  const fields = head.split(/\r?\n(?![ \t])/).map((line) => {
    const colon = line.indexOf(":");
    return { name: line.slice(0, colon).trim().toLowerCase(), line: line.replace(/\r?\n/g, "\r\n") };
  }).filter((f) => f.name);
  const valueOf = (name: string): string =>
    fields.filter((f) => f.name === name)
      .map((f) => f.line.slice(f.line.indexOf(":") + 1).replace(/\r\n(?=[ \t])/g, "").trim())
      .join(", ");

  const named = new Set((`${valueOf("to")}, ${valueOf("cc")}`.match(ADDRESS) ?? []).map((a) => a.toLowerCase()));
  const hidden = options.recipients.filter((r) => !named.has(r.toLowerCase()));
  const dropped = new Set(["from", "sender", "return-path", "bcc"]);
  const lines = [`From: ${fromHeader(options.from)}`, ...fields.filter((f) => !dropped.has(f.name)).map((f) => f.line)];
  if (hidden.length) lines.push(`Bcc: ${hidden.join(",\r\n ")}`);
  if (!valueOf("auto-submitted")) lines.push("Auto-Submitted: auto-generated");
  // Outlook and Exchange: no out-of-office answers to these.
  if (!valueOf("x-auto-response-suppress")) lines.push("X-Auto-Response-Suppress: All");

  const messageId = valueOf("message-id");
  return {
    mime: Buffer.from(`${lines.join("\r\n")}\r\n\r\n${body}`, "latin1"),
    subject: valueOf("subject"),
    ...(messageId ? { messageId } : {}),
  };
}

const digest = (text: string) => createHash("sha256").update(text).digest();
const safeEqual = (a: string, b: string): boolean => timingSafeEqual(digest(a), digest(b));

const smtpError = (message: string, responseCode: number): Error => Object.assign(new Error(message), { responseCode });

export class MailRelay {
  private server?: SMTPServer;
  private accepted = 0;

  constructor(
    private readonly config: MailRelayConfig,
    /** Queues the email; resolves once it is safely queued (or sent, without an outbox). */
    private readonly accept: (mail: Mail) => Promise<void>,
    private readonly logger?: Logger,
  ) {}

  /** Emails taken from the engine since start. */
  get count(): number {
    return this.accepted;
  }

  /** The port in use (the one asked for, or a free one for 0). */
  get port(): number {
    const address = this.server?.server.address();
    return address && typeof address === "object" ? address.port : this.config.port;
  }

  async start(): Promise<void> {
    if (this.server) return;
    const server = new SMTPServer({
      name: "arcus-relay",
      banner: "internal relay",
      // The internal network only: no certificate to offer, so no STARTTLS.
      disabledCommands: ["STARTTLS"],
      allowInsecureAuth: true,
      authMethods: ["PLAIN", "LOGIN"],
      disableReverseLookup: true,
      size: this.config.maxBytes,
      maxClients: 20,
      socketTimeout: 60_000,
      closeTimeout: 5_000,
      onAuth: (auth, _session, callback) => {
        if (auth.username === this.config.user && safeEqual(auth.password ?? "", this.config.password)) {
          callback(null, { user: this.config.user });
        } else {
          this.logger?.warn?.({ event: "mail_relay_refused" }, "mail relay: wrong user or password");
          callback(smtpError("Invalid username or password", 535));
        }
      },
      onRcptTo: (_address, session, callback) => {
        if (session.envelope.rcptTo.length >= MAX_RECIPIENTS) callback(smtpError("Too many recipients", 452));
        else callback();
      },
      onData: (stream, session, callback) => {
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          // Read to the end either way; a refused message is not kept.
          if (size <= this.config.maxBytes) chunks.push(chunk);
        });
        stream.on("error", (error) => callback(error));
        stream.on("end", () => {
          if (stream.sizeExceeded || size > this.config.maxBytes) {
            this.logger?.warn?.({ size, max: this.config.maxBytes }, "mail relay: message too large");
            callback(smtpError("Message too large", 552));
            return;
          }
          const recipients = session.envelope.rcptTo.map((r) => r.address);
          void this.take(Buffer.concat(chunks), recipients).then(
            () => callback(null, "queued"),
            (error: unknown) => {
              this.logger?.error?.({ err: error }, "mail relay: an email from the engine could not be queued");
              // 451: the engine keeps it and tries again.
              callback(smtpError("Could not queue the message, try again later", 451));
            },
          );
        });
      },
    });
    server.on("error", (error: Error) => this.logger?.error?.({ err: error }, "mail relay error"));
    await new Promise<void>((resolve, reject) => {
      const failed = (error: Error) => reject(error);
      server.once("error", failed);
      server.listen(this.config.port, this.config.host, () => {
        server.off("error", failed);
        resolve();
      });
    });
    this.server = server;
    this.logger?.info?.({ port: this.port }, "mail relay listening for the engine's emails");
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private async take(raw: Buffer, recipients: string[]): Promise<void> {
    const { mime, subject, messageId } = prepareRelayed(raw, { from: this.config.from, recipients });
    await this.accept({
      to: recipients.join(", "),
      subject,
      text: "",
      html: "",
      relayed: { mime: mime.toString("base64"), from: this.config.from.address, recipients },
      // The engine retries with the same Message-ID when an answer got lost.
      ...(messageId ? { dedupeKey: `relay:${messageId}:${[...recipients].sort().join(",")}` } : {}),
    });
    this.accepted += 1;
  }
}
