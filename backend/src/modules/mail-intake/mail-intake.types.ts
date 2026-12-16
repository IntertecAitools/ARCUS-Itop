/** A file that came with an email. */
export interface InboundFile {
  filename: string;
  mimeType: string;
  content: Buffer;
}

/** An email as the intake reads it, whatever the mailbox behind it. */
export interface InboundMail {
  /** The source's own id (Mailpit's message id, the IMAP UID). */
  id: string;
  /** The Message-ID header, for de-duplication across runs. */
  messageId: string;
  from: { address: string; name: string };
  subject: string;
  /** The text part, or the HTML part made into text. */
  text: string;
  /** Header names lower-cased, values joined. */
  headers: Record<string, string>;
  /** Attached files and pasted pictures; signature logos are left out. */
  files?: InboundFile[];
}

/** A support mailbox. */
export interface MailSource {
  readonly kind: string;
  /** Messages not processed yet, oldest first, at most `limit`. */
  fetch(limit: number): Promise<InboundMail[]>;
  /** Marks a message done (read, or moved), so the next run skips it. */
  markProcessed(mail: InboundMail): Promise<void>;
  close?(): Promise<void>;
}

/** The tickets an email can become or update. */
export type TicketClass = "Incident" | "UserRequest";

export type IntakeAction = "created" | "updated" | "skipped" | "failed";

export interface IntakeOutcome {
  messageId: string;
  from: string;
  subject: string;
  action: IntakeAction;
  /** The ticket made or updated. */
  ref?: string;
  recordType?: TicketClass;
  recordId?: string;
  /** The same id, when the ticket is an incident. */
  incidentId?: string;
  /** Files copied to the ticket. */
  attached?: number;
  /** Why it was skipped or failed. */
  reason?: string;
  /** Another BFF instance holds this message right now: left alone, neither counted nor marked. */
  deferred?: boolean;
}

export interface IntakeRun {
  startedAt: string;
  finishedAt: string;
  outcomes: IntakeOutcome[];
  /** Set when the mailbox itself could not be read. */
  error?: string;
}

export interface IntakeStatus {
  enabled: boolean;
  source?: string;
  address?: string;
  intervalSeconds?: number;
  lastRun?: IntakeRun;
  totals: Record<IntakeAction, number>;
}
