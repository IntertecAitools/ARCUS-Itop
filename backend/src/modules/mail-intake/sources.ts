import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";

import type { MailIntakeConfig } from "../../config/env.js";
import { GraphClient, type GraphClientOptions, userPath } from "../../platform/auth/graph-mail.js";
import type { InboundFile, InboundMail, MailSource } from "./mail-intake.types.js";
import { fileNameOf, htmlToText } from "./parse.js";

/**
 * The support mailbox, behind one interface: the real one over IMAP or
 * Microsoft Graph, or the local test mailbox (Mailpit) over its HTTP API.
 */
export function createMailSource(config: MailIntakeConfig): MailSource {
  if (config.source === "mailpit") return new MailpitSource(config.mailpit!.url, config.address);
  if (config.source === "graph") return new GraphSource(config.graph!);
  return new ImapSource(config.imap!);
}

const headerMap = (entries: Iterable<[string, unknown]>): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [name, value] of entries) {
    const text = Array.isArray(value) ? value.map(String).join(", ") : typeof value === "string" ? value : "";
    if (text) out[name.toLowerCase()] = text;
  }
  return out;
};

/** A picture inside the text smaller than this is a logo or icon, not a screenshot. */
const SIGNATURE_IMAGE_BYTES = 15_000;

/**
 * A raw RFC 822 message as InboundMail: the same mapping for every source that
 * hands us MIME (IMAP, Graph, Mailpit), so threading headers come through alike.
 */
export async function fromMime(id: string, source: Buffer, fallbackMessageId: string): Promise<InboundMail> {
  const parsed = await simpleParser(source);
  const from = parsed.from?.value[0];
  const headers = headerMap(parsed.headers.entries() as Iterable<[string, unknown]>);
  // The parser folds List-Id and List-Unsubscribe into one object; newsletters
  // are recognised by them, so they are read from the header lines.
  for (const { key, line } of parsed.headerLines) {
    if (key.startsWith("list-")) headers[key] ??= line.slice(line.indexOf(":") + 1).replace(/\s+/g, " ").trim();
  }
  const files: InboundFile[] = parsed.attachments
    .filter((a) => !(a.related && a.contentType.startsWith("image/") && a.size < SIGNATURE_IMAGE_BYTES))
    .map((a, i) => ({
      filename: fileNameOf(a.filename || undefined, a.contentType, i),
      mimeType: a.contentType || "application/octet-stream",
      content: a.content,
    }));
  return {
    id,
    messageId: parsed.messageId ?? fallbackMessageId,
    from: { address: (from?.address ?? "").toLowerCase(), name: from?.name ?? "" },
    subject: parsed.subject ?? "",
    text: parsed.text?.trim() ? parsed.text : htmlToText(typeof parsed.html === "string" ? parsed.html : ""),
    headers,
    ...(files.length ? { files } : {}),
  };
}

/* ------------------------------------------------------------------------ *
 * Mailpit (development and e2e only)
 * ------------------------------------------------------------------------ */

/**
 * Mailpit, the local test mailbox: it speaks no IMAP, so its API stands in.
 * "Processed" is Mailpit's read flag; only mail to the support address is read.
 */
export class MailpitSource implements MailSource {
  readonly kind = "mailpit";

  constructor(
    private readonly baseUrl: string,
    private readonly address: string,
  ) {}

  private async json<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: { "content-type": "application/json", ...init?.headers },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Mailpit ${path} answered HTTP ${response.status}`);
    return (await response.json()) as T;
  }

  async fetch(limit: number): Promise<InboundMail[]> {
    const query = encodeURIComponent(`to:"${this.address}" is:unread`);
    const found = await this.json<{ messages?: Array<{ ID: string }> }>(
      `/api/v1/search?query=${query}&limit=${limit}`,
    );
    // Mailpit lists newest first; tickets are made in the order mail came.
    const ids = (found.messages ?? []).map((m) => m.ID).reverse();
    const out: InboundMail[] = [];
    for (const id of ids) {
      const path = `/api/v1/message/${encodeURIComponent(id)}/raw`;
      const response = await fetch(`${this.baseUrl}${path}`, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`Mailpit ${path} answered HTTP ${response.status}`);
      out.push(await fromMime(id, Buffer.from(await response.arrayBuffer()), id));
    }
    return out;
  }

  async markProcessed(mail: InboundMail): Promise<void> {
    await this.json("/api/v1/messages", { method: "PUT", body: JSON.stringify({ IDs: [mail.id], Read: true }) });
  }
}

/* ------------------------------------------------------------------------ *
 * IMAP (the real mailbox)
 * ------------------------------------------------------------------------ */

type ImapConfig = NonNullable<MailIntakeConfig["imap"]>;

/**
 * Microsoft 365 app-only token (client credentials) for IMAP's XOAUTH2. The
 * app needs the IMAP.AccessAsApp permission and a service principal granted
 * access to the mailbox (backend/README.md, "Email to ticket").
 */
async function oauthToken(oauth: NonNullable<ImapConfig["oauth"]>): Promise<string> {
  const response = await fetch(
    `https://login.microsoftonline.com/${encodeURIComponent(oauth.tenantId)}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: oauth.clientId,
        client_secret: oauth.clientSecret,
        scope: oauth.scope,
        grant_type: "client_credentials",
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  const body = (await response.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!response.ok || !body.access_token) {
    throw new Error(`Microsoft sign-in for the mailbox failed: ${body.error_description ?? `HTTP ${response.status}`}`);
  }
  return body.access_token;
}

/**
 * Any IMAP mailbox; Microsoft 365 with OAuth. One connection per run: opened
 * by fetch, used by markProcessed, closed by close. Unseen messages are new;
 * processed ones are marked seen, and moved when a folder is configured.
 */
export class ImapSource implements MailSource {
  readonly kind = "imap";
  private client?: ImapFlow;
  private release?: () => void;

  constructor(private readonly config: ImapConfig) {}

  async fetch(limit: number): Promise<InboundMail[]> {
    await this.close();
    const auth = this.config.oauth
      ? { user: this.config.user, accessToken: await oauthToken(this.config.oauth) }
      : { user: this.config.user, pass: this.config.password ?? "" };
    const client = new ImapFlow({
      host: this.config.host,
      port: this.config.port,
      secure: this.config.secure,
      auth,
      logger: false,
    });
    await client.connect();
    this.client = client;
    const lock = await client.getMailboxLock(this.config.mailbox);
    this.release = () => lock.release();

    const uids = ((await client.search({ seen: false }, { uid: true })) || []).slice(0, limit);
    const out: InboundMail[] = [];
    for (const uid of uids) {
      const message = await client.fetchOne(String(uid), { source: true }, { uid: true });
      if (!message || !message.source) continue;
      out.push(await fromMime(String(uid), message.source, `uid-${uid}`));
    }
    return out;
  }

  async markProcessed(mail: InboundMail): Promise<void> {
    if (!this.client) throw new Error("The mailbox is not open.");
    await this.client.messageFlagsAdd(mail.id, ["\\Seen"], { uid: true });
    if (this.config.processedFolder) {
      await this.client.messageMove(mail.id, this.config.processedFolder, { uid: true });
    }
  }

  async close(): Promise<void> {
    this.release?.();
    this.release = undefined;
    const client = this.client;
    this.client = undefined;
    if (client) await client.logout().catch(() => undefined);
  }
}

/* ------------------------------------------------------------------------ *
 * Microsoft Graph (Microsoft 365, no IMAP)
 * ------------------------------------------------------------------------ */

type GraphSourceConfig = NonNullable<MailIntakeConfig["graph"]>;

/**
 * Microsoft 365 over Microsoft Graph, app-only (Mail.ReadWrite). Unread mail
 * in the mailbox's Inbox (or the configured folder) is new, oldest first;
 * each message's MIME is read and parsed like IMAP's, and processed messages
 * are marked read.
 */
export class GraphSource implements MailSource {
  readonly kind = "graph";
  private readonly client: GraphClient;

  constructor(
    private readonly config: GraphSourceConfig,
    options: GraphClientOptions | GraphClient = {},
  ) {
    this.client = options instanceof GraphClient ? options : new GraphClient(config, options);
  }

  private get mailbox(): string {
    return userPath(this.config.mailbox);
  }

  /**
   * The folder to read: the Inbox, or the configured one, looked for at the
   * top of the mailbox and then inside the Inbox. A missing folder is an
   * error: falling back to the Inbox would take another installation's mail.
   */
  private async folder(): Promise<string> {
    const name = this.config.folder;
    if (!name) return "inbox";
    const filter = encodeURIComponent(`displayName eq '${name.replace(/'/g, "''")}'`);
    for (const parent of ["mailFolders", "mailFolders/inbox/childFolders"]) {
      const found = await this.client.json<{ value?: Array<{ id: string }> }>(
        "GET",
        `${this.mailbox}/${parent}?$filter=${filter}&$select=id`,
      );
      const id = found?.value?.[0]?.id;
      if (id) return encodeURIComponent(id);
    }
    throw new Error(`the mailbox has no folder "${name}" (MAIL_GRAPH_FOLDER)`);
  }

  async fetch(limit: number): Promise<InboundMail[]> {
    const folder = await this.folder();
    // Graph wants every $orderby property in $filter too, first and in order.
    const filter = encodeURIComponent("receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false");
    const orderby = encodeURIComponent("receivedDateTime asc");
    const listed = await this.client.json<{ value?: Array<{ id: string; internetMessageId?: string }> }>(
      "GET",
      `${this.mailbox}/mailFolders/${folder}/messages?$filter=${filter}&$orderby=${orderby}&$top=${limit}&$select=id,internetMessageId`,
    );
    const out: InboundMail[] = [];
    for (const item of (listed?.value ?? []).slice(0, limit)) {
      const response = await this.client.request(
        "GET",
        `${this.mailbox}/messages/${encodeURIComponent(item.id)}/$value`,
      );
      const source = Buffer.from(await response.arrayBuffer());
      out.push(await fromMime(item.id, source, item.internetMessageId || `graph-${item.id}`));
    }
    return out;
  }

  async markProcessed(mail: InboundMail): Promise<void> {
    await this.client.json("PATCH", `${this.mailbox}/messages/${encodeURIComponent(mail.id)}`, { isRead: true });
  }
}
