import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import type { FieldEncryptionKeyConfig } from "../../config/product-env.js";
import type { DocStore } from "../../shared/doc-store.js";

/** GCM authentication tag: always the full 16 bytes, fixed on both sides so a shortened tag is refused. */
const TAG_BYTES = 16;

/**
 * Envelope encryption for sensitive fields (DPP-08).
 *
 * Each tenant has a data key (DEK, 256-bit AES), made here at random. The
 * DEK never rests in clear: it is stored wrapped by the key-encryption key
 * (KEK), which is either FIELD_ENCRYPTION_KEY (a local key from the
 * secret store) or an AWS KMS key (FIELD_ENCRYPTION_KMS_KEY_ID; the KEK
 * then never leaves KMS). Field values are encrypted with the DEK, AES-256-GCM,
 * a fresh IV each time, the tenant and DEK id bound in as associated data.
 *
 * A stored value reads:  enc:v1:<scope>.<dek>:<iv>:<ciphertext+tag>
 *   scope  the tenant id, "_" when no tenant (single-customer install)
 *   dek    the DEK's id within the tenant ("d1", "d2" after a rotation)
 * Values without the prefix are plain text (written before the field was
 * marked) and are read as they are.
 */
export const TOKEN_PREFIX = "enc:v1:";
const TOKEN = /^enc:v1:([a-z0-9_][a-z0-9-]{0,62})\.(d\d{1,6}):([A-Za-z0-9_-]{16}):([A-Za-z0-9_-]{22,})$/;

export function isEncrypted(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(TOKEN_PREFIX);
}

/** Wraps and unwraps data keys with the key-encryption key. */
export interface KeyProvider {
  /** Which KEK new DEKs are wrapped with (kept beside each wrapped DEK). */
  readonly keyId: string;
  wrap(dek: Buffer, scope: string): Promise<string>;
  unwrap(wrapped: string, keyId: string, scope: string): Promise<Buffer>;
}

/** A 32-byte KEK from the environment (or a secret store that fills it). */
export class LocalKeyProvider implements KeyProvider {
  constructor(
    readonly keyId: string,
    private readonly kek: Buffer,
    /** Earlier KEKs by id, so DEKs wrapped before a KEK rotation still open. */
    private readonly previous: Record<string, Buffer> = {},
  ) {
    if (kek.length !== 32) throw new Error("The key-encryption key must be 32 bytes.");
  }

  async wrap(dek: Buffer, scope: string): Promise<string> {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.kek, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(`dek:${scope}`));
    const body = Buffer.concat([cipher.update(dek), cipher.final(), cipher.getAuthTag()]);
    return `${iv.toString("base64url")}.${body.toString("base64url")}`;
  }

  async unwrap(wrapped: string, keyId: string, scope: string): Promise<Buffer> {
    const kek = keyId === this.keyId ? this.kek : this.previous[keyId];
    if (!kek) throw new Error(`The key-encryption key "${keyId}" is not configured.`);
    const [iv, body] = wrapped.split(".");
    if (!iv || !body) throw new Error("A wrapped data key is damaged.");
    const raw = Buffer.from(body, "base64url");
    if (raw.length <= TAG_BYTES) throw new Error("A wrapped data key is damaged.");
    const decipher = createDecipheriv("aes-256-gcm", kek, Buffer.from(iv, "base64url"), { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(`dek:${scope}`));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    return Buffer.concat([decipher.update(raw.subarray(0, raw.length - TAG_BYTES)), decipher.final()]);
  }
}

/** The calls of AWS KMS this needs; the real client or a stand-in. */
export interface KmsLike {
  encrypt(input: { KeyId: string; Plaintext: Uint8Array; EncryptionContext: Record<string, string> }): Promise<{ CiphertextBlob?: Uint8Array }>;
  decrypt(input: { KeyId: string; CiphertextBlob: Uint8Array; EncryptionContext: Record<string, string> }): Promise<{ Plaintext?: Uint8Array }>;
}

/** The KEK is an AWS KMS key: data keys are wrapped and unwrapped by KMS. */
export class KmsKeyProvider implements KeyProvider {
  constructor(
    readonly keyId: string,
    private readonly kms: KmsLike,
  ) {}

  private context(scope: string): Record<string, string> {
    return { purpose: "arcus-field-dek", tenant: scope };
  }

  async wrap(dek: Buffer, scope: string): Promise<string> {
    const out = await this.kms.encrypt({ KeyId: this.keyId, Plaintext: dek, EncryptionContext: this.context(scope) });
    if (!out.CiphertextBlob) throw new Error("KMS returned no ciphertext.");
    return Buffer.from(out.CiphertextBlob).toString("base64url");
  }

  async unwrap(wrapped: string, keyId: string, scope: string): Promise<Buffer> {
    const out = await this.kms.decrypt({
      KeyId: keyId,
      CiphertextBlob: Buffer.from(wrapped, "base64url"),
      EncryptionContext: this.context(scope),
    });
    if (!out.Plaintext) throw new Error("KMS returned no plaintext.");
    return Buffer.from(out.Plaintext);
  }
}

/** The configured provider; the KMS SDK is loaded on first use, only when KMS is the one asked for. */
export function keyProviderFromConfig(config: FieldEncryptionKeyConfig | undefined): KeyProvider | undefined {
  if (!config) return undefined;
  if (config.kind === "local") return new LocalKeyProvider(config.keyId, config.key);
  let client: Promise<KmsLike> | undefined;
  const kms = (): Promise<KmsLike> =>
    (client ??= import("@aws-sdk/client-kms").then(({ KMSClient, EncryptCommand, DecryptCommand }) => {
      const c = new KMSClient({ region: config.region });
      return {
        encrypt: (input) => c.send(new EncryptCommand(input)),
        decrypt: (input) => c.send(new DecryptCommand(input)),
      } satisfies KmsLike;
    }));
  return new KmsKeyProvider(config.keyId, {
    encrypt: async (input) => (await kms()).encrypt(input),
    decrypt: async (input) => (await kms()).decrypt(input),
  });
}

interface StoredDek {
  id: string;
  /** The KEK it is wrapped with. */
  keyId: string;
  wrapped: string;
  createdAt: string;
}

interface DekRing {
  keys: StoredDek[];
}

const RING_KIND = "field-dek";

/**
 * Encrypts and decrypts field values for a tenant. The data keys are kept
 * wrapped in the BFF's own database (row "", kind field-dek, one ring per
 * tenant) and held unwrapped in memory once used.
 */
export class FieldCipher {
  private readonly open = new Map<string, Buffer>();
  private readonly rings = new Map<string, Promise<DekRing>>();

  constructor(
    private readonly provider: KeyProvider,
    private readonly store: DocStore,
    private readonly now: () => Date = () => new Date(),
  ) {}

  static scopeOf(tenantId: string): string {
    return tenantId || "_";
  }

  private ring(scope: string): Promise<DekRing> {
    let hit = this.rings.get(scope);
    if (!hit) {
      hit = this.store.get<DekRing>("", RING_KIND, scope).then((d) => ({ keys: d?.body.keys ?? [] }));
      hit.catch(() => this.rings.delete(scope));
      this.rings.set(scope, hit);
    }
    return hit;
  }

  private async dek(scope: string, id: string): Promise<Buffer> {
    const cached = this.open.get(`${scope}.${id}`);
    if (cached) return cached;
    const entry = (await this.ring(scope)).keys.find((k) => k.id === id);
    if (!entry) throw new Error(`No data key ${id} for ${scope}.`);
    const key = await this.provider.unwrap(entry.wrapped, entry.keyId, scope);
    this.open.set(`${scope}.${id}`, key);
    return key;
  }

  /** Adds a new data key; new values use it, old ones keep opening with theirs. */
  async rotate(tenantId: string, by = "field-encryption"): Promise<string> {
    const scope = FieldCipher.scopeOf(tenantId);
    const ring = await this.ring(scope);
    const next = `d${ring.keys.reduce((n, k) => Math.max(n, Number(k.id.slice(1))), 0) + 1}`;
    const dek = randomBytes(32);
    const entry: StoredDek = { id: next, keyId: this.provider.keyId, wrapped: await this.provider.wrap(dek, scope), createdAt: this.now().toISOString() };
    const updated = { keys: [...ring.keys, entry] };
    await this.store.put("", RING_KIND, scope, updated, by);
    this.rings.set(scope, Promise.resolve(updated));
    this.open.set(`${scope}.${next}`, dek);
    return next;
  }

  async keys(tenantId: string): Promise<{ id: string; keyId: string; createdAt: string }[]> {
    return (await this.ring(FieldCipher.scopeOf(tenantId))).keys.map(({ id, keyId, createdAt }) => ({ id, keyId, createdAt }));
  }

  async encrypt(tenantId: string, plain: string): Promise<string> {
    const scope = FieldCipher.scopeOf(tenantId);
    const ring = await this.ring(scope);
    const id = ring.keys.at(-1)?.id ?? (await this.rotate(tenantId));
    const key = await this.dek(scope, id);
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
    cipher.setAAD(Buffer.from(`${scope}.${id}`));
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final(), cipher.getAuthTag()]);
    return `${TOKEN_PREFIX}${scope}.${id}:${iv.toString("base64url")}:${body.toString("base64url")}`;
  }

  /** Plain text passes through; a damaged or foreign token throws. */
  async decrypt(value: string): Promise<string> {
    if (!isEncrypted(value)) return value;
    const m = TOKEN.exec(value);
    if (!m) throw new Error("An encrypted value is damaged.");
    const [, scope, id, iv, b64] = m as unknown as [string, string, string, string, string];
    const key = await this.dek(scope, id);
    const raw = Buffer.from(b64, "base64url");
    if (raw.length < TAG_BYTES) throw new Error("An encrypted value is damaged.");
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"), { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(`${scope}.${id}`));
    decipher.setAuthTag(raw.subarray(raw.length - TAG_BYTES));
    return Buffer.concat([decipher.update(raw.subarray(0, raw.length - TAG_BYTES)), decipher.final()]).toString("utf8");
  }

  /** The scope (tenant, "_" for none) a token was written for. */
  static scopeOfToken(value: string): string | undefined {
    return TOKEN.exec(value)?.[1];
  }
}
