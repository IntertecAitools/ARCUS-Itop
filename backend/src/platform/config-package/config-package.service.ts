import { randomUUID } from "node:crypto";

import { AppError, badRequest, notFound } from "../../core/errors.js";
import { currentCaller, currentTenant } from "../../core/request-context.js";
import type { Services } from "../../services.js";
import {
  canonical,
  diffSection,
  digestOf,
  PACKAGE_FORMAT,
  PACKAGE_VERSION,
  sha256,
  validatePackage,
  type ConfigPackage,
  type PackageItem,
  type SectionDiff,
} from "./package.js";
import { NameResolver, SECTIONS, type ConfigSection, type SectionContext } from "./sections.js";

const BACKUP_KIND = "config-package-backup";
/** Backups kept per tenant; the oldest go first. */
const KEEP_BACKUPS = 20;

export interface PreviewResult {
  source: ConfigPackage["source"];
  exportedAt: string;
  sections: SectionDiff[];
  /** Give it back to import: proves the import applies what was previewed, onto what was previewed. */
  token: string;
}

export interface ImportResult {
  applied: { section: string; label: string; problems: string[] }[];
  /** The configuration as it was just before, kept to undo the import (GET .../backups/:id). */
  backupId: string;
}

/**
 * Export, preview and import of configuration packages for the request's
 * tenant. An import is all-previewed: it needs the token of a preview of
 * the same package against the configuration as it still is, so nothing is
 * applied that was not shown, and a change made in between is noticed.
 */
export class ConfigPackageService {
  constructor(
    private readonly services: Services,
    private readonly isOperator: () => boolean,
    private readonly sections: ConfigSection[] = SECTIONS,
  ) {}

  catalogue() {
    return this.sections.map(({ id, label, description }) => ({ id, label, description }));
  }

  private context(): SectionContext {
    return {
      services: this.services,
      names: new NameResolver(this.services.client),
      operator: this.isOperator(),
      tenantId: currentTenant()?.id ?? "",
      by: currentCaller()?.login ?? "",
    };
  }

  private pick(ids?: string[]): ConfigSection[] {
    if (!ids?.length) return this.sections;
    const unknown = ids.filter((id) => !this.sections.some((s) => s.id === id));
    if (unknown.length) throw badRequest(`Unknown section(s): ${unknown.join(", ")}.`);
    return this.sections.filter((s) => ids.includes(s.id));
  }

  private async read(sections: ConfigSection[], ctx: SectionContext): Promise<Record<string, PackageItem[]>> {
    const out: Record<string, PackageItem[]> = {};
    for (const s of sections) out[s.id] = await s.export(ctx);
    return out;
  }

  async export(sectionIds?: string[], label = ""): Promise<ConfigPackage> {
    const ctx = this.context();
    const sections = await this.read(this.pick(sectionIds), ctx);
    return {
      format: PACKAGE_FORMAT,
      version: PACKAGE_VERSION,
      exportedAt: new Date().toISOString(),
      exportedBy: ctx.by,
      source: { tenant: ctx.tenantId, label: label || ctx.tenantId || "default" },
      sections,
      digest: digestOf(sections),
    };
  }

  private parse(raw: unknown): ConfigPackage {
    try {
      return validatePackage(raw);
    } catch (err) {
      throw badRequest((err as Error).message);
    }
  }

  private chosen(pkg: ConfigPackage, ids?: string[]): ConfigSection[] {
    return this.pick(ids).filter((s) => pkg.sections[s.id] !== undefined);
  }

  private tokenFor(pkg: ConfigPackage, chosen: ConfigSection[], current: Record<string, PackageItem[]>, tenantId: string): string {
    return sha256(canonical({ tenantId, package: pkg.digest, sections: chosen.map((s) => s.id), current: digestOf(current) }));
  }

  async preview(raw: unknown, sectionIds?: string[]): Promise<PreviewResult> {
    const pkg = this.parse(raw);
    const ctx = this.context();
    const chosen = this.chosen(pkg, sectionIds);
    const current = await this.read(chosen, ctx);
    const sections: SectionDiff[] = [];
    for (const s of chosen) {
      const diff = diffSection(s.id, s.label, pkg.sections[s.id]!, current[s.id]!);
      if (s.check) diff.warnings = await s.check(pkg.sections[s.id]!, ctx);
      sections.push(diff);
    }
    return { source: pkg.source, exportedAt: pkg.exportedAt, sections, token: this.tokenFor(pkg, chosen, current, ctx.tenantId) };
  }

  async import(raw: unknown, token: string, sectionIds?: string[]): Promise<ImportResult> {
    const pkg = this.parse(raw);
    const ctx = this.context();
    const chosen = this.chosen(pkg, sectionIds);
    const current = await this.read(this.sections, ctx);
    const currentChosen = Object.fromEntries(chosen.map((s) => [s.id, current[s.id]!]));
    if (token !== this.tokenFor(pkg, chosen, currentChosen, ctx.tenantId)) {
      throw new AppError("conflict", "The configuration changed since the preview, or this is not the package previewed. Preview it again.");
    }
    // The whole configuration as it was, so the import can be undone.
    const backup: ConfigPackage = {
      format: PACKAGE_FORMAT,
      version: PACKAGE_VERSION,
      exportedAt: new Date().toISOString(),
      exportedBy: ctx.by,
      source: { tenant: ctx.tenantId, label: `before import of ${pkg.source.label} (${pkg.exportedAt.slice(0, 10)})` },
      sections: current,
      digest: digestOf(current),
    };
    const backupId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
    await this.services.documents.put(ctx.tenantId, BACKUP_KIND, backupId, backup, ctx.by);
    await this.prune(ctx.tenantId);
    const applied: ImportResult["applied"] = [];
    for (const s of chosen) {
      try {
        applied.push({ section: s.id, label: s.label, problems: await s.apply(pkg.sections[s.id]!, ctx) });
      } catch (err) {
        applied.push({ section: s.id, label: s.label, problems: [`Not applied: ${(err as Error).message}`] });
      }
    }
    return { applied, backupId };
  }

  private async prune(tenantId: string): Promise<void> {
    const all = await this.services.documents.list(tenantId, BACKUP_KIND);
    for (const old of all.slice(0, Math.max(0, all.length - KEEP_BACKUPS))) {
      await this.services.documents.delete(tenantId, BACKUP_KIND, old.key);
    }
  }

  async backups(): Promise<{ id: string; label: string; takenAt: string; by: string }[]> {
    const docs = await this.services.documents.list<ConfigPackage>(currentTenant()?.id ?? "", BACKUP_KIND);
    return docs.reverse().map((d) => ({ id: d.key, label: d.body.source.label, takenAt: d.body.exportedAt, by: d.updatedBy }));
  }

  async backup(id: string): Promise<ConfigPackage> {
    const doc = await this.services.documents.get<ConfigPackage>(currentTenant()?.id ?? "", BACKUP_KIND, id);
    if (!doc) throw notFound("No such backup.");
    return doc.body;
  }
}
