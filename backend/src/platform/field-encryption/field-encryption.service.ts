import { AppError, badRequest } from "../../core/errors.js";
import { currentCaller, currentTenant } from "../../core/request-context.js";
import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects } from "../../itop/normalize.js";
import type { ItopResult } from "../../itop/types.js";
import type { CmdbSchema } from "../../schema/load.js";
import type { DocStore } from "../../shared/doc-store.js";
import { FieldCipher, isEncrypted } from "./field-crypto.js";

/** A field an administrator marked as sensitive. */
export interface ProtectedField {
  className: string;
  field: string;
}

export interface FieldEncryptionPolicy {
  fields: ProtectedField[];
  updatedAt: string;
  updatedBy: string;
}

/** Field types whose value is free text iTop stores as given. */
export const ENCRYPTABLE_TYPES = ["String", "Text", "LongText"] as const;
/** iTop's String columns hold 255 characters; Text and LongText far more. */
const MAX_LENGTH: Record<string, number> = { String: 255, Text: 65_535, LongText: 4_000_000 };

const POLICY_KIND = "field-encryption";

type Fields = Record<string, unknown>;

/**
 * Which fields are encrypted, per tenant, and the work of encrypting them
 * on the way into iTop and decrypting them on the way out (the client
 * wrapper below calls this). The policy is the platform's own configuration
 * (document store), so iTop needs no change and holds only ciphertext.
 */
export class FieldEncryptionService {
  private readonly cache = new Map<string, { at: number; fields: ProtectedField[] }>();

  constructor(
    private readonly schema: CmdbSchema,
    private readonly store: DocStore,
    /** Absent: no key-encryption key configured, nothing can be marked. */
    readonly cipher: FieldCipher | undefined,
    private readonly cacheMs = 5_000,
  ) {}

  private tenantKey(): string {
    return currentTenant()?.id ?? "";
  }

  get available(): boolean {
    return this.cipher !== undefined;
  }

  async policy(tenantId = this.tenantKey()): Promise<FieldEncryptionPolicy> {
    const doc = await this.store.get<{ fields: ProtectedField[] }>(tenantId, POLICY_KIND, "policy");
    return { fields: doc?.body.fields ?? [], updatedAt: doc?.updatedAt ?? "", updatedBy: doc?.updatedBy ?? "" };
  }

  private async fieldsFor(tenantId: string): Promise<ProtectedField[]> {
    const hit = this.cache.get(tenantId);
    if (hit && Date.now() - hit.at < this.cacheMs) return hit.fields;
    const fields = (await this.policy(tenantId)).fields;
    this.cache.set(tenantId, { at: Date.now(), fields });
    return fields;
  }

  /** The fields that can be marked: free-text fields a user writes. */
  candidates(className: string): { field: string; type: string; label: string }[] {
    const info = this.schema.get(className);
    if (!info) return [];
    return Object.entries(info.fields)
      .filter(([code, f]) => (ENCRYPTABLE_TYPES as readonly string[]).includes(f.type) && info.writable.includes(code))
      .map(([code, f]) => ({ field: code, type: f.type, label: info.labels?.fields?.[code] ?? code }));
  }

  async setPolicy(fields: ProtectedField[]): Promise<FieldEncryptionPolicy> {
    if (!this.cipher && fields.length) {
      throw new AppError("conflict", "No encryption key is configured (FIELD_ENCRYPTION_KEY or FIELD_ENCRYPTION_KMS_KEY_ID).");
    }
    const seen = new Set<string>();
    const clean: ProtectedField[] = [];
    for (const { className, field } of fields) {
      const info = this.schema.get(className);
      if (!info) throw badRequest(`Unknown record type ${className}.`);
      const def = info.fields[field];
      if (!def) throw badRequest(`${className} has no field ${field}.`);
      if (!(ENCRYPTABLE_TYPES as readonly string[]).includes(def.type) || !info.writable.includes(field)) {
        throw badRequest(`${className}.${field} cannot be encrypted: only free-text fields people write can be.`);
      }
      const id = `${className}.${field}`;
      if (seen.has(id)) continue;
      seen.add(id);
      clean.push({ className, field });
    }
    const tenantId = this.tenantKey();
    await this.store.put(tenantId, POLICY_KIND, "policy", { fields: clean }, currentCaller()?.login ?? "");
    this.cache.delete(tenantId);
    return this.policy(tenantId);
  }

  /** The marked fields of a class and its parents. */
  private matching(fields: ProtectedField[], className: string): ProtectedField[] {
    if (!fields.length) return [];
    const lineage = new Set(this.schema.lineage(className));
    return fields.filter((f) => lineage.has(f.className));
  }

  /** Encrypts the marked fields of a create or update before it reaches iTop. */
  async encryptWrite(className: string, fields: Fields): Promise<Fields> {
    const tenantId = this.tenantKey();
    const marked = this.matching(await this.fieldsFor(tenantId), className);
    if (!marked.length) return fields;
    if (!this.cipher) throw new AppError("conflict", "Some fields are marked for encryption but no encryption key is configured.");
    const out = { ...fields };
    for (const { field } of marked) {
      const value = out[field];
      if (typeof value !== "string" || value === "" || isEncrypted(value)) continue;
      const token = await this.cipher.encrypt(tenantId, value);
      const type = this.schema.get(className)?.fields[field]?.type ?? "String";
      const max = MAX_LENGTH[type] ?? 255;
      if (token.length > max) {
        throw badRequest(`${field} is too long to store encrypted (at most about ${Math.floor(((max - 40) * 3) / 4) - 16} characters).`);
      }
      out[field] = token;
    }
    return out;
  }

  /** Decrypts every encrypted value in a core/get answer, whatever field it is in (external fields too). */
  async decryptResult<T extends ItopResult>(result: T): Promise<T> {
    if (!this.cipher || !result.objects) return result;
    for (const object of Object.values(result.objects)) {
      const fields = (object as { fields?: Fields }).fields;
      if (!fields) continue;
      for (const [code, value] of Object.entries(fields)) {
        if (isEncrypted(value)) {
          try {
            fields[code] = await this.cipher.decrypt(value);
          } catch {
            // Not ours to open (another tenant's key, a damaged value): left as stored.
          }
        }
      }
    }
    return result;
  }

  /**
   * Encrypts values written before a field was marked: reads up to `limit`
   * records per field and rewrites the plain ones. A dry run only counts.
   */
  async backfill(client: ItopClient, options: { dryRun: boolean; limit: number }): Promise<{ className: string; field: string; plain: number; encrypted: number }[]> {
    const report: { className: string; field: string; plain: number; encrypted: number }[] = [];
    for (const { className, field } of (await this.policy()).fields) {
      const result = await client.call("core/get", {
        class: className,
        key: `SELECT ${className} WHERE ${field} != '' AND ${field} NOT LIKE 'enc:v1:%'`,
        output_fields: `id,${field}`,
        limit: options.limit,
        page: 1,
      });
      const rows = normalizeObjects(result.objects);
      let encrypted = 0;
      if (!options.dryRun) {
        for (const row of rows) {
          await client.call("core/update", {
            class: className,
            key: row.id,
            fields: { [field]: String(row.fields[field] ?? "") },
            comment: "Encrypted a sensitive field",
          });
          encrypted++;
        }
      }
      report.push({ className, field, plain: rows.length, encrypted });
    }
    return report;
  }
}
