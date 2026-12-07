/**
 * Settings for the security features added for SEC-09, SEC-13, SEC-15 and
 * AI-10: the audit trail key, the upload policy, SAML sign-in and the AI
 * deadline. Kept apart from env.ts, which reads them through securityPart().
 */
import { readFileSync } from "node:fs";

export interface AuditTrailConfig {
  /** AUDIT_TRAIL_KEY: makes the chain's hashes HMACs (at least 32 characters). */
  key?: string;
}

export interface UploadPolicyConfig {
  /** File extensions accepted, lower case, without the dot. */
  allowedExtensions: string[];
  /** `clamav`: every upload goes to clamd before it is stored. */
  scan: "off" | "clamav";
  clamav: { host: string; port: number; timeoutMs: number };
  /** When the scanner cannot be reached: `refuse` the upload (default) or `allow` it unscanned. */
  onScanError: "refuse" | "allow";
}

/** One SAML identity provider. */
export interface SamlIdpConfig {
  /** Where the browser is sent to sign in (the IdP's SingleSignOnService, HTTP-Redirect). */
  ssoUrl: string;
  /** The IdP's signing certificate(s), PEM or bare base64. */
  certs: string[];
  /** The IdP's entity id, checked against the response's Issuer. */
  entityId?: string;
  /** Attributes tried in order for the user's email address; the NameID last. */
  emailAttributes: string[];
  label: string;
}

export interface SamlConfig {
  /** Our entity id (the SP), as registered at the IdP. */
  spEntityId: string;
  /** Our Assertion Consumer Service: <public address>/api/auth/saml/acs */
  acsUrl: string;
  /** The IdP for the deployment (and any tenant without one of its own). */
  defaultIdp?: SamlIdpConfig;
  /** Per-tenant IdPs, by tenant id (SAML_IDPS_FILE). */
  tenantIdps: Record<string, SamlIdpConfig>;
  /** AuthnContextClassRef values that count as multi-factor. */
  mfaContexts: string[];
  /** Optional key and certificate to sign our AuthnRequests and publish in the metadata. */
  spKey?: string;
  spCert?: string;
  /** Where the browser lands afterwards (the frontend). */
  appUrl: string;
  /** Seconds of clock difference tolerated on the assertion's conditions. */
  clockSkewSeconds: number;
}

export interface SecurityConfig {
  auditTrail?: AuditTrailConfig;
  uploads?: UploadPolicyConfig;
  saml?: SamlConfig;
  /** RCA_AI_TIMEOUT_MS: the longest an AI draft may take before it is abandoned. */
  aiTimeoutMs?: number;
}

/**
 * Common business files. Executables, scripts, installers, HTML and other
 * active content are left out on purpose; UPLOAD_ALLOWED_TYPES replaces the list.
 */
export const DEFAULT_UPLOAD_EXTENSIONS = [
  "pdf", "txt", "log", "csv", "json", "md", "rtf",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "vsdx",
  "png", "jpg", "jpeg", "gif", "bmp", "webp", "tif", "tiff", "heic",
  "zip", "7z", "gz", "tgz",
  "eml", "msg",
  "mp4", "mov", "mp3", "wav",
];

export const DEFAULT_SAML_EMAIL_ATTRIBUTES = [
  "email",
  "mail",
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress",
  "urn:oid:0.9.2342.19200300.100.1.3",
  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn",
];

/** Entra ID, ADFS and Okta values for a sign-in that used a second factor. */
export const DEFAULT_SAML_MFA_CONTEXTS = [
  "http://schemas.microsoft.com/claims/multipleauthn",
  "urn:oasis:names:tc:SAML:2.0:ac:classes:MobileTwoFactorContract",
  "urn:oasis:names:tc:SAML:2.0:ac:classes:TimeSyncToken",
  "urn:okta:saml:2.0:ac:classes:mfa",
  "http://schemas.microsoft.com/ws/2012/12/authmethod/otp",
];

type Env = Record<string, string | undefined>;

const list = (raw: string) => raw.split(",").map((part) => part.trim()).filter(Boolean);

function value(env: Env, name: string, fallback = ""): string {
  const v = env[name];
  return v === undefined || v.trim() === "" ? fallback : v.trim();
}

function int(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = value(env, name);
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

function oneOf<T extends string>(env: Env, name: string, fallback: T, allowed: readonly T[]): T {
  const v = value(env, name, fallback).toLowerCase() as T;
  if (!allowed.includes(v)) throw new Error(`${name} must be one of ${allowed.join(", ")}, not "${v}".`);
  return v;
}

/** A PEM value given inline (\n escapes allowed) or as a path to a file. */
function pem(raw: string): string {
  const text = raw.startsWith("-----") || /^[A-Za-z0-9+/=\s]+$/.test(raw) ? raw : readFileSync(raw, "utf8");
  return text.replace(/\\n/g, "\n").trim();
}

function auditTrail(env: Env): AuditTrailConfig | undefined {
  const key = value(env, "AUDIT_TRAIL_KEY");
  if (!key) return undefined;
  if (key.length < 32) throw new Error("AUDIT_TRAIL_KEY must be at least 32 characters; generate one with `openssl rand -base64 48`.");
  return { key };
}

export function uploadPolicy(env: Env): UploadPolicyConfig {
  const allowed = value(env, "UPLOAD_ALLOWED_TYPES");
  return {
    allowedExtensions: (allowed ? list(allowed) : DEFAULT_UPLOAD_EXTENSIONS).map((e) => e.replace(/^\./, "").toLowerCase()),
    scan: oneOf(env, "UPLOAD_SCAN", "off", ["off", "clamav"] as const),
    clamav: {
      host: value(env, "CLAMAV_HOST", "clamav"),
      port: int(env, "CLAMAV_PORT", 3310, 1, 65_535),
      timeoutMs: int(env, "CLAMAV_TIMEOUT_MS", 30_000, 100, 600_000),
    },
    onScanError: oneOf(env, "UPLOAD_SCAN_ON_ERROR", "refuse", ["refuse", "allow"] as const),
  };
}

function idp(raw: Record<string, unknown>, where: string, fallbackLabel: string): SamlIdpConfig {
  const ssoUrl = String(raw["ssoUrl"] ?? "");
  if (!/^https?:\/\//.test(ssoUrl)) throw new Error(`${where}: ssoUrl must be the IdP's https:// sign-in address.`);
  const certs = (Array.isArray(raw["certs"]) ? raw["certs"] : [raw["cert"]]).filter((c): c is string => typeof c === "string" && c.trim() !== "").map(pem);
  if (!certs.length) throw new Error(`${where}: the IdP's signing certificate (cert) is required; unsigned assertions are never accepted.`);
  const attrs = Array.isArray(raw["emailAttributes"]) ? raw["emailAttributes"].map(String) : DEFAULT_SAML_EMAIL_ATTRIBUTES;
  return {
    ssoUrl,
    certs,
    ...(typeof raw["entityId"] === "string" && raw["entityId"] ? { entityId: raw["entityId"] } : {}),
    emailAttributes: attrs,
    label: typeof raw["label"] === "string" && raw["label"] ? raw["label"] : fallbackLabel,
  };
}

export function samlConfig(env: Env, appUrl: string): SamlConfig | undefined {
  if (value(env, "SAML", "off").toLowerCase() !== "on") return undefined;
  const acsUrl = value(env, "SAML_ACS_URL");
  if (!/^https?:\/\/[^/]+(\/.*)?\/api\/auth\/saml\/acs$/.test(acsUrl)) {
    throw new Error("SAML_ACS_URL must be the BFF's assertion consumer service: <public address>/api/auth/saml/acs.");
  }
  const label = value(env, "SAML_LABEL", "Sign in with your organisation");
  const defaultIdp = value(env, "SAML_IDP_SSO_URL")
    ? idp(
        {
          ssoUrl: value(env, "SAML_IDP_SSO_URL"),
          // Two certificates during a rotation: separated by "||".
          certs: value(env, "SAML_IDP_CERT").split("||").map((c) => c.trim()).filter(Boolean),
          entityId: value(env, "SAML_IDP_ENTITY_ID"),
          ...(value(env, "SAML_EMAIL_ATTRIBUTES") ? { emailAttributes: list(value(env, "SAML_EMAIL_ATTRIBUTES")) } : {}),
          label,
        },
        "SAML_IDP_*",
        label,
      )
    : undefined;
  const tenantIdps: Record<string, SamlIdpConfig> = {};
  const file = value(env, "SAML_IDPS_FILE");
  if (file) {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Record<string, Record<string, unknown>>;
    for (const [tenant, raw] of Object.entries(parsed)) tenantIdps[tenant] = idp(raw, `SAML_IDPS_FILE (${tenant})`, label);
  }
  if (!defaultIdp && !Object.keys(tenantIdps).length) throw new Error("SAML=on needs SAML_IDP_SSO_URL and SAML_IDP_CERT, or SAML_IDPS_FILE.");
  const spKey = value(env, "SAML_SP_KEY");
  const spCert = value(env, "SAML_SP_CERT");
  return {
    spEntityId: value(env, "SAML_SP_ENTITY_ID", acsUrl.replace(/\/acs$/, "/metadata")),
    acsUrl,
    ...(defaultIdp ? { defaultIdp } : {}),
    tenantIdps,
    mfaContexts: value(env, "SAML_MFA_CONTEXTS") ? list(value(env, "SAML_MFA_CONTEXTS")) : DEFAULT_SAML_MFA_CONTEXTS,
    ...(spKey ? { spKey: pem(spKey) } : {}),
    ...(spCert ? { spCert: pem(spCert) } : {}),
    appUrl: value(env, "SAML_APP_URL", appUrl).replace(/\/+$/, "") || "/",
    clockSkewSeconds: int(env, "SAML_CLOCK_SKEW_SECONDS", 120, 0, 600),
  };
}

export function securityPart(env: Env, appUrl: string): SecurityConfig {
  const trail = auditTrail(env);
  const saml = samlConfig(env, appUrl);
  return {
    ...(trail ? { auditTrail: trail } : {}),
    uploads: uploadPolicy(env),
    ...(saml ? { saml } : {}),
    aiTimeoutMs: int(env, "RCA_AI_TIMEOUT_MS", 120_000, 1_000, 900_000),
  };
}
