import { createPublicKey, verify as verifySignature, type JsonWebKey } from "node:crypto";

/**
 * Checks the token the Bot Framework sends with every activity to the bot
 * (Authorization: Bearer <JWT>), as Microsoft's "Authenticate requests from
 * the Bot Connector service" describes: RS256 signed by a key from the Bot
 * Framework's OpenID metadata, issuer https://api.botframework.com,
 * audience the bot's app id, in date, endorsed for the channel, and naming
 * the same service URL as the activity.
 */
export const BOT_OPENID_URL = "https://login.botframework.com/v1/.well-known/openidconfiguration";
export const BOT_ISSUER = "https://api.botframework.com";
const SKEW_S = 300;
const KEYS_TTL_MS = 24 * 3_600_000;

interface Jwk extends JsonWebKey {
  kid?: string;
  endorsements?: string[];
}

export interface BotClaims {
  iss: string;
  aud: string;
  exp: number;
  nbf?: number;
  serviceurl?: string;
}

export class BotAuthError extends Error {}

function decodeJson(part: string): Record<string, unknown> {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw new BotAuthError("Malformed token.");
  }
}

export class BotTokenVerifier {
  private keys?: { at: number; list: Jwk[] };

  constructor(
    private readonly appId: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly openIdUrl: string = BOT_OPENID_URL,
  ) {}

  private async loadKeys(force: boolean): Promise<Jwk[]> {
    if (!force && this.keys && this.now() - this.keys.at < KEYS_TTL_MS) return this.keys.list;
    const meta = (await (await this.fetchImpl(this.openIdUrl, { signal: AbortSignal.timeout(10_000) })).json()) as { jwks_uri?: string };
    if (!meta.jwks_uri?.startsWith("https://")) throw new BotAuthError("The Bot Framework metadata has no key address.");
    const jwks = (await (await this.fetchImpl(meta.jwks_uri, { signal: AbortSignal.timeout(10_000) })).json()) as { keys?: Jwk[] };
    this.keys = { at: this.now(), list: jwks.keys ?? [] };
    return this.keys.list;
  }

  async verify(authorization: string | undefined, activity: { serviceUrl?: string; channelId?: string }): Promise<BotClaims> {
    const match = /^Bearer\s+([\w-]+)\.([\w-]+)\.([\w-]+)$/.exec(authorization ?? "");
    if (!match) throw new BotAuthError("No bearer token.");
    const [, h, p, s] = match as unknown as [string, string, string, string];
    const header = decodeJson(h);
    if (header["alg"] !== "RS256" || typeof header["kid"] !== "string") throw new BotAuthError("Unexpected token algorithm.");
    let key = (await this.loadKeys(false)).find((k) => k.kid === header["kid"]);
    // Keys roll over: an unknown id is worth one fresh read of the metadata.
    if (!key) key = (await this.loadKeys(true)).find((k) => k.kid === header["kid"]);
    if (!key) throw new BotAuthError("Unknown signing key.");
    const { endorsements, kid: _kid, ...jwk } = key;
    if (activity.channelId && Array.isArray(endorsements) && !endorsements.includes(activity.channelId)) {
      throw new BotAuthError("The signing key is not endorsed for this channel.");
    }
    const ok = verifySignature(
      "RSA-SHA256",
      Buffer.from(`${h}.${p}`),
      createPublicKey({ key: jwk as JsonWebKey, format: "jwk" }),
      Buffer.from(s, "base64url"),
    );
    if (!ok) throw new BotAuthError("Bad signature.");
    const claims = decodeJson(p) as unknown as BotClaims;
    const nowS = Math.floor(this.now() / 1000);
    if (claims.iss !== BOT_ISSUER) throw new BotAuthError("Wrong issuer.");
    if (claims.aud !== this.appId) throw new BotAuthError("Wrong audience.");
    if (typeof claims.exp !== "number" || claims.exp + SKEW_S < nowS) throw new BotAuthError("Expired token.");
    if (typeof claims.nbf === "number" && claims.nbf - SKEW_S > nowS) throw new BotAuthError("Token not valid yet.");
    if (claims.serviceurl !== undefined && activity.serviceUrl !== undefined && claims.serviceurl !== activity.serviceUrl) {
      throw new BotAuthError("The token is for another service URL.");
    }
    return claims;
  }
}
