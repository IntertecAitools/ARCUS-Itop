import { createHash } from "node:crypto";

import type { ItopClient } from "../../itop/client.js";
import { parseFoundCount } from "../../itop/normalize.js";
import type { BffRecords } from "./bff-records.js";

/**
 * Contract end (readiness BKP-14): after the 30-day export window, every
 * record of the customer is deleted (within 60 days of the end), and a
 * deletion certificate records what was removed, when, by whom, and when the
 * last backup copy holding the data expires.
 * docs/operations/contract-end.md is the procedure.
 *
 * Deletion goes record type by record type, dependants first, through the
 * system of record's own delete (which removes each record's attachments and
 * links with it). `plan` counts first and changes nothing.
 */

/** Deletion order: what points at a record goes before the record. */
export const DELETION_ORDER: { cls: string; scope: string }[] = [
  { cls: "Ticket", scope: "org_id" },
  { cls: "Attachment", scope: "item_org_id" },
  { cls: "FunctionalCI", scope: "org_id" },
  { cls: "Document", scope: "org_id" },
  { cls: "Contract", scope: "org_id" },
  { cls: "Service", scope: "org_id" },
  { cls: "User", scope: "org_id" },
  { cls: "Contact", scope: "org_id" },
  { cls: "Location", scope: "org_id" },
  { cls: "Organization", scope: "id" },
];

export interface DeletionCounts {
  records: Record<string, number>;
  platform: Record<string, number>;
}

export interface DeletionResult {
  deleted: DeletionCounts;
  /** Records still there afterwards (should all be 0); non-zero means look at `errors`. */
  remaining: Record<string, number>;
  errors: string[];
}

export interface CertificateInput {
  customer: string;
  tenantId: string | null;
  organizations: number[];
  contractEnd: string;
  exportManifestSha256: string | null;
  exportedAt: string | null;
  performedBy: string;
  result: DeletionResult;
  /** Days the newest backup holding the data is kept (the longest of the backup copies). */
  backupRetentionDays: number;
}

export interface DeletionCertificate {
  format: "arcus-deletion-certificate/1";
  certificateId: string;
  customer: string;
  tenantId: string | null;
  organizations: number[];
  contractEnd: string;
  exportedAt: string | null;
  exportManifestSha256: string | null;
  deletedAt: string;
  performedBy: string;
  deleted: DeletionCounts;
  remaining: Record<string, number>;
  complete: boolean;
  backupsExpireBy: string;
  statement: string;
  sha256: string;
}

export class ContractEndService {
  constructor(
    private readonly client: ItopClient,
    private readonly records: BffRecords,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private oql(cls: string, scope: string, orgIds: number[]): string {
    if (orgIds.length === 0) throw new Error("No organisations given: refusing to touch every record.");
    return `SELECT ${cls} WHERE ${scope} IN (${orgIds.map((id) => Number(id)).join(", ")})`;
  }

  private async count(cls: string, scope: string, orgIds: number[]): Promise<number> {
    const result = await this.client.call(
      "core/get",
      { class: cls, key: this.oql(cls, scope, orgIds), output_fields: "id", limit: 1, page: 1 },
      { asService: true },
    );
    return parseFoundCount(result.message) ?? 0;
  }

  /** What a deletion would remove. Changes nothing. */
  async plan(orgIds: number[], tenantId: string | null): Promise<DeletionCounts> {
    const records: Record<string, number> = {};
    for (const { cls, scope } of DELETION_ORDER) records[cls] = await this.count(cls, scope, orgIds);
    const platform = tenantId ? await this.records.deleteTenant(tenantId, true) : {};
    return { records, platform };
  }

  /**
   * Deletes everything of the organisations. `confirm` must repeat the
   * tenant id (or the organisation ids, comma-separated, without tenancy).
   */
  async delete(orgIds: number[], tenantId: string | null, confirm: string): Promise<DeletionResult> {
    const expected = tenantId ?? orgIds.join(",");
    if (confirm.trim() !== expected) throw new Error(`Confirmation does not match: type ${expected}.`);
    const before = await this.plan(orgIds, tenantId);
    const errors: string[] = [];
    const deleted: Record<string, number> = {};
    for (const { cls, scope } of DELETION_ORDER) {
      if ((before.records[cls] ?? 0) === 0) {
        deleted[cls] = 0;
        continue;
      }
      const result = await this.client.callRaw(
        "core/delete",
        { class: cls, key: this.oql(cls, scope, orgIds), comment: "Contract end: customer data deletion", simulate: false },
        { asService: true },
      );
      let n = 0;
      for (const [key, entry] of Object.entries((result.objects ?? {}) as Record<string, { code?: number; message?: string }>)) {
        if ((entry.code ?? 0) === 0) n += 1;
        else errors.push(`${key}: ${entry.message ?? "refused"}`);
      }
      if (result.code !== 0) errors.push(`${cls}: ${result.message ?? "refused"}`);
      deleted[cls] = n;
    }
    const platform = tenantId ? await this.records.deleteTenant(tenantId, false) : {};
    const remaining: Record<string, number> = {};
    for (const { cls, scope } of DELETION_ORDER) remaining[cls] = await this.count(cls, scope, orgIds);
    return { deleted: { records: deleted, platform }, remaining, errors };
  }

  /** The certificate, sealed with its own SHA-256 (over everything but that field). */
  certificate(input: CertificateInput): DeletionCertificate {
    const deletedAt = this.now();
    const complete = Object.values(input.result.remaining).every((n) => n === 0) && input.result.errors.length === 0;
    const backupsExpireBy = new Date(deletedAt.getTime() + input.backupRetentionDays * 86_400_000).toISOString().slice(0, 10);
    const body = {
      format: "arcus-deletion-certificate/1" as const,
      certificateId: `DEL-${deletedAt.toISOString().slice(0, 10).replace(/-/g, "")}-${(input.tenantId ?? input.organizations.join("-")).slice(0, 40)}`,
      customer: input.customer,
      tenantId: input.tenantId,
      organizations: input.organizations,
      contractEnd: input.contractEnd,
      exportedAt: input.exportedAt,
      exportManifestSha256: input.exportManifestSha256,
      deletedAt: deletedAt.toISOString(),
      performedBy: input.performedBy,
      deleted: input.result.deleted,
      remaining: input.result.remaining,
      complete,
      backupsExpireBy,
      statement: complete
        ? `All records of ${input.customer} held in the live service were deleted on ${deletedAt.toISOString().slice(0, 10)}. ` +
          `Copies remain only in encrypted backups, which cannot be altered and expire by ${backupsExpireBy}; ` +
          "they are not restored except to recover the service as a whole, and data of this customer would be deleted again after any such restore."
        : `Deletion of ${input.customer}'s records is INCOMPLETE: see "remaining". This certificate is not valid until a complete run.`,
    };
    const sha256 = createHash("sha256").update(JSON.stringify(body)).digest("hex");
    return { ...body, sha256 };
  }
}

/** The certificate as a short document for the customer. */
export function certificateMarkdown(c: DeletionCertificate): string {
  const rows = Object.entries(c.deleted.records)
    .map(([cls, n]) => `| ${cls} | ${n} | ${c.remaining[cls] ?? 0} |`)
    .join("\n");
  const platform = Object.values(c.deleted.platform).reduce((a, b) => a + b, 0);
  return `# Data deletion certificate ${c.certificateId}

| | |
|---|---|
| Customer | ${c.customer} |
| Contract end | ${c.contractEnd} |
| Data exported | ${c.exportedAt ?? "not requested"} |
| Export checksum (manifest SHA-256) | ${c.exportManifestSha256 ?? "-"} |
| Deleted on | ${c.deletedAt} |
| Performed by | ${c.performedBy} |
| Backup copies expire by | ${c.backupsExpireBy} |
| Complete | ${c.complete ? "yes" : "NO"} |

| Record type | Deleted | Remaining |
|---|---|---|
${rows}
| Platform settings (rows) | ${platform} | 0 |

${c.statement}

Certificate checksum (SHA-256): \`${c.sha256}\`
`;
}
