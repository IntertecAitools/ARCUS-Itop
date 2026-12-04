import type { ItopClient } from "../../itop/client.js";
import { normalizeObjects, parseFoundCount } from "../../itop/normalize.js";
import { toItopTime } from "../../shared/itop-time.js";
import { OPEN_STATES, str } from "../../shared/ticket-mapping.js";
import { escapeHtml } from "../incidents/index.js";
import type { CsatService } from "./csat.service.js";
import type { ReportKind } from "./reports.types.js";

/**
 * The built-in reports a schedule can send, each as one table plus a few
 * headline figures, and the two renderings of that: an HTML email body and
 * a CSV attachment. Reports read through the tenant-scoped client, so a
 * schedule only ever reports on its own customer's records.
 */

export const REPORT_CATALOGUE: Array<{ id: ReportKind; label: string; description: string }> = [
  {
    id: "sla-volume",
    label: "SLA & volume summary",
    description: "Incidents and requests raised and resolved in the period, open now, and resolution SLA breaches.",
  },
  {
    id: "csat",
    label: "Customer satisfaction summary",
    description: "Ratings requesters gave in the period: average, share satisfied, by team, and their comments.",
  },
  {
    id: "open-backlog",
    label: "Open backlog by team",
    description: "Open incidents and requests per team, by priority, with the oldest one's age.",
  },
];

export interface ReportTable {
  title: string;
  /** "From … to …" line. */
  period: string;
  headline: Array<[label: string, value: string]>;
  columns: string[];
  rows: string[][];
}

export interface RenderedReport {
  subject: string;
  text: string;
  html: string;
  csv: string;
  filename: string;
}

const PRIORITY: Record<string, string> = { "1": "Critical", "2": "High", "3": "Medium", "4": "Low" };
const DAY_MS = 86_400_000;
const percent = (value: number | null) => (value === null ? "–" : `${Math.round(value * 1000) / 10}%`);

export class ReportBuilder {
  constructor(
    private readonly client: ItopClient,
    private readonly csat: CsatService,
    private readonly timeZone: string,
  ) {}

  private async count(className: string, where: string): Promise<number> {
    const result = await this.client.call("core/get", {
      class: className,
      key: `SELECT ${className} WHERE ${where}`,
      output_fields: "id",
      limit: 1,
      page: 1,
    });
    return parseFoundCount(result.message) ?? normalizeObjects(result.objects).length;
  }

  /** `days` back from `now`, as a rolling window. */
  async build(kind: ReportKind, days: number, now: Date): Promise<ReportTable> {
    const from = new Date(now.getTime() - days * DAY_MS);
    const period = `${toItopTime(from, this.timeZone).slice(0, 16)} to ${toItopTime(now, this.timeZone).slice(0, 16)} (${this.timeZone})`;
    if (kind === "csat") return this.csatReport(days, from, period);
    if (kind === "open-backlog") return this.backlog(now);
    return this.slaVolume(from, period);
  }

  private async slaVolume(from: Date, period: string): Promise<ReportTable> {
    const since = `'${toItopTime(from, this.timeZone)}'`;
    const rows: string[][] = [];
    const totals = { raised: 0, resolved: 0, open: 0, breached: 0 };
    for (const [cls, label] of [
      ["Incident", "Incidents"],
      ["UserRequest", "Service requests"],
    ] as const) {
      const [raised, resolved, open, breached] = await Promise.all([
        this.count(cls, `start_date >= ${since}`),
        this.count(cls, `resolution_date >= ${since}`),
        this.count(cls, `status IN (${OPEN_STATES})`),
        this.count(cls, `start_date >= ${since} AND sla_ttr_passed = 1`),
      ]);
      const compliance = raised ? (raised - breached) / raised : null;
      rows.push([label, String(raised), String(resolved), String(open), String(breached), percent(compliance)]);
      totals.raised += raised;
      totals.resolved += resolved;
      totals.open += open;
      totals.breached += breached;
    }
    return {
      title: "SLA & volume summary",
      period,
      headline: [
        ["Raised", String(totals.raised)],
        ["Resolved", String(totals.resolved)],
        ["Open now", String(totals.open)],
        ["Resolution SLA met", percent(totals.raised ? (totals.raised - totals.breached) / totals.raised : null)],
      ],
      columns: ["Type", "Raised", "Resolved", "Open now", "SLA breached", "SLA met"],
      rows,
    };
  }

  private async csatReport(days: number, from: Date, period: string): Promise<ReportTable> {
    const summary = await this.csat.summary(days, from);
    return {
      title: "Customer satisfaction summary",
      period,
      headline: [
        ["Responses", String(summary.responses)],
        ["Average (1-4)", summary.average === null ? "–" : summary.average.toFixed(2)],
        ["Satisfied (3-4)", percent(summary.satisfied)],
        ...summary.distribution.map((d): [string, string] => [`Score ${d.score}`, String(d.count)]),
      ],
      columns: ["Team", "Responses", "Average", "Satisfied"],
      rows: [
        ...summary.byTeam.map((g) => [g.name, String(g.responses), g.average.toFixed(2), percent(g.satisfied)]),
        ...summary.recentComments.map((c) => [`${c.ref} (score ${c.score})`, "", "", c.comment]),
      ],
    };
  }

  private async backlog(now: Date): Promise<ReportTable> {
    const byTeam = new Map<string, { total: number; byPriority: Record<string, number>; oldest: string }>();
    for (const cls of ["Incident", "UserRequest"]) {
      const result = await this.client.call("core/get", {
        class: cls,
        key: `SELECT ${cls} WHERE status IN (${OPEN_STATES})`,
        output_fields: "team_id_friendlyname,priority,start_date",
        limit: 5_000,
        page: 1,
      });
      for (const row of normalizeObjects(result.objects)) {
        const team = str(row.fields["team_id_friendlyname"]) || "Not assigned to a team";
        const entry = byTeam.get(team) ?? { total: 0, byPriority: {}, oldest: "" };
        entry.total += 1;
        const p = PRIORITY[str(row.fields["priority"])] ?? "Medium";
        entry.byPriority[p] = (entry.byPriority[p] ?? 0) + 1;
        const started = str(row.fields["start_date"]);
        if (started && (!entry.oldest || started < entry.oldest)) entry.oldest = started;
        byTeam.set(team, entry);
      }
    }
    const today = toItopTime(now, this.timeZone);
    const ageDays = (start: string) =>
      start ? String(Math.max(0, Math.floor((Date.parse(today.replace(" ", "T") + "Z") - Date.parse(start.replace(" ", "T") + "Z")) / DAY_MS))) : "";
    const ranked = [...byTeam.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
    const total = ranked.reduce((s, [, e]) => s + e.total, 0);
    return {
      title: "Open backlog by team",
      period: `As of ${today.slice(0, 16)} (${this.timeZone})`,
      headline: [
        ["Open tickets", String(total)],
        ["Teams with open tickets", String(ranked.length)],
      ],
      columns: ["Team", "Open", "Critical", "High", "Medium", "Low", "Oldest (days)"],
      rows: ranked.map(([team, e]) => [
        team,
        String(e.total),
        ...["Critical", "High", "Medium", "Low"].map((p) => String(e.byPriority[p] ?? 0)),
        ageDays(e.oldest),
      ]),
    };
  }
}

/** One CSV field: quoted when needed, and never read as a formula by a spreadsheet. */
function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(table: ReportTable): string {
  return [table.columns, ...table.rows].map((row) => row.map(csvField).join(",")).join("\r\n") + "\r\n";
}

export function renderReport(table: ReportTable, scheduleName: string, productName: string, attachCsv: boolean): RenderedReport {
  const subject = `${productName}: ${scheduleName}`.replace(/[\r\n]+/g, " ").slice(0, 200);
  const slug = table.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const text =
    `${table.title}\n${table.period}\n\n` +
    table.headline.map(([label, value]) => `${label}: ${value}`).join("\n") +
    "\n\n" +
    [table.columns, ...table.rows].map((row) => row.join(" | ")).join("\n") +
    (attachCsv ? "\n\nThe rows are attached as a CSV file.\n" : "\n");
  const cell = "padding:4px 8px;border:1px solid #d0d5dd;text-align:start";
  const html =
    `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px">` +
    `<h2 style="margin:0 0 4px">${escapeHtml(table.title)}</h2>` +
    `<p style="margin:0 0 12px;color:#555">${escapeHtml(table.period)}</p>` +
    `<table style="border-collapse:collapse;margin-bottom:16px"><tbody>` +
    table.headline
      .map(([label, value]) => `<tr><th style="${cell}">${escapeHtml(label)}</th><td style="${cell}">${escapeHtml(value)}</td></tr>`)
      .join("") +
    `</tbody></table>` +
    (table.rows.length
      ? `<table style="border-collapse:collapse"><thead><tr>` +
        table.columns.map((c) => `<th style="${cell};background:#f2f4f7">${escapeHtml(c)}</th>`).join("") +
        `</tr></thead><tbody>` +
        table.rows.map((row) => `<tr>${row.map((v) => `<td style="${cell}">${escapeHtml(v)}</td>`).join("")}</tr>`).join("") +
        `</tbody></table>`
      : `<p>Nothing to report for this period.</p>`) +
    (attachCsv ? `<p style="color:#555">The rows are attached as a CSV file.</p>` : "") +
    `<p style="color:#888;font-size:12px">Sent by the scheduled report “${escapeHtml(scheduleName)}”.</p>` +
    `</div>`;
  return { subject, text, html, csv: toCsv(table), filename: `${slug || "report"}.csv` };
}
