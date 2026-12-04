import { parseFlagEnv, type FlagOverrides } from "../platform/feature-flags/feature-flags.js";

/**
 * Settings of the product/platform features added for the readiness
 * tracker: feature flags (PAT-07), field encryption (DPP-08), orders and
 * renewal reminders (SAS-03), evaluation tenants (SAS-05) and AI model
 * change notices (AI-13). Every one has a working default, so an
 * installation that sets none of them behaves as before.
 */
export interface ProductConfig {
  /** FEATURE_FLAGS: "config_packages=on,help_tours=off". */
  featureFlags: FlagOverrides;
  /**
   * The key-encryption key that wraps each tenant's data key. Absent: no
   * field can be marked for encryption (the screen says why).
   */
  fieldEncryption?: FieldEncryptionKeyConfig;
  orders: {
    /** ORDERS_NOTIFY_EMAIL: a copy of every renewal reminder (the sales or billing desk). */
    notifyEmail?: string;
    /** ORDERS_CHECK_HOURS: how often reminders are looked for; 0 = only when asked. */
    checkIntervalMs: number;
  };
  evaluation: {
    /** EVALUATION_DAYS: how long an evaluation tenant lives (30). */
    days: number;
    /** EVALUATION_CHECK_HOURS: how often expiry is looked for; 0 = only when asked. */
    checkIntervalMs: number;
  };
  aiNotices: {
    /** AI_MODEL_NOTICE_DAYS: least notice before an AI model change takes effect (30). */
    minNoticeDays: number;
  };
}

export type FieldEncryptionKeyConfig =
  /** FIELD_ENCRYPTION_KEY: 32 bytes, base64. FIELD_ENCRYPTION_KEY_ID names it (rotation). */
  | { kind: "local"; keyId: string; key: Buffer }
  /** FIELD_ENCRYPTION_KMS_KEY_ID: an AWS KMS key that wraps and unwraps the data keys. */
  | { kind: "kms"; keyId: string; region: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hours(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback * 3_600_000;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 24 * 7) throw new Error(`${name} must be a number of hours between 0 and 168.`);
  return Math.round(n * 3_600_000);
}

function days(env: NodeJS.ProcessEnv, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${name} must be a whole number of days between ${min} and ${max}.`);
  return n;
}

export function fieldEncryptionFromEnv(env: NodeJS.ProcessEnv): FieldEncryptionKeyConfig | undefined {
  const kms = env["FIELD_ENCRYPTION_KMS_KEY_ID"]?.trim();
  const raw = env["FIELD_ENCRYPTION_KEY"]?.trim();
  if (kms && raw) throw new Error("Set FIELD_ENCRYPTION_KEY or FIELD_ENCRYPTION_KMS_KEY_ID, not both.");
  if (kms) {
    const region = env["FIELD_ENCRYPTION_KMS_REGION"]?.trim() || env["AWS_REGION"]?.trim();
    if (!region) throw new Error("FIELD_ENCRYPTION_KMS_KEY_ID needs FIELD_ENCRYPTION_KMS_REGION (or AWS_REGION).");
    return { kind: "kms", keyId: kms, region };
  }
  if (!raw) return undefined;
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("FIELD_ENCRYPTION_KEY must be 32 bytes, base64 (openssl rand -base64 32).");
  const keyId = env["FIELD_ENCRYPTION_KEY_ID"]?.trim() || "k1";
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(keyId)) throw new Error("FIELD_ENCRYPTION_KEY_ID: letters, digits, - and _, at most 32.");
  return { kind: "local", keyId, key };
}

export function productConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ProductConfig {
  const notifyEmail = env["ORDERS_NOTIFY_EMAIL"]?.trim();
  if (notifyEmail && !EMAIL.test(notifyEmail)) throw new Error("ORDERS_NOTIFY_EMAIL must be an email address.");
  const fieldEncryption = fieldEncryptionFromEnv(env);
  return {
    featureFlags: parseFlagEnv(env["FEATURE_FLAGS"]),
    ...(fieldEncryption ? { fieldEncryption } : {}),
    orders: { ...(notifyEmail ? { notifyEmail } : {}), checkIntervalMs: hours(env, "ORDERS_CHECK_HOURS", 24) },
    evaluation: { days: days(env, "EVALUATION_DAYS", 30, 1, 90), checkIntervalMs: hours(env, "EVALUATION_CHECK_HOURS", 6) },
    aiNotices: { minNoticeDays: days(env, "AI_MODEL_NOTICE_DAYS", 30, 0, 365) },
  };
}

/** What a Config without a `product` block (tests) means. */
export const DEFAULT_PRODUCT: ProductConfig = {
  featureFlags: {},
  orders: { checkIntervalMs: 0 },
  evaluation: { days: 30, checkIntervalMs: 0 },
  aiNotices: { minNoticeDays: 30 },
};
