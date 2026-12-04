/**
 * Security events as a SIEM reads them (readiness SEC-16): syslog RFC 5424
 * with structured data, or ArcSight CEF (carried in an RFC 5424 header, the
 * form Microsoft Sentinel's CEF connector, Splunk and QRadar all accept).
 *
 * Pure functions, no I/O: sender.ts puts the lines on the wire.
 */

export type SecuritySeverity = "info" | "notice" | "warning" | "alert";

/** One security event, in the vocabulary of every format below. */
export interface SecurityEvent {
  /** Milliseconds since the epoch. */
  at: number;
  /** Short machine name, e.g. "sign_in_refused". Becomes MSGID / the CEF signature id. */
  name: string;
  /** What a person reads, e.g. "Sign-in refused". */
  title: string;
  severity: SecuritySeverity;
  outcome: "success" | "failure";
  /** The account the event is about (login or email). */
  user?: string;
  userId?: number;
  /** How: password, sso, break-glass, admin. */
  method?: string;
  /** The client address. */
  address?: string;
  /** Short and free of secrets: a reason, a request line. */
  detail?: string;
  /** The tenant the request was for, when the platform serves several. */
  tenant?: string;
  /** Event family, e.g. "authentication". */
  category: string;
}

export interface FormatOptions {
  /** The sending host as the SIEM should show it. */
  hostname: string;
  /** APP-NAME / the CEF product. Customer-facing: the product's name. */
  appName: string;
  vendor: string;
  version: string;
  /** Syslog facility number: 10 (authpriv) by default; 4 (auth), 13 (log audit) or 16-23 (local0-7). */
  facility: number;
  /** Private enterprise number for the structured-data id (32473, the documentation PEN, until one is registered). */
  enterpriseId: number;
  procId?: string;
}

/** Syslog severities (RFC 5424 table 2). */
const SYSLOG_SEVERITY: Record<SecuritySeverity, number> = { info: 6, notice: 5, warning: 4, alert: 1 };
/** CEF severities, 0-10. */
const CEF_SEVERITY: Record<SecuritySeverity, number> = { info: 3, notice: 5, warning: 6, alert: 9 };

export function priority(facility: number, severity: SecuritySeverity): number {
  return facility * 8 + SYSLOG_SEVERITY[severity];
}

/**
 * An RFC 5424 header field: printable US-ASCII (33-126) only, cut to `max`,
 * "-" when empty (the NILVALUE).
 */
export function headerField(value: string | undefined, max: number): string {
  const clean = (value ?? "").replace(/[^\x21-\x7e]/g, "").slice(0, max);
  return clean === "" ? "-" : clean;
}

/** RFC 5424 timestamp: UTC, milliseconds. */
export function timestamp(at: number): string {
  return new Date(at).toISOString();
}

/** A structured-data PARAM-VALUE: '"', '\' and ']' escaped (RFC 5424 6.3.3); control characters dropped. */
export function sdValue(value: string): string {
  return value.replace(/[\x00-\x1f\x7f]/g, " ").replace(/[\\"\]]/g, (c) => `\\${c}`);
}

function header(event: SecurityEvent, options: FormatOptions): string {
  return [
    `<${priority(options.facility, event.severity)}>1`,
    timestamp(event.at),
    headerField(options.hostname, 255),
    headerField(options.appName, 48),
    headerField(options.procId ?? String(process.pid), 128),
    headerField(event.name, 32),
  ].join(" ");
}

/** The event's fields as ordered key/value pairs, the empty ones left out. */
function fields(event: SecurityEvent): Array<[string, string]> {
  const out: Array<[string, string]> = [
    ["category", event.category],
    ["outcome", event.outcome],
  ];
  if (event.user) out.push(["user", event.user]);
  if (event.userId !== undefined) out.push(["userId", String(event.userId)]);
  if (event.method) out.push(["method", event.method]);
  if (event.address) out.push(["src", event.address]);
  if (event.tenant) out.push(["tenant", event.tenant]);
  if (event.detail) out.push(["detail", event.detail]);
  return out;
}

/**
 * `<PRI>1 TIMESTAMP HOST APP PROCID MSGID [security@PEN k="v" ...] title: detail`
 */
export function toRfc5424(event: SecurityEvent, options: FormatOptions): string {
  const params = fields(event)
    .map(([k, v]) => `${k}="${sdValue(v)}"`)
    .join(" ");
  const sd = `[security@${options.enterpriseId} ${params}]`;
  const message = singleLine(event.detail ? `${event.title}: ${event.detail}` : event.title);
  return `${header(event, options)} ${sd} ${message}`;
}

/** A CEF header field: '\' and '|' escaped. */
export function cefHeader(value: string): string {
  return singleLine(value).replace(/[\\|]/g, (c) => `\\${c}`);
}

/** A CEF extension value: '\' and '=' escaped, line breaks as \n and \r. */
export function cefValue(value: string): string {
  return value.replace(/[\\=]/g, (c) => `\\${c}`).replace(/\r/g, "\\r").replace(/\n/g, "\\n");
}

const isIpv4 = (address: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(address);

/**
 * `CEF:0|vendor|product|version|signature|name|severity|ext`, after an
 * RFC 5424 header with no structured data. Extension keys are CEF's own
 * dictionary (rt, suser, suid, src/c6a2, outcome, cat, act, msg); the tenant
 * and the sign-in method go in the custom strings cs1 and cs2, labelled.
 */
export function toCef(event: SecurityEvent, options: FormatOptions): string {
  const ext: Array<[string, string]> = [
    ["rt", String(event.at)],
    ["cat", event.category],
    ["act", event.name],
    ["outcome", event.outcome],
  ];
  if (event.user) ext.push(["suser", event.user]);
  if (event.userId !== undefined) ext.push(["suid", String(event.userId)]);
  if (event.address) {
    if (isIpv4(event.address)) ext.push(["src", event.address]);
    else ext.push(["c6a2", event.address], ["c6a2Label", "Source IPv6 Address"]);
  }
  if (event.tenant) ext.push(["cs1", event.tenant], ["cs1Label", "Tenant"]);
  if (event.method) ext.push(["cs2", event.method], ["cs2Label", "Method"]);
  if (event.detail) ext.push(["msg", event.detail]);
  ext.push(["dvchost", options.hostname]);

  const cef = [
    "CEF:0",
    cefHeader(options.vendor),
    cefHeader(options.appName),
    cefHeader(options.version),
    cefHeader(event.name),
    cefHeader(event.title),
    String(CEF_SEVERITY[event.severity]),
    ext.map(([k, v]) => `${k}=${cefValue(v)}`).join(" "),
  ].join("|");
  return `${header(event, options)} - ${cef}`;
}

function singleLine(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

export type Framing = "octet" | "newline";

/**
 * How a line goes on a stream: octet counting (`LEN SP MSG`, RFC 6587 3.4.1
 * and RFC 5425, the TLS default) or one message per line (non-transparent
 * framing, what most TCP inputs expect). UDP sends the bare message.
 */
export function frame(message: string, framing: Framing): string {
  if (framing === "octet") return `${Buffer.byteLength(message, "utf8")} ${message}`;
  return `${message.replace(/\n/g, " ")}\n`;
}
