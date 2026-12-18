import { createTransport } from "nodemailer";

import type { PasswordResetConfig } from "../../config/env.js";
import { GraphMailer } from "./graph-mail.js";
import type { MailDesign } from "./mail-design.js";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  /** Simple HTML; its looks are added when it leaves (mail-design.ts). */
  html: string;
  /** What the design cannot read from the subject and the HTML. Not sent. */
  design?: MailDesign;
  /** Extra headers, e.g. Auto-Submitted on automatic answers. */
  headers?: Record<string, string>;
  /**
   * Same key, same email: the outbox (mail-outbox.ts) queues it once, so a
   * job that runs again after a crash does not send it twice. Not sent.
   */
  dedupeKey?: string;
  /** Files built in memory (e.g. a scheduled report's CSV); never read from disk or a URL. */
  attachments?: Array<{
    filename: string;
    content: string | Buffer;
    contentType: string;
    /** A picture inside the text, by this id. */
    cid?: string;
    contentDisposition?: "inline" | "attachment";
  }>;
  /**
   * A complete message taken by the mail relay (mail-relay.ts), sent as it is:
   * base64 MIME, with the envelope. `to` and `subject` are then for the record.
   */
  relayed?: { mime: string; from: string; recipients: string[] };
}

/** Sends email. An interface so tests can capture what would be sent. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export class SmtpMailer implements Mailer {
  private readonly transport;

  constructor(private readonly config: PasswordResetConfig) {
    const { smtp } = config;
    if (!smtp) throw new Error("SmtpMailer needs the SMTP_* settings.");
    this.transport = createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      // Refuse to send credentials or reset links in clear text.
      requireTLS: !smtp.secure && smtp.requireTls,
      ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.password ?? "" } } : {}),
      // Never read attachments from disk or URLs: every message is built here.
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }

  async send(mail: Mail): Promise<void> {
    if (mail.relayed) {
      const { mime, from, recipients } = mail.relayed;
      await this.transport.sendMail({ raw: Buffer.from(mime, "base64"), envelope: { from, to: recipients } });
      return;
    }
    await this.transport.sendMail({ from: this.config.from, ...mail });
  }
}

/** The configured outbound path: Microsoft Graph (MAIL_OUTBOUND=graph) or SMTP. */
export function createMailer(config: PasswordResetConfig): Mailer {
  if (config.transport === "graph" && config.graph) {
    return new GraphMailer({ from: config.from, graph: config.graph });
  }
  return new SmtpMailer(config);
}
