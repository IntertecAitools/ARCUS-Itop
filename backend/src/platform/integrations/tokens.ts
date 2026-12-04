import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

import type { Scope } from "./resources.js";

/** What an access token says. Short keys: it travels on every call. */
export interface TokenClaims {
  /** client_id */
  c: string;
  /** tenant id ("" without tenancy) */
  t: string;
  /** granted scopes */
  s: Scope[];
  /** the client's token version when issued */
  v: number;
  /** expiry, seconds since the epoch */
  e: number;
  /** random id, for logs */
  j: string;
}

/**
 * Access tokens: HMAC-SHA256-signed claims, checked without a database
 * read. Every call still loads its client (cached), so disabling a client,
 * narrowing its scopes or rotating its secret voids tokens already issued
 * through the version they carry.
 *
 * The key comes from SESSION_SECRET, so every BFF instance accepts every
 * other's tokens; without it, a random key per process (one instance only).
 */
export class TokenSigner {
  private readonly key: Buffer;

  constructor(
    secret: string | undefined,
    private readonly now: () => number = Date.now,
  ) {
    this.key = secret ? scryptSync(secret, "arcus-bff-api-token", 32) : randomBytes(32);
  }

  issue(claims: Omit<TokenClaims, "e" | "j">, ttlSeconds: number): { token: string; expiresIn: number } {
    const full: TokenClaims = { ...claims, e: Math.floor(this.now() / 1000) + ttlSeconds, j: randomBytes(9).toString("base64url") };
    const body = Buffer.from(JSON.stringify(full)).toString("base64url");
    return { token: `${body}.${this.mac(body)}`, expiresIn: ttlSeconds };
  }

  /** The claims, or undefined when the token is malformed, forged or expired. */
  verify(token: string): TokenClaims | undefined {
    if (token.length > 4_096) return undefined;
    const [body, mac, extra] = token.split(".");
    if (!body || !mac || extra !== undefined) return undefined;
    const expected = Buffer.from(this.mac(body));
    const given = Buffer.from(mac);
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) return undefined;
    let claims: TokenClaims;
    try {
      claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TokenClaims;
    } catch {
      return undefined;
    }
    if (typeof claims.e !== "number" || claims.e * 1000 <= this.now()) return undefined;
    if (typeof claims.c !== "string" || typeof claims.t !== "string" || !Array.isArray(claims.s)) return undefined;
    return claims;
  }

  private mac(body: string): string {
    return createHmac("sha256", this.key).update(`v1.${body}`).digest("base64url");
  }
}
