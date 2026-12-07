#!/usr/bin/env node
// Edits the customer status page's file (readiness OPS-06): incidents and
// planned maintenance, never availability figures. The BFF serves it at
// /api/status and the page at /status shows it (docs/operations/status-page.md).
//
//   node status.mjs [--file PATH] <command> [options]
//
//   show
//   validate
//   incident <id> --title T --impact minor|major|critical --message M [--components "A,B"] [--tenants "t1,t2"]
//   update <id> --state investigating|identified|monitoring|resolved --message M
//   resolve <id> --message M
//   maintenance <id> --title T --start ISO --end ISO [--description D] [--components "A,B"] [--tenants "t1"]
//   cancel <id>
//   components "Service desk,Self-service portal,Email intake"
//   prune --days 90            (drop resolved incidents and finished maintenance older than that)
//
// The file: --file, else STATUS_FILE, else ./status.json. Written atomically
// (a temporary file renamed over it), so the page never reads half a file.
// No dependencies: runs with any Node 20+, on the server or a laptop.
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const IMPACTS = ["minor", "major", "critical"];
export const STATES = ["investigating", "identified", "monitoring", "resolved"];

const empty = () => ({ components: [], incidents: [], maintenance: [] });

export function parseArgs(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) throw new Error(`${arg} needs a value`);
      options[arg.slice(2)] = value;
      i++;
    } else positional.push(arg);
  }
  return { positional, options };
}

const list = (value) => (value ? value.split(",").map((s) => s.trim()).filter(Boolean) : []);
const isDate = (value) => typeof value === "string" && !Number.isNaN(Date.parse(value));
const need = (options, name) => {
  const value = options[name];
  if (value === undefined || String(value).trim() === "") throw new Error(`--${name} is required`);
  return String(value).trim();
};
const iso = (value, name) => {
  if (!isDate(value)) throw new Error(`--${name} must be a date and time, e.g. 2026-12-10T22:00:00Z`);
  return new Date(value).toISOString();
};

/** The same rules the BFF applies; a file this accepts, the page shows. */
export function validate(file) {
  const problems = [];
  const ids = new Set();
  if (!Array.isArray(file.components ?? [])) problems.push("components must be a list");
  for (const [kind, entries] of [["incidents", file.incidents ?? []], ["maintenance", file.maintenance ?? []]]) {
    if (!Array.isArray(entries)) {
      problems.push(`${kind} must be a list`);
      continue;
    }
    entries.forEach((e, i) => {
      const at = `${kind}[${i}]${e?.id ? ` (${e.id})` : ""}`;
      if (!e?.id || typeof e.id !== "string") problems.push(`${at}: id missing`);
      else if (ids.has(e.id)) problems.push(`${at}: duplicate id`);
      else ids.add(e.id);
      if (!e?.title || typeof e.title !== "string") problems.push(`${at}: title missing`);
      if (e?.tenants !== undefined && !Array.isArray(e.tenants)) problems.push(`${at}: tenants must be a list`);
      if (kind === "incidents") {
        if (!IMPACTS.includes(e?.impact)) problems.push(`${at}: impact must be one of ${IMPACTS.join(", ")}`);
        if (!Array.isArray(e?.updates) || e.updates.length === 0) problems.push(`${at}: at least one update`);
        else
          e.updates.forEach((u, j) => {
            if (!isDate(u?.at)) problems.push(`${at}.updates[${j}]: at must be a date and time`);
            if (!STATES.includes(u?.state)) problems.push(`${at}.updates[${j}]: state must be one of ${STATES.join(", ")}`);
            if (!u?.message) problems.push(`${at}.updates[${j}]: message missing`);
          });
      } else {
        if (!isDate(e?.start) || !isDate(e?.end)) problems.push(`${at}: start and end must be dates and times`);
        else if (Date.parse(e.end) <= Date.parse(e.start)) problems.push(`${at}: ends before it starts`);
      }
    });
  }
  const text = JSON.stringify(file);
  if (/(uptime|availability)[^"]*\d+(\.\d+)?\s*%|\d+(\.\d+)?\s*%[^"]*(uptime|availability)/i.test(text)) {
    problems.push("no availability figures: the status page does not publish them (internal SLOs, docs/operations/slo.md)");
  }
  return problems;
}

function find(file, id) {
  const incident = file.incidents.find((i) => i.id === id);
  if (!incident) throw new Error(`no incident ${id}`);
  return incident;
}

/** Applies one command to the file's content; returns a line to print. Pure apart from `now`. */
export function apply(file, command, args, options, now = new Date()) {
  const at = now.toISOString();
  const [id] = args;
  switch (command) {
    case "incident": {
      if (!id) throw new Error("incident <id>");
      if (file.incidents.some((i) => i.id === id) || file.maintenance.some((m) => m.id === id)) throw new Error(`${id} exists already`);
      const impact = need(options, "impact");
      if (!IMPACTS.includes(impact)) throw new Error(`--impact must be one of ${IMPACTS.join(", ")}`);
      file.incidents.push({
        id,
        title: need(options, "title"),
        impact,
        components: list(options.components),
        ...(options.tenants ? { tenants: list(options.tenants) } : {}),
        updates: [{ at, state: "investigating", message: need(options, "message") }],
      });
      return `incident ${id} opened (investigating)`;
    }
    case "update":
    case "resolve": {
      const incident = find(file, id);
      const state = command === "resolve" ? "resolved" : need(options, "state");
      if (!STATES.includes(state)) throw new Error(`--state must be one of ${STATES.join(", ")}`);
      if (options.impact) {
        if (!IMPACTS.includes(options.impact)) throw new Error(`--impact must be one of ${IMPACTS.join(", ")}`);
        incident.impact = options.impact;
      }
      incident.updates.push({ at, state, message: need(options, "message") });
      return `incident ${id}: ${state}`;
    }
    case "maintenance": {
      if (!id) throw new Error("maintenance <id>");
      if (file.incidents.some((i) => i.id === id) || file.maintenance.some((m) => m.id === id)) throw new Error(`${id} exists already`);
      const start = iso(need(options, "start"), "start");
      const end = iso(need(options, "end"), "end");
      if (Date.parse(end) <= Date.parse(start)) throw new Error("--end must be after --start");
      file.maintenance.push({
        id,
        title: need(options, "title"),
        start,
        end,
        description: options.description ?? "",
        components: list(options.components),
        ...(options.tenants ? { tenants: list(options.tenants) } : {}),
      });
      return `maintenance ${id} planned ${start} - ${end}`;
    }
    case "cancel": {
      const m = file.maintenance.find((x) => x.id === id);
      if (!m) throw new Error(`no maintenance ${id}`);
      m.cancelled = true;
      return `maintenance ${id} cancelled`;
    }
    case "components": {
      file.components = list(args.join(","));
      return `components: ${file.components.join(", ")}`;
    }
    case "prune": {
      const days = Number(need(options, "days"));
      if (!Number.isFinite(days) || days < 1) throw new Error("--days must be a positive number");
      const cutoff = now.getTime() - days * 86_400_000;
      const before = file.incidents.length + file.maintenance.length;
      file.incidents = file.incidents.filter((i) => {
        const last = i.updates[i.updates.length - 1];
        return !(last.state === "resolved" && Date.parse(last.at) < cutoff);
      });
      file.maintenance = file.maintenance.filter((m) => Date.parse(m.end) >= cutoff);
      return `removed ${before - file.incidents.length - file.maintenance.length} entries`;
    }
    default:
      throw new Error(`unknown command ${command}`);
  }
}

export function load(path) {
  if (!existsSync(path)) return empty();
  const file = JSON.parse(readFileSync(path, "utf8"));
  return { ...empty(), ...file };
}

export function save(path, file) {
  const problems = validate(file);
  if (problems.length) throw new Error(`not saved, the file would be invalid:\n  ${problems.join("\n  ")}`);
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o644 });
  renameSync(tmp, path);
}

export function main(argv, out = console.log) {
  const { positional, options } = parseArgs(argv);
  const path = resolve(options.file ?? process.env.STATUS_FILE ?? "status.json");
  delete options.file;
  const [command, ...args] = positional;
  if (!command || command === "help") {
    out(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 21).map((l) => l.replace(/^\/\/ ?/, "")).join("\n"));
    return 0;
  }
  const file = load(path);
  if (command === "show") {
    out(JSON.stringify(file, null, 2));
    return 0;
  }
  if (command === "validate") {
    const problems = validate(file);
    out(problems.length ? `invalid:\n  ${problems.join("\n  ")}` : `${path}: valid`);
    return problems.length ? 1 : 0;
  }
  const line = apply(file, command, args, options);
  save(path, file);
  out(`${line} (${path})`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`status: ${error.message}`);
    process.exitCode = 1;
  }
}
