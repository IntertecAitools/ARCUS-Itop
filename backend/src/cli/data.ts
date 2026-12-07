/**
 * Data rights from the command line: retention, a customer's full export,
 * and the contract-end deletion with its certificate.
 * docs/operations/data-retention.md, data-export.md, contract-end.md.
 *
 *   npm run data -- retention                     what each rule would remove (changes nothing)
 *   npm run data -- retention --apply             expire the platform's own records now
 *   npm run data -- export --tenant acme --out D:\exports\acme [--no-attachments]
 *   npm run data -- export --org 12 --org 13 --out ...   without tenancy
 *   npm run data -- export --all --out ...        a single-company installation, everything
 *   npm run data -- import --from /exports/acme [--dry-run]   load an export into this install (checksums first)
 *   npm run data -- delete-plan --tenant acme     counts what a deletion would remove
 *   npm run data -- delete --tenant acme --confirm acme --by "Name" --contract-end 2027-01-31 \
 *        [--manifest D:\exports\acme\manifest.json] --certificate-out D:\exports\acme-deletion
 *
 *
 * Single-tenant restore and restore into a sandbox (docs/operations/tenant-restore.md);
 * every one is a dry run unless --apply is given, and needs the tenant_restore flag:
 *   npm run data -- restore-plan --from D:\restore\acme-snapshot --tenant acme [--out plan.json]
 *   npm run data -- restore --from <snapshot> --tenant acme --mode recreate-deleted|revert-changed \
 *        [--type Ticket] [--id 812] [--apply]
 *   npm run data -- restore-copy --from <snapshot> --tenant acme-sandbox --org-map 12=301 [--org-map 13=302] \
 *        [--keep-outside-keys] [--apply]
 *
 * In production, in the bff container (dist/cli/data.js), with --out on a
 * mounted volume. `delete` cannot be undone: take the export first, and run
 * delete-plan to read the counts.
 */
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { loadConfig } from "../config/env.js";
import { runAs } from "../core/request-context.js";
import { buildServices } from "../services.js";
import { scopeOf } from "../platform/tenancy/resolve.js";
import { certificateMarkdown } from "../platform/data-rights/contract-end.js";
import { DirectorySink, manifestDigest, type ExportManifest } from "../platform/data-rights/customer-export.js";
import { applyRestore, liveSnapshot, planRestore, readSnapshot, type RestoreMode } from "../platform/data-rights/tenant-restore.js";
import { DirectorySource } from "../platform/data-rights/customer-import.js";

const [command, ...args] = process.argv.slice(2);

function flag(name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
}
function flags(name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i += 1) if (args[i] === `--${name}` && args[i + 1]) out.push(args[++i]!);
  return out;
}
function has(name: string): boolean {
  return args.includes(`--${name}`);
}
function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const config = loadConfig();
const services = buildServices(config);

/** The customer: a tenant's organisations, or --org ids, or --all. */
async function target(): Promise<{ tenantId: string | null; name: string; orgIds: number[] | undefined }> {
  const tenantId = flag("tenant");
  if (tenantId) {
    const tenant = (await services.tenantStore.list()).find((t) => t.id === tenantId);
    if (!tenant) fail(`No tenant "${tenantId}". npm run tenants -- list`);
    return { tenantId, name: tenant.name, orgIds: [...tenant.orgIds] };
  }
  const orgs = flags("org").map(Number);
  if (orgs.some((n) => !Number.isInteger(n) || n <= 0)) fail("--org takes an organisation id.");
  if (orgs.length) return { tenantId: null, name: flag("customer") ?? `organisations ${orgs.join(", ")}`, orgIds: orgs };
  if (has("all") && command === "export") return { tenantId: null, name: flag("customer") ?? "all", orgIds: undefined };
  return fail("Name the customer: --tenant <id>, or --org <id> (repeatable)" + (command === "export" ? ", or --all." : "."));
}

/** Runs inside the tenant's scope when there is one, so the tenant guard applies too. */
async function scoped<T>(tenantId: string | null, fn: () => Promise<T>): Promise<T> {
  if (!tenantId) return fn();
  const tenant = (await services.tenantStore.list()).find((t) => t.id === tenantId)!;
  return runAs(undefined, fn, scopeOf(tenant));
}

async function main(): Promise<void> {
  switch (command) {
    case "retention": {
      const report = await services.retention.run(!has("apply"));
      console.table(report.rules);
      if (report.dryRun) console.log("Dry run: nothing removed. --apply to expire the platform's records.");
      return;
    }
    case "export": {
      const out = flag("out") ?? fail("--out <folder> is required.");
      const t = await target();
      const manifest = await scoped(t.tenantId, () =>
        services.customerExport.run(new DirectorySink(out), {
          ...(t.orgIds ? { orgIds: t.orgIds } : {}),
          ...(t.tenantId ? { tenantId: t.tenantId } : {}),
          customer: t.name,
          attachments: !has("no-attachments"),
          progress: (line) => console.log(line),
        }),
      );
      console.log(`Export of ${t.name}: ${manifest.files.length} files in ${out}`);
      console.log(`Manifest SHA-256: ${manifestDigest(manifest)}`);
      return;
    }
    case "import": {
      const from = flag("from") ?? fail("--from <export folder> is required.");
      const report = await services.customerImport.run(new DirectorySource(from), {
        dryRun: has("dry-run"),
        progress: (line) => console.log(line),
      });
      console.table(report.created);
      if (Object.keys(report.skipped).length) console.table(report.skipped);
      console.log(`${report.dryRun ? "Dry run (nothing written)" : "Imported"}: ${report.attachments} attachments, ${report.unresolvedLinks} links to records not in the export.`);
      return;
    }
    case "delete-plan": {
      const t = await target();
      const plan = await scoped(t.tenantId, () => services.contractEnd.plan(t.orgIds!, t.tenantId));
      console.log(`A deletion of ${t.name} would remove:`);
      console.table(plan.records);
      console.table(plan.platform);
      return;
    }
    case "delete": {
      const t = await target();
      const confirm = flag("confirm") ?? fail(`--confirm ${t.tenantId ?? t.orgIds!.join(",")} is required.`);
      const by = flag("by") ?? fail('--by "<who performs it>" is required.');
      const contractEnd = flag("contract-end") ?? fail("--contract-end <YYYY-MM-DD> is required.");
      const outDir = flag("certificate-out") ?? fail("--certificate-out <folder> is required.");
      const manifestPath = flag("manifest");
      const manifest = manifestPath ? (JSON.parse(readFileSync(manifestPath, "utf8")) as ExportManifest) : undefined;
      const result = await scoped(t.tenantId, () => services.contractEnd.delete(t.orgIds!, t.tenantId, confirm));
      const backupDays = Number(process.env["BACKUP_RETENTION_DAYS_MAX"] ?? 90);
      const certificate = services.contractEnd.certificate({
        customer: t.name,
        tenantId: t.tenantId,
        organizations: t.orgIds!,
        contractEnd,
        exportManifestSha256: manifest ? manifestDigest(manifest) : null,
        exportedAt: manifest?.generatedAt ?? null,
        performedBy: by,
        result,
        backupRetentionDays: backupDays,
      });
      await mkdir(outDir, { recursive: true });
      await writeFile(join(outDir, `${certificate.certificateId}.json`), JSON.stringify(certificate, null, 2));
      await writeFile(join(outDir, `${certificate.certificateId}.md`), certificateMarkdown(certificate));
      console.table(result.remaining);
      if (result.errors.length) console.error(result.errors.join("\n"));
      console.log(`${certificate.complete ? "Complete" : "INCOMPLETE"}: certificate ${certificate.certificateId} in ${outDir}`);
      if (!certificate.complete) process.exitCode = 2;
      return;
    }
    case "restore-plan":
    case "restore":
    case "restore-copy": {
      const from = flag("from") ?? fail("--from <snapshot folder> (a customer export of the restored copy) is required.");
      const t = await target();
      if (t.tenantId && !(await services.featureFlags.isEnabled("tenant_restore", t.tenantId))) {
        fail(`Tenant restore is switched off for ${t.tenantId}: PUT /api/admin/feature-flags/${t.tenantId} {"flags":{"tenant_restore":true}} first.`);
      }
      const snapshot = readSnapshot(from);
      const live = await scoped(t.tenantId, () => liveSnapshot(services.customerExport, t.orgIds));
      const plan = planRestore(services.schema, command === "restore-copy" ? {} : snapshot, live);
      if (command === "restore-plan") {
        console.table(plan.types.map((p) => ({ type: p.type, deleted: p.deleted.length, changed: p.changed.length, created: p.created.length })));
        for (const l of plan.limits) console.log(`- ${l}`);
        const out = flag("out");
        if (out) await writeFile(out, JSON.stringify(plan, null, 2));
        return;
      }
      const mode: RestoreMode = command === "restore-copy" ? "copy" : ((flag("mode") ?? fail("--mode recreate-deleted or revert-changed")) as RestoreMode);
      if (!["recreate-deleted", "revert-changed", "copy"].includes(mode)) fail("--mode recreate-deleted or revert-changed");
      const orgMap = Object.fromEntries(
        flags("org-map").map((pair) => {
          const [a, b] = pair.split("=").map(Number);
          if (!a || !b) fail(`--org-map takes snapshot-org=target-org, got ${pair}`);
          return [a, b];
        }),
      ) as Record<number, number>;
      const realPlan = mode === "copy" ? plan : planRestore(services.schema, snapshot, live);
      const result = await scoped(t.tenantId, () =>
        applyRestore(services.client, services.schema, snapshot, realPlan, {
          mode,
          types: flags("type"),
          ids: flags("id").map(Number),
          orgMap,
          keepOutsideKeys: has("keep-outside-keys"),
          dryRun: !has("apply"),
        }),
      );
      console.log(`${result.dryRun ? "Dry run" : "Applied"} (${mode}): ${result.created.length} created, ${result.updated.length} updated, ${result.errors.length} errors.`);
      if (result.created.length) console.table(result.created.slice(0, 50));
      for (const w of result.warnings.slice(0, 50)) console.warn(`warning: ${w}`);
      for (const e of result.errors) console.error(`error: ${e}`);
      if (result.dryRun) console.log("Nothing written. Add --apply to restore.");
      if (result.errors.length) process.exitCode = 2;
      return;
    }
    default:
      fail("Commands: retention [--apply] | export | import | delete-plan | delete | restore-plan | restore | restore-copy. See the top of src/cli/data.ts.");
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => void services.sessions.close().catch(() => {}));
