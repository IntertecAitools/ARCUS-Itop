import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_ITOP_TIMEZONE } from "../shared/itop-time.js";
import type { TenancyConfig } from "../platform/tenancy/resolve.js";
import { DEFAULT_AI_BUDGET, type AiBudgetConfig } from "../platform/ai-budget/ai-budget.js";
import { parseTenantLimits, type TenantLimitsConfig } from "../platform/tenancy/tenant-limits.js";
import { retentionPolicyFromEnv, type RetentionPolicy } from "../platform/data-rights/retention.js";
import { productConfigFromEnv, type ProductConfig } from "./product-env.js";
import { siemConfigFromEnv, type SiemConfig } from "../platform/siem/siem.config.js";
import { securityPart, type SecurityConfig } from "./security-env.js";
import type { TracingConfig } from "../core/tracing.js";
import { statusFile } from "../platform/status/status.config.js";
import type { MailRelayConfig } from "../platform/auth/mail-relay.js";

/**
 * Relative paths in .env resolve against the package root (the directory
 * holding package.json), which is two levels up from `src/config/`.
 */
export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Minimal .env loader. Deliberately dependency-free: the only consumer is this
 * file, and dotenv's extra features (expansion, multiline) are not used here.
 * Real environment variables always win over the file.
 */
function loadDotEnv(path: string): void {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return; // absent .env is fine -- the environment may supply everything
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key === "" || key in process.env) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value.trim() === "") {
    throw new Error(
      `Missing required environment variable ${name}. Copy .env.example to .env and fill it in.`,
    );
  }
  return value.trim();
}

function optional(name: string, fallback: string): string {
  const value = process.env[name];
  return value === undefined || value.trim() === "" ? fallback : value.trim();
}

function integer(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const parsed = Number(raw.trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}, got "${raw}".`);
  }
  return parsed;
}

/** REST dialects this iTop build accepts (CoreServices::ListOperations). */
export const SUPPORTED_REST_VERSIONS = ["1.0", "1.1", "1.2", "1.3", "1.4"] as const;

export interface Config extends SecurityConfig {
  itop: {
    /** Fully-qualified rest.php endpoint. */
    endpoint: string;
    baseUrl: string;
    user: string;
    password: string;
    version: string;
    timeoutMs: number;
    retries: number;
    /**
     * Most iTop calls in flight at once (ITOP_MAX_CONCURRENCY); the rest wait
     * in the BFF (itop/call-gate.ts). 0 or absent: no cap.
     */
    maxConcurrency?: number;
    /**
     * Lanes (itop/lanes.ts). reportingBaseUrl: a second engine for dashboards
     * and exports, pointed at the database's read replica
     * (ITOP_REPORTING_BASE_URL); only reads go there. The caps are each
     * lane's own (ITOP_REPORTING_MAX_CONCURRENCY,
     * ITOP_BACKGROUND_MAX_CONCURRENCY); 0 or absent: no cap.
     */
    reportingBaseUrl?: string;
    reportingMaxConcurrency?: number;
    backgroundMaxConcurrency?: number;
    defaultComment: string;
    /**
     * iTop's `timezone` (config-itop.php). iTop writes datetimes as wall-clock
     * text in it, with no offset; this is how they become exact instants.
     */
    timezone: string;
    /**
     * The request header iTop's "external" login reads (ext_auth_variable),
     * e.g. X-Arcus-Remote-User. Staff who signed in with single sign-on have
     * no iTop password, so their calls carry their login in it instead. Unset:
     * staff cannot use single sign-on.
     */
    externalAuthHeader?: string;
  };
  server: {
    host: string;
    port: number;
    logLevel: string;
    /**
     * Read the client address from X-Forwarded-For. On only behind a reverse
     * proxy you control, or a client could pick its own address. `true`
     * trusts every hop (the left-most address wins), a number trusts that
     * many hops in front of the BFF, a list trusts those proxy addresses or
     * CIDR ranges. Fastify's `trustProxy`, as is.
     */
    trustProxy: boolean | number | string[];
  };
  corsOrigins: string[] | "*";
  schemaPath: string;
  /** iTop's navigation tree, from cmdb-schema/extract-navigation.py. */
  navigationPath: string;
  /** iTop's dashboard definitions, from cmdb-schema/extract-dashboards.py. */
  dashboardsPath: string;
  lookupCacheTtlMs: number;
  /** PUBLIC_NAME: what messages call the system of record ("Servicedesk"). */
  publicName?: string;
  /**
   * The frontend's public address, e.g. https://helpdesk.example.com. Links
   * in emails (password resets, notifications) point here, never at iTop.
   */
  appBaseUrl?: string;
  /**
   * Sender of iTop's notification emails, from NOTIFICATION_FROM or else
   * MAIL_FROM ("Label <address>" or a bare address). Absent when neither is set.
   */
  notificationSender?: { address: string; label: string };
  /** BASELINE_ON_START=on: apply the out-of-the-box configuration at start (idempotent; FUN-04). */
  baselineOnStart?: boolean;
  /** Pins the organisation new records belong to. Optional. */
  defaultOrgId?: string;
  /** Several customers on one platform (platform/tenancy). Off when absent. */
  tenancy?: TenancyConfig;
  /**
   * SELF_REGISTRATION=on: end users at an email domain a tenant claims can
   * create their own portal account (proved by the mailed link), and an
   * unknown single sign-on address at such a domain gets one.
   */
  selfRegistration?: boolean;
  /** The engine's own emails, taken over SMTP and sent by the BFF (platform/auth/mail-relay.ts). Off when absent. */
  mailRelay?: MailRelayConfig;
  /** Email-to-ticket from a support mailbox (modules/mail-intake). Off when absent. */
  mailIntake?: MailIntakeConfig;
  /**
   * Event intake from monitoring (platform/events, ARC-17): on when
   * EVENTS_TOKEN is set. `worker` off on BFF pods that should only accept.
   */
  events?: EventsEnvConfig;
  /**
   * How often resolved tickets are checked for closing by themselves
   * (modules/auto-close), from AUTO_CLOSE_CHECK_MINUTES. 0 or absent: never.
   */
  autoCloseIntervalMs?: number;
  /**
   * Scheduled report emails (modules/reports). REPORT_SCHEDULES=on|off|auto
   * (auto, the default: on when SMTP_HOST is set); REPORT_SCHEDULES_CHECK_MINUTES
   * how often due schedules are looked for; REPORT_TIMEZONE the zone new
   * schedules default to (iTop's zone when unset). Absent in tests: off.
   */
  reportSchedules?: { enabled: boolean; checkIntervalMs: number; timeZone: string };
  /** Root-cause help on problems (modules/problems). Defaults apply when absent. */
  rca?: RcaConfig;
  /** Token budgets and cost alerts for the AI features (platform/ai-budget). Defaults apply when absent. */
  aiBudget?: AiBudgetConfig;
  /** Per-tenant request budget and storage quota (platform/tenancy/tenant-limits.ts). No limits when absent. */
  tenantLimits?: TenantLimitsConfig;
  /**
   * Where rate limits count (core/rate-limiter.ts): "shared" (the BFF
   * database, the same counts on every instance; the default with
   * SESSION_STORE=mysql) or "memory" (per instance). RATE_LIMIT_STORE.
   */
  rateLimitStore?: "shared" | "memory";
  /** Where self-service export archives are written (DATA_EXPORT_DIR); shared storage with several instances. */
  dataExportDir?: string;
  /** MAIL_OUTBOX=off sends email directly, without the retry queue. On when absent. */
  mailOutbox?: boolean;
  /** Retention per record type (RETENTION_*); defaults when absent. docs/operations/data-retention.md */
  retention?: RetentionPolicy;
  /** The licence module (platform/licensing). Absent: LICENSING=off, not loaded. */
  licensing?: LicensingConfig;
  /** Feature flags, field encryption, orders, evaluations, AI notices (config/product-env.ts). Defaults when absent. */
  product?: ProductConfig;
  /** Security events to SIEMs by syslog (platform/siem). Absent: SIEM_EXPORT=off, the default. */
  siem?: SiemConfig;
  /** OpenTelemetry tracing (OPS-01): TRACING=on and a collector address. Absent: off. */
  tracing?: TracingConfig;
  /** The customer status page's incidents and maintenance file (platform/status), STATUS_FILE. */
  statusFile?: string;
  /** Public API, webhooks and Microsoft Teams (platform/integrations). Off when absent. */
  integrations?: IntegrationsConfig;
  auth: {
    /**
     * When true (the default) every /api route except sign-in needs a session,
     * and iTop calls for staff are made with the signed-in user's own account.
     * Off only for tests and local experiments.
     */
    required: boolean;
    /** Idle time after which a session ends. */
    sessionIdleMs: number;
    /** Longest a session may live, active or not. */
    sessionMaxMs: number;
    /** Send the session cookie with `Secure`; must be on behind HTTPS. */
    cookieSecure: boolean;
    /**
     * Where sessions live. `memory` (the default) loses them on restart and
     * allows one BFF instance; `mysql` keeps them, encrypted, in a table every
     * instance shares.
     */
    sessionStore: SessionStoreConfig;
    /** "Forgot password" by email; absent when no SMTP server is configured. */
    passwordReset?: PasswordResetConfig;
    /**
     * SESSION_SECRET, when set: seals authenticator secrets and the single
     * sign-on state cookie. Without it a random key per process is used.
     */
    secret?: string;
    /** MFA, single sign-on and break-glass rules. Absent: password only, no MFA. */
    signIn?: SignInPolicy;
  };
}

/**
 * The integration layer (platform/integrations): the public REST API with
 * OAuth 2.0 client credentials, outbound webhooks, and Microsoft Teams.
 * docs/api/README.md.
 */
export interface IntegrationsConfig {
  /** PUBLIC_API=on: /api/public/v1 and the token endpoint answer. */
  publicApi: boolean;
  /** PUBLIC_API_TOKEN_TTL_SECONDS: how long an access token lives (default 3600). */
  tokenTtlSeconds: number;
  /** PUBLIC_API_RATE_LIMIT: requests per minute a new client gets (default 600). */
  defaultRateLimitPerMinute: number;
  webhooks: {
    /** WEBHOOKS_ALLOW_HTTP=on: plain-http endpoints (development only). */
    allowHttp: boolean;
    /** WEBHOOKS_ALLOW_PRIVATE=on: endpoints on private or loopback addresses (development only). */
    allowPrivateNetworks: boolean;
    /** WEBHOOKS_POLL_SECONDS: how often due retries are sent (0: only when an event is queued). */
    pollIntervalMs: number;
  };
  /** TEAMS=on with an app id and password. Absent: no Teams bot. */
  teams?: TeamsConfig;
}

/** The Teams bot's Azure app registration (docs/api/teams.md). */
export interface TeamsConfig {
  /** TEAMS_APP_ID: the bot's Microsoft App ID (client id of the app registration). */
  appId: string;
  /** TEAMS_APP_PASSWORD: a client secret of that app registration. */
  appPassword: string;
  /** TEAMS_APP_TENANT_ID: the Entra tenant of a single-tenant bot; "botframework.com" for multi-tenant. */
  appTenantId: string;
  /** TEAMS_SERVICE_URL_HOSTS: hosts the bot may answer to (Bot Connector service URLs). */
  serviceUrlHosts: string[];
}

export interface SignInPolicy {
  /**
   * Who must give an authenticator code after a password sign-in: `staff`
   * (agents and administrators), `admin` (administrators only) or `off`.
   * Break-glass accounts always must. An account that has enrolled is always asked.
   */
  mfaRequired: "staff" | "admin" | "off";
  /** The name authenticator apps show next to the code. */
  totpIssuer: string;
  /**
   * Who may sign in with a password: `all`, `portal` (end users and
   * break-glass accounts; staff use single sign-on) or `break-glass` (only
   * break-glass accounts; everyone else uses single sign-on).
   */
  passwordSignIn: "all" | "portal" | "break-glass";
  /** iTop logins of the break-glass accounts, lower case. */
  breakGlassLogins: string[];
  sso?: SsoConfig;
}

/** OpenID Connect single sign-on (Authorization Code + PKCE), e.g. Microsoft Entra ID. */
export interface SsoConfig {
  /** e.g. https://login.microsoftonline.com/<tenant-id>/v2.0 */
  issuer: string;
  clientId: string;
  /** Absent for a public client (PKCE only). */
  clientSecret?: string;
  /** The BFF's callback, as registered at the IdP: <public address>/api/auth/sso/callback */
  redirectUri: string;
  scopes: string;
  /** Claims tried in order for the user's email address. */
  emailClaims: string[];
  /** The button text, e.g. "Sign in with Microsoft". */
  label: string;
  /**
   * For staff signing in this way: `idp-or-totp` trusts the IdP's `amr` claim
   * when it shows MFA and otherwise asks for our authenticator code; `idp`
   * refuses sign-in unless `amr` shows MFA; `off` asks for nothing (the IdP
   * enforces MFA by its own policy).
   */
  mfa: "idp-or-totp" | "idp" | "off";
  /** `amr` values that count as MFA (RFC 8176). */
  mfaAmr: string[];
  /** Where the browser goes after signing in (the frontend); errors add ?sso_error=. */
  appUrl: string;
  /** Allow an http:// issuer: only for a local test IdP. */
  allowHttp: boolean;
}

/**
 * The support mailbox read by the mail-intake poller. `imap` is the real
 * mailbox (Microsoft 365 or any IMAP server); `mailpit` reads the local test
 * mailbox's API and exists only for development and the e2e script.
 */
export interface EventsEnvConfig {
  token: string;
  queueMax: number;
  batchSize: number;
  intervalMs: number;
  correlationWindowMs: number;
  worker: boolean;
  concurrency: number;
}

function eventsConfig(): EventsEnvConfig | undefined {
  const token = optional("EVENTS_TOKEN", "");
  if (!token) return undefined;
  if (token.length < 24) throw new Error("EVENTS_TOKEN must be at least 24 characters.");
  return {
    token,
    queueMax: integer("EVENTS_QUEUE_MAX", 50_000, 100, 10_000_000),
    batchSize: integer("EVENTS_BATCH", 500, 1, 5_000),
    intervalMs: integer("EVENTS_INTERVAL_MS", 2_000, 100, 600_000),
    correlationWindowMs: integer("EVENTS_CORRELATION_MINUTES", 15, 0, 1_440) * 60_000,
    worker: optional("EVENTS_WORKER", "on").toLowerCase() !== "off",
    concurrency: integer("EVENTS_WORKER_CONCURRENCY", 2, 1, 32),
  };
}

export interface MailIntakeConfig {
  source: "imap" | "mailpit" | "graph";
  /** The mailbox's address. Mail from it (or MAIL_FROM) is never turned into a ticket. */
  address: string;
  intervalMs: number;
  /** Mail from an address no Person has: make a ticket anyway, or leave it. */
  unknownSenders: "create" | "ignore";
  /** Organisation of tickets from unknown senders; else the default organisation. */
  orgId?: string;
  /** Answer each new ticket with its ref, so replies thread back to it. */
  acknowledge: boolean;
  /** What a new email becomes. Default "incident"; a request needs a known sender. */
  newTicket?: "incident" | "request";
  /** A known sender's reply to a resolved ticket reopens it. Default true. */
  reopenOnReply?: boolean;
  /** Most messages one run reads. */
  batchSize: number;
  mailpit?: { url: string };
  imap?: {
    host: string;
    port: number;
    secure: boolean;
    user: string;
    /** Basic auth. Absent when OAuth is used. */
    password?: string;
    /** Microsoft 365: app-only OAuth 2.0 (client credentials) instead of a password. */
    oauth?: { tenantId: string; clientId: string; clientSecret: string; scope: string };
    mailbox: string;
    /** Move processed messages here; else they are only marked read. */
    processedFolder?: string;
  };
  /** Microsoft Graph: unread mail in the mailbox's Inbox (or `folder`), marked read when processed. */
  graph?: GraphCredentials & {
    mailbox: string;
    /** Display name of the only folder to read, for two installations sharing one mailbox. Absent: the Inbox. */
    folder?: string;
  };
}

/** Microsoft 365 app-only OAuth 2.0 (client credentials) for Graph mail (MAIL_GRAPH_*). */
export interface GraphCredentials {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}

export interface PasswordResetConfig {
  /** The names and mark at the top of every email (APP_NAME, PLATFORM_NAME, BRAND_MARK, as on the web container). */
  brand?: { name: string; platform: string; mark: "intertec" | "iraops" };
  /** Outbound path: SMTP (default) or Microsoft Graph sendMail (MAIL_OUTBOUND=graph). */
  transport?: "smtp" | "graph";
  /** Graph sendMail as `sender`; set when transport is graph. */
  graph?: GraphCredentials & { sender: string };
  /** Absent when transport is graph. */
  smtp?: {
    host: string;
    port: number;
    secure: boolean;
    /** Refuse to send unless the connection is encrypted. Off only for a local test mailbox. */
    requireTls: boolean;
    user?: string;
    password?: string;
  };
  /** The From address on reset emails. */
  from: string;
  /** The frontend's public address; reset links point at `<appBaseUrl>/reset-password`. */
  appBaseUrl: string;
  /** How long a reset link works. */
  tokenTtlMs: number;
}

/** TRUST_PROXY: true/false, a hop count, or a comma-separated list of addresses / CIDRs. */
export function trustProxy(raw: string): boolean | number | string[] {
  const value = raw.trim().toLowerCase();
  if (value === "" || value === "false") return false;
  if (value === "true") return true;
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    if (hops < 1 || hops > 10) throw new Error(`TRUST_PROXY as a hop count must be 1 to 10, got "${raw}".`);
    return hops;
  }
  const list = value.split(",").map((part) => part.trim()).filter(Boolean);
  if (!list.every((part) => /^[0-9a-f.:]+(\/\d{1,3})?$/.test(part))) {
    throw new Error(`TRUST_PROXY must be true, false, a hop count or a list of addresses/CIDRs, got "${raw}".`);
  }
  return list;
}

function reportSchedulesConfig(): { enabled: boolean; checkIntervalMs: number; timeZone: string } {
  const mode = optional("REPORT_SCHEDULES", "auto").toLowerCase();
  if (!["on", "off", "auto"].includes(mode)) {
    throw new Error(`REPORT_SCHEDULES must be "on", "off" or "auto", not "${mode}".`);
  }
  const timeZone = optional("REPORT_TIMEZONE", "") || itopTimezone();
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
  } catch {
    throw new Error(`REPORT_TIMEZONE is not a time zone: "${timeZone}".`);
  }
  return {
    enabled: mode === "on" || (mode === "auto" && optional("SMTP_HOST", "") !== ""),
    checkIntervalMs: integer("REPORT_SCHEDULES_CHECK_MINUTES", 5, 1, 1_440) * 60_000,
    timeZone,
  };
}

function itopTimezone(): string {
  const zone = optional("ITOP_TIMEZONE", DEFAULT_ITOP_TIMEZONE);
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
  } catch {
    throw new Error(`ITOP_TIMEZONE "${zone}" is not a time zone (e.g. Europe/Paris, Asia/Kolkata).`);
  }
  return zone;
}

function appBaseUrl(): string | undefined {
  const value = optional("APP_BASE_URL", "").replace(/\/+$/, "");
  if (!value) return undefined;
  if (!/^https?:\/\//.test(value)) {
    throw new Error("APP_BASE_URL must start with http:// or https://.");
  }
  return value;
}

/** "Intertec Helpdesk <helpdesk@x.com>" or "helpdesk@x.com" to address and label. */
export function parseMailbox(value: string): { address: string; label: string } | undefined {
  const named = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(value);
  const address = (named?.[2] ?? value).trim();
  if (!/^[^\s@]+@[^\s@]+$/.test(address)) return undefined;
  return { address, label: named ? named[1]!.trim() : "" };
}

function notificationSender(): { address: string; label: string } | undefined {
  const raw = optional("NOTIFICATION_FROM", "") || optional("MAIL_FROM", "");
  if (!raw) return undefined;
  const parsed = parseMailbox(raw);
  if (!parsed) throw new Error(`NOTIFICATION_FROM / MAIL_FROM is not an email address: "${raw}".`);
  return parsed;
}

function tenancyConfig(sessionStore: SessionStoreConfig): TenancyConfig {
  const mode = optional("TENANCY", "off").toLowerCase();
  if (mode !== "on" && mode !== "off") throw new Error(`TENANCY must be "on" or "off", not "${mode}".`);
  const file = optional("TENANTS_FILE", "");
  if (mode === "on" && !file && sessionStore.kind !== "mysql") {
    throw new Error("TENANCY=on keeps tenants in the BFF database: set SESSION_STORE=mysql, or TENANTS_FILE.");
  }
  return {
    enabled: mode === "on",
    platformLogins: optional("PLATFORM_LOGINS", "")
      .split(",")
      .map((l) => l.trim())
      .filter(Boolean),
    ...(file ? { tenantsFile: resolve(PACKAGE_ROOT, file) } : {}),
    staffAccess: {
      mode: oneOf("STAFF_ACCESS", "open", ["open", "jit"]),
      maxHours: integer("STAFF_ACCESS_MAX_HOURS", 8, 1, 72),
    },
  };
}

/**
 * AI token budgets, per tenant. AI_BUDGET_TENANTS overrides the monthly
 * allowance per tenant: "acme=5000000,globex=0" (0 turns AI off for one).
 */
export function aiBudgetConfig(): AiBudgetConfig {
  const tenantMonthlyTokens: Record<string, number> = {};
  for (const entry of list(optional("AI_BUDGET_TENANTS", ""))) {
    const [tenant, value] = entry.split("=").map((part) => part.trim());
    const tokens = Number(value);
    if (!tenant || !Number.isInteger(tokens) || tokens < 0) {
      throw new Error(`AI_BUDGET_TENANTS entries must be tenant=tokens, not "${entry}".`);
    }
    tenantMonthlyTokens[tenant] = tokens;
  }
  const alertPercents = list(optional("AI_BUDGET_ALERT_PERCENT", "80,100"))
    .map(Number)
    .sort((a, b) => a - b);
  if (alertPercents.some((p) => !Number.isInteger(p) || p < 1 || p > 1000)) {
    throw new Error("AI_BUDGET_ALERT_PERCENT must be a list of whole percentages, e.g. 80,100.");
  }
  const price = (name: string, fallback: number) => {
    const value = Number(optional(name, String(fallback)));
    if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a price in USD per million tokens.`);
    return value;
  };
  return {
    monthlyTokens: integer("AI_BUDGET_MONTHLY_TOKENS", DEFAULT_AI_BUDGET.monthlyTokens, 0, 10_000_000_000),
    dailyTokens: integer("AI_BUDGET_DAILY_TOKENS", DEFAULT_AI_BUDGET.dailyTokens, 0, 10_000_000_000),
    tenantMonthlyTokens,
    userRequestsPerHour: integer("AI_BUDGET_USER_PER_HOUR", DEFAULT_AI_BUDGET.userRequestsPerHour, 0, 10_000),
    alertPercents,
    priceInputPerMTok: price("AI_PRICE_INPUT_PER_MTOK", DEFAULT_AI_BUDGET.priceInputPerMTok),
    priceOutputPerMTok: price("AI_PRICE_OUTPUT_PER_MTOK", DEFAULT_AI_BUDGET.priceOutputPerMTok),
  };
}

function rateLimitStore(sessionStore: SessionStoreConfig): "shared" | "memory" {
  const fallback = sessionStore.kind === "mysql" ? "shared" : "memory";
  const value = optional("RATE_LIMIT_STORE", fallback).toLowerCase();
  if (value !== "shared" && value !== "memory") throw new Error(`RATE_LIMIT_STORE must be "shared" or "memory", not "${value}".`);
  if (value === "shared" && sessionStore.kind !== "mysql") {
    throw new Error("RATE_LIMIT_STORE=shared keeps counts in the BFF database: set SESSION_STORE=mysql.");
  }
  return value;
}

function onOff(name: string): boolean {
  const value = optional(name, "off").toLowerCase();
  if (value !== "on" && value !== "off") throw new Error(`${name} must be "on" or "off", not "${value}".`);
  return value === "on";
}

function integrationsConfig(): IntegrationsConfig {
  const teams = onOff("TEAMS");
  const appId = optional("TEAMS_APP_ID", "");
  const appPassword = optional("TEAMS_APP_PASSWORD", "");
  if (teams && (!appId || !appPassword)) throw new Error("TEAMS=on needs TEAMS_APP_ID and TEAMS_APP_PASSWORD.");
  return {
    publicApi: onOff("PUBLIC_API"),
    tokenTtlSeconds: integer("PUBLIC_API_TOKEN_TTL_SECONDS", 3_600, 60, 86_400),
    defaultRateLimitPerMinute: integer("PUBLIC_API_RATE_LIMIT", 600, 1, 100_000),
    webhooks: {
      allowHttp: onOff("WEBHOOKS_ALLOW_HTTP"),
      allowPrivateNetworks: onOff("WEBHOOKS_ALLOW_PRIVATE"),
      pollIntervalMs: integer("WEBHOOKS_POLL_SECONDS", 15, 0, 3_600) * 1000,
    },
    ...(teams
      ? {
          teams: {
            appId,
            appPassword,
            appTenantId: optional("TEAMS_APP_TENANT_ID", "botframework.com"),
            serviceUrlHosts: optional("TEAMS_SERVICE_URL_HOSTS", "smba.trafficmanager.net,*.botframework.com")
              .split(",")
              .map((h) => h.trim().toLowerCase())
              .filter(Boolean),
          },
        }
      : {}),
  };
}

export const RCA_AI_EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;

export interface RcaConfig {
  /** How far before the first incident a change still counts as a suspect. */
  lookbackHours: number;
  /**
   * "Draft with AI": present only with credentials for the chosen provider
   * and RCA_AI not off. Credentials stay in the BFF; the browser never sees them.
   * - provider "anthropic" (default): ANTHROPIC_API_KEY.
   * - provider "bedrock": AWS_REGION, plus AWS_BEARER_TOKEN_BEDROCK (a Bedrock
   *   API key) or AWS credentials (AWS_ACCESS_KEY_ID / AWS_PROFILE), read by
   *   the Bedrock SDK itself.
   */
  ai?: {
    provider: "anthropic" | "bedrock";
    /** The Anthropic API key; empty on Bedrock. */
    apiKey: string;
    /** Bedrock's AWS region; empty on the Claude API. */
    region: string;
    /**
     * RCA_AI_BASE_URL: a Messages-API-compatible gateway inside the customer's
     * network instead of the Claude API (air-gapped sites,
     * docs/deployment/air-gapped-install.md). Provider "anthropic" only.
     */
    baseUrl?: string;
    model: string;
    effort: (typeof RCA_AI_EFFORTS)[number];
    /** Send incidents' private logs too (RCA_AI_PRIVATE_LOGS=on). Public logs only by default. */
    privateLogs: boolean;
    /** Tenant ids (TENANCY=on) that turned it off. */
    disabledTenants: string[];
  };
}

export function rcaConfig(): RcaConfig {
  const lookbackHours = integer("RCA_LOOKBACK_HOURS", 72, 1, 24 * 30);
  const mode = optional("RCA_AI", "on").toLowerCase();
  if (mode !== "on" && mode !== "off") throw new Error(`RCA_AI must be "on" or "off", not "${mode}".`);
  const provider = optional("RCA_AI_PROVIDER", "anthropic").toLowerCase();
  if (provider !== "anthropic" && provider !== "bedrock") {
    throw new Error(`RCA_AI_PROVIDER must be "anthropic" or "bedrock", not "${provider}".`);
  }
  const apiKey = provider === "anthropic" ? optional("ANTHROPIC_API_KEY", "") : "";
  const region = provider === "bedrock" ? optional("AWS_REGION", optional("AWS_DEFAULT_REGION", "")) : "";
  const bedrockCredentials =
    optional("AWS_BEARER_TOKEN_BEDROCK", "") !== "" ||
    optional("AWS_ACCESS_KEY_ID", "") !== "" ||
    optional("AWS_PROFILE", "") !== "";
  if (mode === "off") return { lookbackHours };
  if (provider === "anthropic" && !apiKey) return { lookbackHours };
  if (provider === "bedrock") {
    if (!bedrockCredentials) return { lookbackHours };
    if (!region) throw new Error("RCA_AI_PROVIDER=bedrock needs AWS_REGION (e.g. us-east-1).");
  }
  const baseUrl = optional("RCA_AI_BASE_URL", "");
  if (baseUrl) {
    if (provider !== "anthropic") throw new Error("RCA_AI_BASE_URL works with RCA_AI_PROVIDER=anthropic only.");
    let parsed: URL;
    try {
      parsed = new URL(baseUrl);
    } catch {
      throw new Error(`RCA_AI_BASE_URL must be an http(s) address, got "${baseUrl}".`);
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error(`RCA_AI_BASE_URL must be an http(s) address, got "${baseUrl}".`);
    }
  }
  const effort = optional("RCA_AI_EFFORT", "high").toLowerCase();
  if (!(RCA_AI_EFFORTS as readonly string[]).includes(effort)) {
    throw new Error(`RCA_AI_EFFORT must be one of ${RCA_AI_EFFORTS.join(", ")}, not "${effort}".`);
  }
  const privateLogs = optional("RCA_AI_PRIVATE_LOGS", "off").toLowerCase();
  if (privateLogs !== "on" && privateLogs !== "off") {
    throw new Error(`RCA_AI_PRIVATE_LOGS must be "on" or "off", not "${privateLogs}".`);
  }
  return {
    lookbackHours,
    ai: {
      provider,
      apiKey,
      region,
      ...(baseUrl ? { baseUrl } : {}),
      // On Bedrock, model ids carry an "anthropic." prefix (e.g. anthropic.claude-sonnet-5).
      model:
        provider === "bedrock"
          ? optional("BEDROCK_MODEL_ID", optional("RCA_AI_MODEL", "anthropic.claude-opus-5-5"))
          : optional("RCA_AI_MODEL", "claude-opus-5-5"),
      effort: effort as (typeof RCA_AI_EFFORTS)[number],
      privateLogs: privateLogs === "on",
      disabledTenants: optional("RCA_AI_DISABLED_TENANTS", "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    },
  };
}

/**
 * MAIL_GRAPH_TENANT_ID / _CLIENT_ID / _CLIENT_SECRET, required by whatever
 * uses Graph (`purpose` names it in the error). The secret is never logged.
 */
export function graphCredentials(purpose: string): GraphCredentials {
  const need = (name: string): string => {
    const value = optional(name, "");
    if (!value) throw new Error(`${purpose} needs ${name} (Microsoft Graph app registration).`);
    return value;
  };
  const tenantId = need("MAIL_GRAPH_TENANT_ID");
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(tenantId)) {
    throw new Error(`MAIL_GRAPH_TENANT_ID must be a tenant id or domain, got "${tenantId}".`);
  }
  return { tenantId, clientId: need("MAIL_GRAPH_CLIENT_ID"), clientSecret: need("MAIL_GRAPH_CLIENT_SECRET") };
}

const looksLikeAddress = (value: string): boolean => /^[^\s@<>]+@[^\s@<>]+$/.test(value);

/**
 * The engine's emails through the BFF (platform/auth/mail-relay.ts): on when
 * MAIL_RELAY_PASSWORD is set. Needs outbound mail (`outbound`) to pass them to.
 */
export function mailRelayConfig(outbound: PasswordResetConfig | undefined, host: string): MailRelayConfig | undefined {
  const password = optional("MAIL_RELAY_PASSWORD", "");
  if (!password) return undefined;
  if (password.length < 16) throw new Error("MAIL_RELAY_PASSWORD must be at least 16 characters.");
  if (!outbound) throw new Error("MAIL_RELAY_PASSWORD needs outbound mail: set MAIL_OUTBOUND=graph or SMTP_HOST.");
  const from = parseMailbox(outbound.from);
  if (!from) throw new Error(`MAIL_FROM is not an email address: "${outbound.from}".`);
  return {
    host: optional("MAIL_RELAY_HOST", host),
    port: integer("MAIL_RELAY_PORT", 2525, 1, 65_535),
    user: "engine",
    password,
    from,
    // Graph takes 4 MB a request, and base64 adds a third.
    maxBytes: outbound.transport === "graph" ? 2_900_000 : 10_000_000,
  };
}

export function mailIntakeConfig(): MailIntakeConfig | undefined {
  const source = optional("MAIL_INTAKE_SOURCE", "").toLowerCase();
  if (!source || source === "off") return undefined;
  if (source !== "imap" && source !== "mailpit" && source !== "graph") {
    throw new Error(`MAIL_INTAKE_SOURCE must be imap, graph, mailpit or off, got "${source}".`);
  }
  const unknownSenders = optional("MAIL_INTAKE_UNKNOWN_SENDERS", "create").toLowerCase();
  if (unknownSenders !== "create" && unknownSenders !== "ignore") {
    throw new Error(`MAIL_INTAKE_UNKNOWN_SENDERS must be create or ignore, got "${unknownSenders}".`);
  }
  const newTicket = optional("MAIL_INTAKE_TICKET", "incident").toLowerCase();
  if (newTicket !== "incident" && newTicket !== "request") {
    throw new Error(`MAIL_INTAKE_TICKET must be incident or request, got "${newTicket}".`);
  }
  const orgId = optional("MAIL_INTAKE_ORG_ID", "");
  const base = {
    source: source as MailIntakeConfig["source"],
    address: required("MAIL_INTAKE_ADDRESS").toLowerCase(),
    intervalMs: integer("MAIL_INTAKE_INTERVAL_SECONDS", 60, 10, 3_600) * 1000,
    unknownSenders: unknownSenders as MailIntakeConfig["unknownSenders"],
    ...(orgId ? { orgId } : {}),
    acknowledge: optional("MAIL_INTAKE_ACK", "on").toLowerCase() !== "off",
    newTicket: newTicket as "incident" | "request",
    reopenOnReply: optional("MAIL_INTAKE_REOPEN", "on").toLowerCase() !== "off",
    batchSize: integer("MAIL_INTAKE_BATCH", 25, 1, 200),
  };
  if (source === "mailpit") {
    return { ...base, mailpit: { url: optional("MAIL_INTAKE_MAILPIT_URL", "http://127.0.0.1:8025").replace(/\/+$/, "") } };
  }
  if (source === "graph") {
    const mailbox = optional("MAIL_GRAPH_MAILBOX", base.address).toLowerCase();
    if (!looksLikeAddress(mailbox)) throw new Error(`MAIL_GRAPH_MAILBOX is not an email address: "${mailbox}".`);
    const folder = optional("MAIL_GRAPH_FOLDER", "").trim();
    return {
      ...base,
      graph: { ...graphCredentials("MAIL_INTAKE_SOURCE=graph"), mailbox, ...(folder ? { folder } : {}) },
    };
  }
  const tenantId = optional("MAIL_INTAKE_OAUTH_TENANT_ID", "");
  const password = optional("MAIL_INTAKE_IMAP_PASSWORD", "");
  if (!tenantId && !password) {
    throw new Error("MAIL_INTAKE_SOURCE=imap needs MAIL_INTAKE_IMAP_PASSWORD or the MAIL_INTAKE_OAUTH_* settings.");
  }
  const processedFolder = optional("MAIL_INTAKE_IMAP_PROCESSED_FOLDER", "");
  const port = integer("MAIL_INTAKE_IMAP_PORT", 993, 1, 65_535);
  return {
    ...base,
    imap: {
      host: optional("MAIL_INTAKE_IMAP_HOST", "outlook.office365.com"),
      port,
      secure: optional("MAIL_INTAKE_IMAP_SECURE", port === 993 ? "true" : "false").toLowerCase() === "true",
      user: optional("MAIL_INTAKE_IMAP_USER", base.address),
      ...(password && !tenantId ? { password } : {}),
      ...(tenantId
        ? {
            oauth: {
              tenantId,
              clientId: required("MAIL_INTAKE_OAUTH_CLIENT_ID"),
              clientSecret: required("MAIL_INTAKE_OAUTH_CLIENT_SECRET"),
              scope: optional("MAIL_INTAKE_OAUTH_SCOPE", "https://outlook.office365.com/.default"),
            },
          }
        : {}),
      mailbox: optional("MAIL_INTAKE_IMAP_MAILBOX", "INBOX"),
      ...(processedFolder ? { processedFolder } : {}),
    },
  };
}

function withPasswordReset(config: PasswordResetConfig | undefined) {
  return config ? { passwordReset: config } : {};
}

/**
 * The BFF's own outbound mail (resets, acknowledgements, stakeholder updates).
 * MAIL_OUTBOUND=graph sends through Microsoft Graph; otherwise SMTP_HOST turns
 * on SMTP. Neither: no outbound mail.
 */
export function passwordResetConfig(): PasswordResetConfig | undefined {
  const outbound = optional("MAIL_OUTBOUND", "smtp").toLowerCase();
  if (outbound !== "smtp" && outbound !== "graph") {
    throw new Error(`MAIL_OUTBOUND must be smtp or graph, got "${outbound}".`);
  }
  if (outbound === "graph") {
    const base = appBaseUrl();
    if (!base) throw new Error("APP_BASE_URL is required when MAIL_OUTBOUND=graph: reset links point at it.");
    const from = required("MAIL_FROM");
    const sender = (
      optional("MAIL_GRAPH_SENDER", "") ||
      optional("MAIL_GRAPH_MAILBOX", "") ||
      parseMailbox(from)?.address ||
      ""
    ).toLowerCase();
    if (!looksLikeAddress(sender)) {
      throw new Error("MAIL_OUTBOUND=graph needs MAIL_GRAPH_SENDER (or MAIL_GRAPH_MAILBOX) to be an email address.");
    }
    return {
      brand: mailBrand(),
      transport: "graph",
      graph: { ...graphCredentials("MAIL_OUTBOUND=graph"), sender },
      from,
      appBaseUrl: base,
      tokenTtlMs: integer("PASSWORD_RESET_MINUTES", 30, 5, 24 * 60) * 60_000,
    };
  }
  const host = optional("SMTP_HOST", "");
  if (!host) return undefined;
  const user = optional("SMTP_USER", "");
  const password = optional("SMTP_PASSWORD", "");
  const base = appBaseUrl();
  if (!base) throw new Error("APP_BASE_URL is required when SMTP_HOST is set: reset links point at it.");
  const port = integer("SMTP_PORT", 587, 1, 65_535);
  return {
    brand: mailBrand(),
    smtp: {
      host,
      port,
      // 465 is implicit TLS; 587 and 25 upgrade with STARTTLS.
      secure: optional("SMTP_SECURE", port === 465 ? "true" : "false").toLowerCase() === "true",
      requireTls: optional("SMTP_REQUIRE_TLS", "true").toLowerCase() !== "false",
      ...(user ? { user } : {}),
      ...(password ? { password } : {}),
    },
    from: required("MAIL_FROM"),
    appBaseUrl: base,
    tokenTtlMs: integer("PASSWORD_RESET_MINUTES", 30, 5, 24 * 60) * 60_000,
  };
}

export type SessionStoreConfig =
  | { kind: "memory" }
  | {
      kind: "mysql";
      host: string;
      port: number;
      user: string;
      password: string;
      database: string;
      /** Connections the BFF keeps to this database (SESSION_DB_POOL_SIZE). */
      poolSize?: number;
      /** Encrypts what a session holds (it carries the user's iTop password). */
      secret: string;
    };

function oneOf<T extends string>(name: string, fallback: T, allowed: readonly T[]): T {
  const value = optional(name, fallback).toLowerCase() as T;
  if (!allowed.includes(value)) {
    throw new Error(`${name} must be one of ${allowed.join(", ")}, not "${value}".`);
  }
  return value;
}

const list = (raw: string) => raw.split(",").map((part) => part.trim()).filter(Boolean);

function ssoConfig(): SsoConfig | undefined {
  const issuer = optional("OIDC_ISSUER", "").replace(/\/+$/, "");
  if (!issuer) return undefined;
  const allowHttp = optional("OIDC_ALLOW_HTTP", "false").toLowerCase() === "true";
  if (!/^https:\/\//.test(issuer) && !(allowHttp && /^http:\/\//.test(issuer))) {
    throw new Error("OIDC_ISSUER must start with https:// (OIDC_ALLOW_HTTP=true allows http:// for a local test IdP).");
  }
  const redirectUri = required("OIDC_REDIRECT_URI");
  if (!/^https?:\/\/[^/]+(\/.*)?\/api\/auth\/sso\/callback$/.test(redirectUri)) {
    throw new Error("OIDC_REDIRECT_URI must be the BFF's callback: <public address>/api/auth/sso/callback.");
  }
  const appUrl = optional("OIDC_APP_URL", appBaseUrl() ?? "/").replace(/\/+$/, "") || "/";
  const secret = optional("OIDC_CLIENT_SECRET", "");
  return {
    issuer,
    clientId: required("OIDC_CLIENT_ID"),
    ...(secret ? { clientSecret: secret } : {}),
    redirectUri,
    scopes: optional("OIDC_SCOPES", "openid profile email"),
    emailClaims: list(optional("OIDC_EMAIL_CLAIMS", "email,preferred_username,upn")),
    label: optional("OIDC_LABEL", "Sign in with Microsoft"),
    mfa: oneOf("SSO_MFA", "idp-or-totp", ["idp-or-totp", "idp", "off"] as const),
    mfaAmr: list(optional("OIDC_MFA_AMR", "mfa,otp,hwk,sms,fido")).map((v) => v.toLowerCase()),
    appUrl,
    allowHttp,
  };
}

function signInPolicy(): SignInPolicy {
  const sso = ssoConfig();
  const passwordSignIn = oneOf("PASSWORD_SIGN_IN", "all", ["all", "portal", "break-glass"] as const);
  if (passwordSignIn !== "all" && !sso && optional("SAML", "off").toLowerCase() !== "on") {
    throw new Error(`PASSWORD_SIGN_IN=${passwordSignIn} needs single sign-on (OIDC_ISSUER): staff would have no way in.`);
  }
  return {
    mfaRequired: oneOf("MFA_REQUIRED", "staff", ["staff", "admin", "off"] as const),
    totpIssuer: optional("MFA_ISSUER", `${productNames().product} Helpdesk`),
    passwordSignIn,
    breakGlassLogins: list(optional("BREAK_GLASS_LOGINS", "")).map((l) => l.toLowerCase()),
    ...(sso ? { sso } : {}),
  };
}

function sessionStoreConfig(): SessionStoreConfig {
  const kind = optional("SESSION_STORE", "memory").toLowerCase();
  if (kind === "memory") return { kind: "memory" };
  if (kind !== "mysql") {
    throw new Error(`SESSION_STORE must be "memory" or "mysql", not "${kind}".`);
  }
  const secret = required("SESSION_SECRET");
  if (secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters; generate one with `openssl rand -base64 48`.");
  }
  return {
    kind: "mysql",
    host: optional("SESSION_DB_HOST", "127.0.0.1"),
    port: integer("SESSION_DB_PORT", 3306, 1, 65_535),
    user: required("SESSION_DB_USER"),
    password: optional("SESSION_DB_PASSWORD", ""),
    database: optional("SESSION_DB_NAME", "arcus_bff"),
    poolSize: integer("SESSION_DB_POOL_SIZE", 10, 1, 200),
    secret,
  };
}

/** Which licence-signing keys this build trusts beyond Intertec's (platform/licensing). */
export interface LicenceKeysConfig {
  /**
   * Accept development licences (kid "dev"). Never on a production build
   * (NODE_ENV=production, as the BFF image sets): there is no override.
   */
  allowDevKey: boolean;
  /** Where the local development key pair lives (kept out of Git). */
  devKeyDir: string;
}

function licenceKeysConfig(): LicenceKeysConfig {
  return {
    allowDevKey: optional("NODE_ENV", "development").toLowerCase() !== "production",
    devKeyDir: resolve(PACKAGE_ROOT, optional("LICENCE_DEV_KEY_DIR", ".licence-dev")),
  };
}

/**
 * LICENSING (Build Guide, section 15): `off` (the default) does not load the
 * licence module at all; `warn` checks and records everything, shows the
 * banners, blocks nothing; `enforce` blocks.
 */
export interface LicensingConfig {
  mode: "warn" | "enforce";
  keys: LicenceKeysConfig;
  /**
   * LICENCE_INSTALLATION_KIND: what this installation is. A non-production
   * licence is refused on a production one. Defaults to production on a
   * production build, nonprod otherwise.
   */
  installationKind: "production" | "nonprod" | "standby";
  /**
   * How the operator screen signs licences it issues (Build Guide, phase 6).
   * LICENCE_SIGNER=kms signs in AWS KMS (the server needs kms:Sign on the
   * key); keyvault signs in Azure Key Vault (the server's managed identity
   * needs Key Vault Crypto User on the key); dev signs with the local development key, never on a production
   * build. Absent on a production build without LICENCE_SIGNER: the screen
   * lists, re-issues nothing and revokes, and the CLI issues.
   */
  signer?: LicenceIssuerConfig["signer"];
  /**
   * Deployed activation (Build Guide, section 10). LICENCE_CLUSTER_ID: the
   * Kubernetes namespace UID, once Arcus runs in a cluster (part of the
   * binding). LICENCE_ACTIVATION_URL: Intertec's activation address, when
   * the installation may reach it (else the request is a file).
   * LICENCE_REVOCATION_URL: Intertec's signed revocation list, fetched daily
   * when set.
   */
  clusterId?: string;
  activationUrl?: string;
  revocationUrl?: string;
  /**
   * The online activation service (LIC-06), on Intertec's platform server:
   * LICENCE_ACTIVATION_SERVICE=on answers POST /api/licence/activate for the
   * orders in LICENCE_ACTIVATION_ORDERS (a JSON file the licence desk keeps).
   * Needs a signer. Off by default.
   */
  activationService?: { ordersFile: string };
  /** This release's date, ARCUS_RELEASE_DATE (set by the image build); perpetual licences refuse later releases. */
  releaseDate?: string;
  /** This release's version (package.json). */
  version: string;
  /** PRODUCT_NAME and COMPANY_NAME, in the agreements and licence messages (defaults Arcus, Intertec). */
  names?: { product: string; company: string };
}

function packageVersion(): string {
  try {
    return (JSON.parse(readFileSync(resolve(PACKAGE_ROOT, "package.json"), "utf8")) as { version?: string }).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

function httpsUrl(name: string): string | undefined {
  const raw = optional(name, "");
  if (!raw) return undefined;
  if (!/^https:\/\//.test(raw) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(raw)) {
    throw new Error(`${name} must be an https:// address.`);
  }
  return raw;
}

/** LICENCE_SIGNER and its key settings; undefined when unset on a production build. */
function signerConfig(keys: LicenceKeysConfig, fallback: "dev" | undefined): LicenceIssuerConfig["signer"] | undefined {
  const raw = optional("LICENCE_SIGNER", fallback ?? "");
  if (!raw) return undefined;
  const kind = oneOf("LICENCE_SIGNER", raw as "dev" | "kms" | "keyvault", ["dev", "kms", "keyvault"] as const);
  if (kind === "dev") {
    if (!keys.allowDevKey) throw new Error("LICENCE_SIGNER=dev is refused on a production build: set LICENCE_SIGNER=keyvault or kms.");
    return { kind: "dev" };
  }
  if (kind === "keyvault") {
    const keyUrl = required("LICENCE_KEY_VAULT_KEY").replace(/\/+$/, "");
    // With its version: a new version is a new key, which needs its own kid.
    if (!/^https:\/\/[a-z0-9-]+\.vault\.azure\.net\/keys\/[A-Za-z0-9-]+\/[0-9a-f]{32}$/.test(keyUrl)) {
      throw new Error("LICENCE_KEY_VAULT_KEY must be https://<vault>.vault.azure.net/keys/<name>/<version>.");
    }
    return { kind: "keyvault", keyUrl, kid: required("LICENCE_KEY_VAULT_KID") };
  }
  const region = optional("LICENCE_KMS_REGION", "");
  return {
    kind: "kms",
    keyId: optional("LICENCE_KMS_KEY_ID", "alias/arcus-licence-signing"),
    kid: required("LICENCE_KMS_KID"),
    alg: optional("LICENCE_KMS_ALG", "RSA-PSS-SHA256") === "Ed25519" ? "Ed25519" : "RSA-PSS-SHA256",
    ...(region ? { region } : {}),
  };
}

function releaseDate(): string | undefined {
  const raw = optional("ARCUS_RELEASE_DATE", "");
  if (!raw) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new Error("ARCUS_RELEASE_DATE must be a date, YYYY-MM-DD.");
  return raw;
}

/**
 * The product's name and the company behind it, where the server writes them
 * for people to read: the agreements, the licence messages, the sign-in app's
 * label (MFA_ISSUER). The web app's own name is set on the web container
 * (APP_NAME, docker/docker-compose.prod.yml).
 */
function productNames(): { product: string; company: string } {
  return { product: optional("PRODUCT_NAME", "Arcus"), company: optional("COMPANY_NAME", "Intertec") };
}

/** An empty PLATFORM_NAME means no second line, as in the web app. */
function mailBrand(): NonNullable<PasswordResetConfig["brand"]> {
  return {
    name: optional("APP_NAME", optional("VITE_APP_NAME", "Intertec")),
    platform: (process.env["PLATFORM_NAME"] ?? process.env["VITE_PLATFORM_NAME"] ?? "Servicedesk").trim(),
    mark: optional("BRAND_MARK", "intertec") === "iraops" ? "iraops" : "intertec",
  };
}

/**
 * TRACING=on (OPS-01): spans to an OpenTelemetry collector, in OTLP/HTTP.
 * OTEL_EXPORTER_OTLP_TRACES_ENDPOINT (in full) or OTEL_EXPORTER_OTLP_ENDPOINT
 * (+ /v1/traces); OTEL_SERVICE_NAME (default arcus-bff);
 * OTEL_TRACES_SAMPLER_ARG (0..1, default 1); OTEL_EXPORTER_OTLP_HEADERS
 * (k=v,k2=v2); OTEL_DEPLOYMENT_ENVIRONMENT.
 */
function tracingPart(): { tracing?: TracingConfig } {
  if (oneOf("TRACING", "off", ["off", "on"] as const) === "off") return {};
  const full = optional("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "");
  const base = optional("OTEL_EXPORTER_OTLP_ENDPOINT", "http://localhost:4318");
  const endpoint = full || `${base.replace(/\/+$/, "")}/v1/traces`;
  if (!/^https?:\/\//.test(endpoint)) throw new Error("OTEL_EXPORTER_OTLP_ENDPOINT must be an http(s):// address.");
  const ratio = Number(optional("OTEL_TRACES_SAMPLER_ARG", "1"));
  if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1) throw new Error("OTEL_TRACES_SAMPLER_ARG must be between 0 and 1.");
  const headers: Record<string, string> = {};
  for (const pair of optional("OTEL_EXPORTER_OTLP_HEADERS", "").split(",")) {
    const i = pair.indexOf("=");
    if (i > 0) headers[decodeURIComponent(pair.slice(0, i).trim())] = decodeURIComponent(pair.slice(i + 1).trim());
  }
  const environment = optional("OTEL_DEPLOYMENT_ENVIRONMENT", "");
  return {
    tracing: {
      endpoint,
      serviceName: optional("OTEL_SERVICE_NAME", "arcus-bff"),
      serviceVersion: packageVersion(),
      sampleRatio: ratio,
      headers,
      ...(environment ? { environment } : {}),
    },
  };
}

function siemPart(): { siem?: SiemConfig } {
  const siem = siemConfigFromEnv(process.env, {
    appName: optional("SIEM_APP_NAME", productNames().product),
    version: packageVersion(),
  });
  return siem ? { siem } : {};
}

function licensingConfig(): LicensingConfig | undefined {
  const mode = oneOf("LICENSING", "off", ["off", "warn", "enforce"] as const);
  if (mode === "off") return undefined;
  const keys = licenceKeysConfig();
  return {
    mode,
    keys,
    installationKind: oneOf("LICENCE_INSTALLATION_KIND", keys.allowDevKey ? "nonprod" : "production", ["production", "nonprod", "standby"] as const),
    ...(signerConfig(keys, keys.allowDevKey ? "dev" : undefined) ? { signer: signerConfig(keys, keys.allowDevKey ? "dev" : undefined)! } : {}),
    ...(optional("LICENCE_CLUSTER_ID", "") ? { clusterId: optional("LICENCE_CLUSTER_ID", "") } : {}),
    ...(httpsUrl("LICENCE_ACTIVATION_URL") ? { activationUrl: httpsUrl("LICENCE_ACTIVATION_URL")! } : {}),
    ...(httpsUrl("LICENCE_REVOCATION_URL") ? { revocationUrl: httpsUrl("LICENCE_REVOCATION_URL")! } : {}),
    ...(releaseDate() ? { releaseDate: releaseDate()! } : {}),
    ...activationServiceConfig(),
    version: packageVersion(),
    names: productNames(),
  };
}

function activationServiceConfig(): { activationService?: { ordersFile: string } } {
  if (oneOf("LICENCE_ACTIVATION_SERVICE", "off", ["off", "on"] as const) === "off") return {};
  return { activationService: { ordersFile: resolve(PACKAGE_ROOT, optional("LICENCE_ACTIVATION_ORDERS", ".licence-dev/activation-orders.json")) } };
}

/** The issuing CLI (`npm run licence`): how it signs and where the register is. */
export interface LicenceIssuerConfig {
  keys: LicenceKeysConfig;
  signer:
    | { kind: "dev" }
    | { kind: "kms"; keyId: string; kid: string; alg: "Ed25519" | "RSA-PSS-SHA256"; region?: string }
    | { kind: "keyvault"; keyUrl: string; kid: string };
  /** The register: the BFF database (SESSION_STORE=mysql), else a local file. */
  register: { kind: "mysql"; store: Extract<SessionStoreConfig, { kind: "mysql" }> } | { kind: "file"; path: string };
}

/**
 * Settings for the licence CLI only. Unlike loadConfig it needs no iTop
 * settings, so the licence desk can run it anywhere it has the KMS role.
 */
export function loadLicenceIssuerConfig(envFile = resolve(PACKAGE_ROOT, ".env")): LicenceIssuerConfig {
  loadDotEnv(envFile);
  const keys = licenceKeysConfig();
  const signer = signerConfig(keys, "dev")!;
  const store = sessionStoreConfig();
  return {
    keys,
    signer,
    register:
      store.kind === "mysql"
        ? { kind: "mysql", store }
        : { kind: "file", path: resolve(PACKAGE_ROOT, optional("LICENCE_REGISTER_FILE", ".licence-dev/register.json")) },
  };
}

/** ITOP_REPORTING_BASE_URL: the engine that reads the replica (PRF-06). */
function reportingEngine(): { reportingBaseUrl?: string } {
  const url = optional("ITOP_REPORTING_BASE_URL", "").replace(/\/+$/, "");
  if (!url) return {};
  if (!/^https?:\/\//i.test(url)) {
    throw new Error(`ITOP_REPORTING_BASE_URL must start with http:// or https://, got "${url}".`);
  }
  return { reportingBaseUrl: url };
}

export function loadConfig(envFile = resolve(PACKAGE_ROOT, ".env")): Config {
  loadDotEnv(envFile);

  // SEC-11: a production image never starts with the sign-in guard off.
  if (optional("NODE_ENV", "development").toLowerCase() === "production" && optional("AUTH_REQUIRED", "true").toLowerCase() === "false") {
    throw new Error("AUTH_REQUIRED=false is refused with NODE_ENV=production: it turns sign-in off for the whole API.");
  }

  const baseUrl = optional("ITOP_BASE_URL", "http://localhost:8080").replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new Error(`ITOP_BASE_URL must start with http:// or https://, got "${baseUrl}".`);
  }

  const version = optional("ITOP_REST_VERSION", "1.4");
  if (!(SUPPORTED_REST_VERSIONS as readonly string[]).includes(version)) {
    throw new Error(
      `ITOP_REST_VERSION "${version}" is not supported by iTop 3.4. ` +
        `Use one of: ${SUPPORTED_REST_VERSIONS.join(", ")}.`,
    );
  }

  const corsRaw = optional("CORS_ORIGINS", "*");
  const corsOrigins: string[] | "*" =
    corsRaw === "*"
      ? "*"
      : corsRaw
          .split(",")
          .map((o) => o.trim().replace(/\/+$/, ""))
          .filter((o) => o !== "");

  const sessionStore = sessionStoreConfig();
  const mailRelay = mailRelayConfig(passwordResetConfig(), optional("HOST", "127.0.0.1"));

  return {
    itop: {
      baseUrl,
      endpoint: `${baseUrl}/webservices/rest.php`,
      user: required("ITOP_USER"),
      password: required("ITOP_PASSWORD"),
      version,
      timeoutMs: integer("ITOP_TIMEOUT_MS", 30_000, 1_000, 600_000),
      retries: integer("ITOP_RETRIES", 2, 0, 10),
      maxConcurrency: integer("ITOP_MAX_CONCURRENCY", 0, 0, 1_000),
      ...reportingEngine(),
      reportingMaxConcurrency: integer("ITOP_REPORTING_MAX_CONCURRENCY", 0, 0, 1_000),
      backgroundMaxConcurrency: integer("ITOP_BACKGROUND_MAX_CONCURRENCY", 2, 0, 1_000),
      // Lands in iTop's change log on every write, so it is read by humans
      // auditing history inside iTop itself.
      defaultComment: optional("ITOP_DEFAULT_COMMENT", "via intertec-backend"),
      timezone: itopTimezone(),
      ...(optional("ITOP_EXTERNAL_AUTH_HEADER", "")
        ? { externalAuthHeader: optional("ITOP_EXTERNAL_AUTH_HEADER", "") }
        : {}),
    },
    server: {
      host: optional("HOST", "127.0.0.1"),
      // 0 is allowed and means "let the OS pick a free port", which containers
      // and test harnesses rely on.
      port: integer("PORT", 4000, 0, 65_535),
      logLevel: optional("LOG_LEVEL", "info"),
      trustProxy: trustProxy(optional("TRUST_PROXY", "false")),
    },
    corsOrigins,
    schemaPath: resolve(
      PACKAGE_ROOT,
      optional("CMDB_SCHEMA_PATH", "../cmdb-schema/cmdb-schema.json"),
    ),
    navigationPath: resolve(
      PACKAGE_ROOT,
      optional("CMDB_NAVIGATION_PATH", "../cmdb-schema/cmdb-navigation.json"),
    ),
    dashboardsPath: resolve(
      PACKAGE_ROOT,
      optional("CMDB_DASHBOARDS_PATH", "../cmdb-schema/cmdb-dashboards.json"),
    ),
    lookupCacheTtlMs: integer("LOOKUP_CACHE_TTL", 60, 0, 86_400) * 1000,
    publicName: optional("PUBLIC_NAME", "Servicedesk"),
    ...(appBaseUrl() ? { appBaseUrl: appBaseUrl()! } : {}),
    ...(notificationSender() ? { notificationSender: notificationSender()! } : {}),
    ...(optional("BASELINE_ON_START", "off").toLowerCase() === "on" ? { baselineOnStart: true } : {}),
    ...(optional("ITOP_DEFAULT_ORG_ID", "") ? { defaultOrgId: optional("ITOP_DEFAULT_ORG_ID", "") } : {}),
    tenancy: tenancyConfig(sessionStore),
    selfRegistration: optional("SELF_REGISTRATION", "off").toLowerCase() === "on",
    ...(mailRelay ? { mailRelay } : {}),
    ...(mailIntakeConfig() ? { mailIntake: mailIntakeConfig()! } : {}),
    ...(eventsConfig() ? { events: eventsConfig()! } : {}),
    autoCloseIntervalMs: integer("AUTO_CLOSE_CHECK_MINUTES", 60, 0, 1_440) * 60_000,
    reportSchedules: reportSchedulesConfig(),
    rca: rcaConfig(),
    aiBudget: aiBudgetConfig(),
    tenantLimits: {
      requestsPerMinute: integer("TENANT_RATE_LIMIT_PER_MINUTE", 0, 0, 1_000_000),
      storageMb: integer("TENANT_STORAGE_QUOTA_MB", 0, 0, 100_000_000),
      overrides: parseTenantLimits(optional("TENANT_LIMITS", "")),
    },
    rateLimitStore: rateLimitStore(sessionStore),
    mailOutbox: optional("MAIL_OUTBOX", "on").toLowerCase() !== "off",
    dataExportDir: resolve(PACKAGE_ROOT, optional("DATA_EXPORT_DIR", "./data-exports")),
    retention: retentionPolicyFromEnv(),
    ...(licensingConfig() ? { licensing: licensingConfig()! } : {}),
    product: productConfigFromEnv(),
    ...siemPart(),
    // Audit trail key, upload policy, SAML, AI deadline (config/security-env.ts).
    ...securityPart(process.env, appBaseUrl() ?? "/"),
    ...tracingPart(),
    statusFile: statusFile(optional("STATUS_FILE", ""), PACKAGE_ROOT),
    integrations: integrationsConfig(),
    auth: {
      required: optional("AUTH_REQUIRED", "true").toLowerCase() !== "false",
      sessionIdleMs: integer("SESSION_IDLE_MINUTES", 60, 5, 24 * 60) * 60_000,
      sessionMaxMs: integer("SESSION_MAX_HOURS", 12, 1, 24 * 30) * 3_600_000,
      cookieSecure: optional("COOKIE_SECURE", "false").toLowerCase() === "true",
      sessionStore,
      ...withPasswordReset(passwordResetConfig()),
      ...(optional("SESSION_SECRET", "") ? { secret: optional("SESSION_SECRET", "") } : {}),
      signIn: signInPolicy(),
    },
  };
}
