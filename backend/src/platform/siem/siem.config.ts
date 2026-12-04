import { readFileSync } from "node:fs";
import { hostname } from "node:os";

import type { Framing } from "./formats.js";

export type SiemFormat = "rfc5424" | "cef";
export type SiemTransport = "udp" | "tcp" | "tls";

/** Where one stream of events goes. */
export interface SiemDestination {
  host: string;
  port: number;
  transport: SiemTransport;
  format: SiemFormat;
  framing: Framing;
  /** TLS only: the collector's CA, PEM (a private CA); the system's CAs otherwise. */
  ca?: string;
}

/**
 * SIEM export (SEC-16). Absent (SIEM_EXPORT=off, the default): nothing is
 * built, nothing leaves the BFF. docs/operations/siem-export.md.
 */
export interface SiemConfig {
  /** Every event, from every tenant: the operator's own SOC. Optional. */
  deployment?: SiemDestination;
  /** One tenant's events only, to that customer's SIEM. Keyed by tenant id. */
  tenants: Record<string, SiemDestination>;
  hostname: string;
  appName: string;
  vendor: string;
  version: string;
  facility: number;
  enterpriseId: number;
  /** Events held per destination while it cannot be reached; the oldest go first. */
  queueLimit: number;
}

type Env = Record<string, string | undefined>;

const TRANSPORTS: readonly SiemTransport[] = ["udp", "tcp", "tls"];
const FORMATS: readonly SiemFormat[] = ["rfc5424", "cef"];

function get(env: Env, name: string, fallback = ""): string {
  const value = env[name];
  return value === undefined || value.trim() === "" ? fallback : value.trim();
}

function oneOf<T extends string>(name: string, value: string, allowed: readonly T[]): T {
  const v = value.toLowerCase() as T;
  if (!allowed.includes(v)) throw new Error(`${name} must be one of ${allowed.join(", ")}, got "${value}".`);
  return v;
}

function int(name: string, value: string, fallback: number, min: number, max: number): number {
  if (value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be an integer between ${min} and ${max}, got "${value}".`);
  return n;
}

interface RawDestination {
  host?: unknown;
  port?: unknown;
  transport?: unknown;
  format?: unknown;
  framing?: unknown;
  caFile?: unknown;
}

/** One destination from its parts; `where` names it in errors. */
export function destination(where: string, raw: RawDestination, readFile: (path: string) => string): SiemDestination {
  const host = typeof raw.host === "string" ? raw.host.trim() : "";
  if (!host) throw new Error(`${where}: a host is required.`);
  const transport = oneOf(`${where} transport`, String(raw.transport ?? "tls"), TRANSPORTS);
  const format = oneOf(`${where} format`, String(raw.format ?? "rfc5424"), FORMATS);
  const framing = oneOf<Framing>(
    `${where} framing`,
    String(raw.framing ?? (transport === "tls" ? "octet" : "newline")),
    ["octet", "newline"],
  );
  const port = int(`${where} port`, raw.port === undefined ? "" : String(raw.port), transport === "tls" ? 6514 : 514, 1, 65_535);
  const caFile = typeof raw.caFile === "string" ? raw.caFile.trim() : "";
  if (caFile && transport !== "tls") throw new Error(`${where}: a CA file is for the tls transport only.`);
  return { host, port, transport, format, framing, ...(caFile ? { ca: readFile(caFile) } : {}) };
}

/**
 * SIEM_EXPORT=on, then a deployment destination (SIEM_HOST ...) and/or
 * per-tenant ones (SIEM_TENANTS_FILE). Throws on anything it cannot use, so
 * a mistake stops the start instead of losing events quietly.
 */
export function siemConfigFromEnv(
  env: Env = process.env,
  defaults: { appName: string; version: string },
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): SiemConfig | undefined {
  const mode = oneOf("SIEM_EXPORT", get(env, "SIEM_EXPORT", "off"), ["off", "on"] as const);
  if (mode === "off") return undefined;

  const deployment = get(env, "SIEM_HOST")
    ? destination(
        "SIEM_HOST",
        {
          host: get(env, "SIEM_HOST"),
          port: get(env, "SIEM_PORT") || undefined,
          transport: get(env, "SIEM_TRANSPORT", "tls"),
          format: get(env, "SIEM_FORMAT", "rfc5424"),
          framing: get(env, "SIEM_FRAMING") || undefined,
          caFile: get(env, "SIEM_TLS_CA_FILE") || undefined,
        },
        readFile,
      )
    : undefined;

  const tenants: Record<string, SiemDestination> = {};
  const file = get(env, "SIEM_TENANTS_FILE");
  if (file) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFile(file));
    } catch (error) {
      throw new Error(`SIEM_TENANTS_FILE ${file}: ${(error as Error).message}`);
    }
    const map = (parsed as { tenants?: unknown })?.tenants;
    if (!map || typeof map !== "object" || Array.isArray(map)) {
      throw new Error(`SIEM_TENANTS_FILE ${file}: expected { "tenants": { "<tenant id>": { "host": ... } } }.`);
    }
    for (const [id, raw] of Object.entries(map as Record<string, RawDestination>)) {
      tenants[id] = destination(`SIEM_TENANTS_FILE tenant "${id}"`, raw ?? {}, readFile);
    }
  }

  if (!deployment && Object.keys(tenants).length === 0) {
    throw new Error("SIEM_EXPORT=on needs SIEM_HOST or SIEM_TENANTS_FILE.");
  }

  return {
    ...(deployment ? { deployment } : {}),
    tenants,
    hostname: get(env, "SIEM_HOSTNAME", hostname()),
    appName: get(env, "SIEM_APP_NAME", defaults.appName),
    vendor: get(env, "SIEM_VENDOR", "Intertec"),
    version: defaults.version,
    facility: int("SIEM_FACILITY", get(env, "SIEM_FACILITY"), 10, 0, 23),
    enterpriseId: int("SIEM_ENTERPRISE_ID", get(env, "SIEM_ENTERPRISE_ID"), 32473, 1, 2 ** 31 - 1),
    queueLimit: int("SIEM_QUEUE_LIMIT", get(env, "SIEM_QUEUE_LIMIT"), 10_000, 100, 1_000_000),
  };
}
