/**
 * Answers in Teams through the Bot Connector service: an app token from
 * Microsoft Entra ID (client credentials, scope api.botframework.com), then
 * a POST to the activity's service URL. The service URL comes from the
 * activity, so it must be one of the configured Microsoft hosts: the bot's
 * token is never sent anywhere else.
 */
export interface TeamsActivity {
  type: string;
  id?: string;
  name?: string;
  text?: string;
  value?: unknown;
  serviceUrl?: string;
  channelId?: string;
  from?: { id?: string; name?: string; aadObjectId?: string };
  recipient?: { id?: string; name?: string };
  conversation?: { id?: string; conversationType?: string; tenantId?: string };
  channelData?: { tenant?: { id?: string } };
  membersAdded?: { id?: string }[];
}

export interface OutgoingMessage {
  text?: string;
  attachments?: { contentType: string; content: unknown }[];
}

export function hostAllowed(url: string, patterns: string[]): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  return patterns.some((p) => (p.startsWith("*.") ? host.endsWith(p.slice(1)) && host.length > p.length - 1 : host === p));
}

export class BotConnector {
  private token?: { value: string; until: number };

  constructor(
    private readonly appId: string,
    private readonly appPassword: string,
    private readonly appTenantId: string,
    private readonly serviceUrlHosts: string[],
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  private async appToken(): Promise<string> {
    if (this.token && this.token.until > this.now()) return this.token.value;
    const response = await this.fetchImpl(
      `https://login.microsoftonline.com/${encodeURIComponent(this.appTenantId)}/oauth2/v2.0/token`,
      {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: this.appId,
          client_secret: this.appPassword,
          scope: "https://api.botframework.com/.default",
        }).toString(),
      },
    );
    const body = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
    if (!response.ok || !body.access_token) throw new Error(`Could not get a Bot Framework token (HTTP ${response.status}).`);
    this.token = { value: body.access_token, until: this.now() + Math.max(60, (body.expires_in ?? 3600) - 300) * 1000 };
    return body.access_token;
  }

  /** Replies in the activity's conversation. */
  async reply(activity: TeamsActivity, message: OutgoingMessage): Promise<void> {
    const serviceUrl = activity.serviceUrl ?? "";
    if (!hostAllowed(serviceUrl, this.serviceUrlHosts)) throw new Error("The activity's service URL is not an allowed Microsoft host.");
    const conversationId = activity.conversation?.id;
    if (!conversationId) throw new Error("The activity has no conversation.");
    const base = `${serviceUrl.replace(/\/+$/, "")}/v3/conversations/${encodeURIComponent(conversationId)}/activities`;
    const url = activity.id ? `${base}/${encodeURIComponent(activity.id)}` : base;
    const response = await this.fetchImpl(url, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
      headers: { "content-type": "application/json", authorization: `Bearer ${await this.appToken()}` },
      body: JSON.stringify({
        type: "message",
        from: activity.recipient,
        recipient: activity.from,
        conversation: activity.conversation,
        ...(activity.id ? { replyToId: activity.id } : {}),
        ...message,
      }),
    });
    await response.body?.cancel().catch(() => undefined);
    if (!response.ok) throw new Error(`Teams refused the reply (HTTP ${response.status}).`);
  }
}
