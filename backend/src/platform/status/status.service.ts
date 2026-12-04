import { readFile, stat } from "node:fs/promises";
import { z } from "zod";

/**
 * The customer status page (readiness OPS-06): incidents and planned
 * maintenance, from one JSON file the operations team edits
 * (ops/status/status.mjs, docs/operations/status-page.md). Deliberately no
 * availability figures: the internal SLOs (HA-10) are not published.
 *
 * An entry may name tenants: it then shows only on those tenants' sites.
 * Entries without tenants show everywhere.
 */

export const IMPACTS = ["minor", "major", "critical"] as const;
export const STATES = ["investigating", "identified", "monitoring", "resolved"] as const;

const iso = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "a date and time, ISO 8601");
const text = (max: number) => z.string().trim().min(1).max(max);

const update = z.object({ at: iso, state: z.enum(STATES), message: text(2000) });
const incident = z.object({
  id: text(64),
  title: text(200),
  impact: z.enum(IMPACTS),
  components: z.array(text(80)).default([]),
  tenants: z.array(text(64)).optional(),
  updates: z.array(update).min(1),
});
const maintenance = z.object({
  id: text(64),
  title: text(200),
  start: iso,
  end: iso,
  description: z.string().max(2000).default(""),
  components: z.array(text(80)).default([]),
  tenants: z.array(text(64)).optional(),
  cancelled: z.boolean().default(false),
});

export const statusFileSchema = z
  .object({
    components: z.array(text(80)).default([]),
    incidents: z.array(incident).default([]),
    maintenance: z.array(maintenance).default([]),
  })
  .superRefine((file, ctx) => {
    const ids = new Set<string>();
    for (const [kind, list] of [["incidents", file.incidents], ["maintenance", file.maintenance]] as const) {
      list.forEach((entry, i) => {
        if (ids.has(entry.id)) ctx.addIssue({ code: "custom", path: [kind, i, "id"], message: `duplicate id ${entry.id}` });
        ids.add(entry.id);
      });
    }
    file.maintenance.forEach((m, i) => {
      if (Date.parse(m.end) <= Date.parse(m.start)) {
        ctx.addIssue({ code: "custom", path: ["maintenance", i, "end"], message: "ends before it starts" });
      }
    });
  });

export type StatusFile = z.infer<typeof statusFileSchema>;
type Incident = StatusFile["incidents"][number];
type Maintenance = StatusFile["maintenance"][number];

export type ComponentStatus = "operational" | "degraded" | "partial_outage" | "major_outage" | "maintenance";

export interface StatusView {
  generatedAt: string;
  overall: ComponentStatus;
  components: Array<{ name: string; status: ComponentStatus }>;
  activeIncidents: IncidentView[];
  maintenanceNow: MaintenanceView[];
  upcomingMaintenance: MaintenanceView[];
  /** Resolved in the last HISTORY_DAYS days, newest first. */
  recentIncidents: IncidentView[];
}

export interface IncidentView {
  id: string;
  title: string;
  impact: (typeof IMPACTS)[number];
  state: (typeof STATES)[number];
  components: string[];
  startedAt: string;
  resolvedAt?: string;
  updates: Array<{ at: string; state: (typeof STATES)[number]; message: string }>;
}

export interface MaintenanceView {
  id: string;
  title: string;
  start: string;
  end: string;
  description: string;
  components: string[];
}

export const HISTORY_DAYS = 14;
/** Maintenance shows this far ahead. */
export const AHEAD_DAYS = 30;
const DAY = 86_400_000;

const IMPACT_STATUS: Record<Incident["impact"], ComponentStatus> = {
  minor: "degraded",
  major: "partial_outage",
  critical: "major_outage",
};
const RANK: Record<ComponentStatus, number> = {
  operational: 0,
  maintenance: 1,
  degraded: 2,
  partial_outage: 3,
  major_outage: 4,
};

function visible(entry: { tenants?: string[] | undefined }, tenant: string | undefined): boolean {
  if (!entry.tenants || entry.tenants.length === 0) return true;
  return tenant !== undefined && entry.tenants.includes(tenant);
}

function incidentView(i: Incident): IncidentView {
  const updates = [...i.updates].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  const latest = updates[0]!;
  const first = updates[updates.length - 1]!;
  return {
    id: i.id,
    title: i.title,
    impact: i.impact,
    state: latest.state,
    components: i.components,
    startedAt: first.at,
    ...(latest.state === "resolved" ? { resolvedAt: latest.at } : {}),
    updates,
  };
}

function maintenanceView(m: Maintenance): MaintenanceView {
  return { id: m.id, title: m.title, start: m.start, end: m.end, description: m.description, components: m.components };
}

/** What the page shows at `now` for `tenant`. Pure: the tests call it directly. */
export function buildStatusView(file: StatusFile, now: number, tenant: string | undefined): StatusView {
  const incidents = file.incidents.filter((i) => visible(i, tenant)).map(incidentView);
  const active = incidents.filter((i) => i.state !== "resolved");
  const recent = incidents
    .filter((i) => i.resolvedAt && now - Date.parse(i.resolvedAt) <= HISTORY_DAYS * DAY)
    .sort((a, b) => Date.parse(b.resolvedAt!) - Date.parse(a.resolvedAt!));
  const maintenance = file.maintenance.filter((m) => !m.cancelled && visible(m, tenant));
  const now_ = maintenance.filter((m) => Date.parse(m.start) <= now && now < Date.parse(m.end));
  const upcoming = maintenance
    .filter((m) => Date.parse(m.start) > now && Date.parse(m.start) - now <= AHEAD_DAYS * DAY)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

  const names = new Set(file.components);
  for (const i of active) i.components.forEach((c) => names.add(c));
  for (const m of now_) m.components.forEach((c) => names.add(c));
  const components = [...names].map((name) => {
    let status: ComponentStatus = "operational";
    const raise = (s: ComponentStatus) => {
      if (RANK[s] > RANK[status]) status = s;
    };
    for (const m of now_) if (m.components.length === 0 || m.components.includes(name)) raise("maintenance");
    for (const i of active) if (i.components.length === 0 || i.components.includes(name)) raise(IMPACT_STATUS[i.impact]);
    return { name, status };
  });

  let overall: ComponentStatus = "operational";
  for (const c of components) if (RANK[c.status] > RANK[overall]) overall = c.status;
  // An incident or maintenance naming no component touches the whole service.
  for (const i of active) if (RANK[IMPACT_STATUS[i.impact]] > RANK[overall]) overall = IMPACT_STATUS[i.impact];
  if (now_.length > 0 && overall === "operational") overall = "maintenance";

  return {
    generatedAt: new Date(now).toISOString(),
    overall,
    components,
    activeIncidents: active,
    maintenanceNow: now_.map(maintenanceView),
    upcomingMaintenance: upcoming.map(maintenanceView),
    recentIncidents: recent,
  };
}

const EMPTY: StatusFile = { components: [], incidents: [], maintenance: [] };

/** Reads the file again only when it changed; a broken file keeps the last good one. */
export class StatusService {
  private cached?: { mtimeMs: number; file: StatusFile };

  constructor(
    private readonly path: string | undefined,
    private readonly now: () => number = Date.now,
    private readonly log?: { warn(obj: object, msg: string): void },
  ) {}

  async load(): Promise<StatusFile> {
    if (!this.path) return EMPTY;
    let mtimeMs: number;
    try {
      mtimeMs = (await stat(this.path)).mtimeMs;
    } catch {
      return EMPTY;
    }
    if (this.cached && this.cached.mtimeMs === mtimeMs) return this.cached.file;
    try {
      const file = statusFileSchema.parse(JSON.parse(await readFile(this.path, "utf8")));
      this.cached = { mtimeMs, file };
      return file;
    } catch (error) {
      this.log?.warn({ err: error, file: this.path }, "status page: the status file is not valid; showing the last good one");
      return this.cached?.file ?? EMPTY;
    }
  }

  async view(tenant: string | undefined): Promise<StatusView> {
    return buildStatusView(await this.load(), this.now(), tenant);
  }
}
