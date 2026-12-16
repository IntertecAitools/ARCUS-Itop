import { createTransport } from "nodemailer";

import type { GraphCredentials } from "../../config/env.js";
import type { Mail, Mailer } from "./mailer.js";

/**
 * Microsoft Graph for mail: an app-only (OAuth 2.0 client credentials) client
 * shared by the Graph mailer (outbound) and the mail-intake Graph source
 * (inbound). The app needs the Mail.ReadWrite and/or Mail.Send application
 * permissions, limited to the support mailbox by an application access
 * policy (backend/README.md, "Microsoft Graph").
 */

export const GRAPH_BASE_URL = "https://graph.microsoft.com/v1.0";
export const GRAPH_SCOPE = "https://graph.microsoft.com/.default";

export const graphTokenUrl = (tenantId: string): string =>
  `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`;

export interface GraphClientOptions {
  /** Default https://graph.microsoft.com/v1.0; tests point it at a mock. */
  baseUrl?: string;
  /** Default the tenant's login.microsoftonline.com token endpoint. */
  tokenUrl?: string;
  fetch?: typeof fetch;
  /** Retries after 429/503/504 (default 3). */
  maxRetries?: number;
  /** Longest wait honoured from a Retry-After header (default 30 s). */
  maxRetryAfterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
}

interface CachedToken {
  value: string;
  /** When to fetch a new one (a little before it really expires). */
  refreshAt: number;
}

const RETRY_STATUSES = new Set([429, 503, 504]);
/** Renew this long before the token's expiry. */
const TOKEN_SKEW_MS = 5 * 60_000;

/** Seconds, or an HTTP date, from a Retry-After header; undefined when absent or unreadable. */
export function retryAfterMs(header: string | null, now: number): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const date = Date.parse(trimmed);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "GraphError";
  }
}

export class GraphClient {
  readonly baseUrl: string;
  private readonly tokenUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly maxRetryAfterMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private cached?: CachedToken;
  private pending?: Promise<string>;

  constructor(
    private readonly credentials: GraphCredentials,
    options: GraphClientOptions = {},
  ) {
    this.baseUrl = (options.baseUrl ?? GRAPH_BASE_URL).replace(/\/+$/, "");
    this.tokenUrl = options.tokenUrl ?? graphTokenUrl(credentials.tenantId);
    this.fetchImpl = options.fetch ?? fetch;
    this.maxRetries = options.maxRetries ?? 3;
    this.maxRetryAfterMs = options.maxRetryAfterMs ?? 30_000;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  /** An access token, from the cache until shortly before it expires. */
  async token(): Promise<string> {
    if (this.cached && this.now() < this.cached.refreshAt) return this.cached.value;
    // One sign-in at a time; callers arriving meanwhile share it.
    this.pending ??= this.fetchToken().finally(() => {
      this.pending = undefined;
    });
    return this.pending;
  }

  /** Forget the cached token (after a 401). */
  invalidate(): void {
    this.cached = undefined;
  }

  private async fetchToken(): Promise<string> {
    const response = await this.fetchImpl(this.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
        scope: GRAPH_SCOPE,
        grant_type: "client_credentials",
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const body = (await response.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number | string;
      error?: string;
      error_description?: string;
    };
    if (!response.ok || !body.access_token) {
      // error_description never carries the secret; the request body is not echoed.
      const reason = body.error_description?.split(/\r?\n/)[0] ?? body.error ?? `HTTP ${response.status}`;
      throw new GraphError(`Microsoft sign-in for Graph mail failed: ${reason}`, response.status, body.error);
    }
    const lifetimeMs = (Number(body.expires_in) || 3600) * 1000;
    // Short-lived tokens: renew at half their life rather than never caching.
    const refreshIn = lifetimeMs > 2 * TOKEN_SKEW_MS ? lifetimeMs - TOKEN_SKEW_MS : lifetimeMs / 2;
    this.cached = { value: body.access_token, refreshAt: this.now() + refreshIn };
    return body.access_token;
  }

  /**
   * One Graph call. 429/503/504 are retried after Retry-After (or a short
   * backoff); a 401 renews the token once. Any other failure throws GraphError.
   */
  async request(
    method: string,
    path: string,
    init: { body?: string; contentType?: string; accept?: string } = {},
  ): Promise<Response> {
    let renewed = false;
    for (let attempt = 0; ; attempt += 1) {
      const token = await this.token();
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${token}`,
          ...(init.contentType ? { "content-type": init.contentType } : {}),
          ...(init.accept ? { accept: init.accept } : {}),
        },
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (response.ok) return response;
      if (response.status === 401 && !renewed) {
        renewed = true;
        this.invalidate();
        await response.body?.cancel().catch(() => undefined);
        continue;
      }
      if (RETRY_STATUSES.has(response.status) && attempt < this.maxRetries) {
        const asked = retryAfterMs(response.headers.get("retry-after"), this.now());
        const wait = Math.min(asked ?? 1000 * 2 ** attempt, this.maxRetryAfterMs);
        await response.body?.cancel().catch(() => undefined);
        await this.sleep(wait);
        continue;
      }
      const body = (await response.json().catch(() => ({}))) as { error?: { code?: string; message?: string } };
      const reason = body.error?.message ?? body.error?.code ?? `HTTP ${response.status}`;
      throw new GraphError(
        `Microsoft Graph ${method} ${path.split("?")[0]} failed: ${reason}`,
        response.status,
        body.error?.code,
      );
    }
  }

  async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.request(method, path, {
      ...(body !== undefined ? { body: JSON.stringify(body), contentType: "application/json" } : {}),
      accept: "application/json",
    });
    if (response.status === 202 || response.status === 204) return undefined as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }
}

export const userPath = (mailbox: string): string => `/users/${encodeURIComponent(mailbox)}`;

/**
 * Sends through Graph's sendMail as the sender mailbox. The message is built
 * as MIME (by nodemailer, exactly as SmtpMailer would send it) so headers
 * such as Auto-Submitted and In-Reply-To survive: Graph's JSON message only
 * accepts custom headers named X-…
 */
export class GraphMailer implements Mailer {
  private readonly client: GraphClient;
  private readonly composer = createTransport({
    streamTransport: true,
    buffer: true,
    newline: "windows",
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  constructor(
    private readonly config: { from: string; graph: GraphCredentials & { sender: string } },
    options: GraphClientOptions | GraphClient = {},
  ) {
    this.client = options instanceof GraphClient ? options : new GraphClient(config.graph, options);
  }

  async send(mail: Mail): Promise<void> {
    const body = mail.relayed?.mime ?? (await this.compose(mail)).toString("base64");
    await this.client.request("POST", `${userPath(this.config.graph.sender)}/sendMail`, {
      body,
      contentType: "text/plain",
    });
  }

  private async compose(mail: Mail): Promise<Buffer> {
    const built = await this.composer.sendMail({ from: this.config.from, ...mail });
    return built.message as Buffer;
  }
}
