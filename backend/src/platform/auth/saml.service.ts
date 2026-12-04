import { randomBytes } from "node:crypto";

import { SAML, ValidateInResponseTo, type CacheProvider, type Profile, type SamlConfig as NodeSamlConfig } from "@node-saml/node-saml";

import type { SamlConfig, SamlIdpConfig } from "../../config/security-env.js";
import { AppError } from "../../core/errors.js";
import type { Sealer } from "./seal.js";
import { safeReturnTo, type SsoIdentity } from "./sso.service.js";

/** How long the round trip to the IdP may take. */
const STATE_TTL_MS = 10 * 60_000;
const STATE_BINDING = "saml-state";

interface PendingLogin {
  /** The AuthnRequest's ID: the response must answer this one (InResponseTo). */
  requestId: string;
  /** Which IdP was asked: the tenant's, or the deployment's ("" ). */
  tenant: string;
  returnTo: string;
  expiresAt: number;
}

/**
 * The request ids node-saml may accept: exactly the one in this browser's
 * sealed cookie. Nothing is kept on the server, so the response can land on
 * any BFF instance, and a response for another browser's request is refused.
 */
function cookieCache(requestId: string | undefined, now: () => number): CacheProvider {
  return {
    saveAsync: async () => null,
    getAsync: async (key: string) => (requestId && key === requestId ? new Date(now()).toISOString() : null),
    // node-saml checks the id on the Response and again on the Subject, removing
    // it in between: nothing is stored, so nothing is removed. Single use comes
    // from the cookie being cleared and the assertion id being remembered.
    removeAsync: async (key: string | null) => key,
  };
}

/**
 * SAML 2.0 single sign-on (SP-initiated, HTTP-Redirect out, HTTP-POST back),
 * for Microsoft Entra ID, Okta, ADFS or any SAML IdP. Next to OIDC, not
 * instead of it.
 *
 * What is accepted: a response whose assertion is signed by the IdP's
 * configured certificate (unsigned assertions never), issued by the expected
 * IdP, for our entity id and our ACS, answering the AuthnRequest in this
 * browser's sealed cookie, inside its validity window. Each tenant may have
 * its own IdP (SAML_IDPS_FILE); a tenant without one uses the deployment's.
 */
export class SamlService {
  /** Assertion ids already used, so a captured response cannot be posted twice. */
  private readonly seen = new Map<string, number>();

  constructor(
    readonly config: SamlConfig,
    private readonly sealer: Sealer,
    private readonly now: () => number = Date.now,
  ) {}

  /** The IdP for a tenant (undefined: the deployment's), or none. */
  idpFor(tenant: string | undefined): { idp: SamlIdpConfig; key: string } | undefined {
    if (tenant && this.config.tenantIdps[tenant]) return { idp: this.config.tenantIdps[tenant], key: tenant };
    return this.config.defaultIdp ? { idp: this.config.defaultIdp, key: "" } : undefined;
  }

  private saml(idp: SamlIdpConfig, requestId?: string, cookieRequestId?: string): SAML {
    const options: NodeSamlConfig = {
      issuer: this.config.spEntityId,
      callbackUrl: this.config.acsUrl,
      entryPoint: idp.ssoUrl,
      idpCert: idp.certs,
      ...(idp.entityId ? { idpIssuer: idp.entityId } : {}),
      audience: this.config.spEntityId,
      wantAssertionsSigned: true,
      // Entra and ADFS sign the assertion, Okta can sign either: the assertion is what must be signed.
      wantAuthnResponseSigned: false,
      acceptedClockSkewMs: this.config.clockSkewSeconds * 1000,
      maxAssertionAgeMs: STATE_TTL_MS,
      validateInResponseTo: ValidateInResponseTo.always,
      requestIdExpirationPeriodMs: STATE_TTL_MS,
      cacheProvider: cookieCache(cookieRequestId, this.now),
      identifierFormat: "urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress",
      // The IdP decides how to authenticate (its MFA policy); we read what it did.
      disableRequestedAuthnContext: true,
      ...(requestId ? { generateUniqueId: () => requestId } : {}),
      ...(this.config.spKey ? { privateKey: this.config.spKey, signatureAlgorithm: "sha256" as const } : {}),
      ...(this.config.spCert ? { publicCert: this.config.spCert } : {}),
    };
    return new SAML(options);
  }

  /** Our SP metadata, to register at the IdP. */
  metadata(tenant: string | undefined): string {
    const chosen = this.idpFor(tenant) ?? (Object.values(this.config.tenantIdps)[0] ? { idp: Object.values(this.config.tenantIdps)[0]!, key: "" } : undefined);
    if (!chosen) throw new AppError("not_found", "SAML sign-in is not set up here.");
    return this.saml(chosen.idp).generateServiceProviderMetadata(null, this.config.spCert ?? null);
  }

  /** Where to send the browser, and the sealed cookie that must come back with the response. */
  async start(tenant: string | undefined, returnTo: string | undefined): Promise<{ url: string; cookie: string }> {
    const chosen = this.idpFor(tenant);
    if (!chosen) throw new AppError("not_found", "SAML sign-in is not set up for this site.");
    const pending: PendingLogin = {
      requestId: `_${randomBytes(20).toString("hex")}`,
      tenant: chosen.key,
      returnTo: safeReturnTo(returnTo),
      expiresAt: this.now() + STATE_TTL_MS,
    };
    const url = await this.saml(chosen.idp, pending.requestId).getAuthorizeUrlAsync("", undefined, {});
    const cookie = this.sealer.seal(JSON.stringify(pending), STATE_BINDING).toString("base64url");
    return { url, cookie };
  }

  /** Validates the posted response and reads who signed in. */
  async finish(body: Record<string, string>, cookie: string | undefined): Promise<{ identity: SsoIdentity; returnTo: string; tenant: string }> {
    const pending = this.openState(cookie);
    if (!pending) throw new AppError("unauthorized", "The sign-in took too long or was started elsewhere. Try again.");
    const idp = pending.tenant ? this.config.tenantIdps[pending.tenant] : this.config.defaultIdp;
    if (!idp || typeof body["SAMLResponse"] !== "string") throw new AppError("unauthorized", "The sign-in provider sent no SAML response.");

    let profile: Profile | null;
    try {
      ({ profile } = await this.saml(idp, undefined, pending.requestId).validatePostResponseAsync({ SAMLResponse: body["SAMLResponse"] }));
    } catch (error) {
      throw new AppError("unauthorized", "The sign-in could not be completed. Try again.", { cause: error });
    }
    if (!profile) throw new AppError("unauthorized", "The sign-in provider sent no assertion.");

    const assertionXml = profile.getAssertionXml?.() ?? "";
    const assertionId = /<(?:\w+:)?Assertion\b[^>]*\bID="([^"]+)"/.exec(assertionXml)?.[1];
    this.prune();
    if (assertionId) {
      if (this.seen.has(assertionId)) throw new AppError("unauthorized", "This sign-in response was already used. Sign in again.");
      this.seen.set(assertionId, this.now() + STATE_TTL_MS);
    }
    return { identity: this.identity(profile, idp, assertionXml), returnTo: pending.returnTo, tenant: pending.tenant };
  }

  private prune(): void {
    const now = this.now();
    for (const [id, until] of this.seen) if (until < now) this.seen.delete(id);
  }

  private openState(cookie: string | undefined): PendingLogin | undefined {
    if (!cookie) return undefined;
    const json = this.sealer.open(Buffer.from(cookie, "base64url"), STATE_BINDING);
    if (!json) return undefined;
    const pending = JSON.parse(json) as PendingLogin;
    return pending.expiresAt > this.now() ? pending : undefined;
  }

  /** The email address (attributes in order, then the NameID) and the MFA evidence. */
  identity(profile: Profile, idp: SamlIdpConfig, assertionXml: string): SsoIdentity {
    const isEmail = (v: unknown): v is string => typeof v === "string" && /^[^\s@]+@[^\s@]+$/.test(v.trim());
    let email = "";
    for (const name of idp.emailAttributes) {
      const raw = profile[name];
      const v = Array.isArray(raw) ? raw[0] : raw;
      if (isEmail(v)) {
        email = v.trim();
        break;
      }
    }
    if (!email && isEmail(profile.nameID)) email = profile.nameID.trim();
    if (!email) throw new AppError("forbidden", "The sign-in provider did not give an email address for this account.");
    const contexts = [...assertionXml.matchAll(/<(?:\w+:)?AuthnContextClassRef>\s*([^<\s]+)\s*</g)].map((m) => m[1]!);
    const amr = Array.isArray(profile["http://schemas.microsoft.com/claims/authnmethodsreferences"])
      ? (profile["http://schemas.microsoft.com/claims/authnmethodsreferences"] as unknown[]).map(String)
      : typeof profile["http://schemas.microsoft.com/claims/authnmethodsreferences"] === "string"
        ? [String(profile["http://schemas.microsoft.com/claims/authnmethodsreferences"])]
        : [];
    const methods = [...contexts, ...amr];
    return {
      email,
      subject: profile.nameID,
      amr: methods.map((m) => m.toLowerCase()),
      mfa: methods.some((m) => this.config.mfaContexts.includes(m)),
    };
  }

  /** The frontend address to land on, with an error when sign-in failed. */
  landing(returnTo: string, error?: string): string {
    const base = this.config.appUrl === "/" ? "" : this.config.appUrl;
    if (!error) return `${base}${returnTo}`;
    return `${base}/login?sso_error=${encodeURIComponent(error)}`;
  }
}
