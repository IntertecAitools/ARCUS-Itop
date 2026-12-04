// Pure helpers for the control evidence collector (readiness CMP-10).
// No I/O here, so the tests need no network, AWS or running service.

const DAY = 86_400_000;
export const SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "UNKNOWN"];

/** CSV with every field quoted; formulas defused (a leading = + - @ gets a '). */
export function toCsv(header, rows) {
  const cell = (v) => {
    let s = v === undefined || v === null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

function emptyCounts() {
  return Object.fromEntries(SEVERITIES.map((s) => [s, 0]));
}

/** Trivy JSON (fs, config or image): vulnerabilities and misconfigurations by severity. */
export function summariseTrivy(report) {
  const vulns = emptyCounts();
  const misconfigs = emptyCounts();
  let fixable = 0;
  for (const result of report?.Results ?? []) {
    for (const v of result.Vulnerabilities ?? []) {
      const s = SEVERITIES.includes(v.Severity) ? v.Severity : "UNKNOWN";
      vulns[s] += 1;
      if (v.FixedVersion && (s === "CRITICAL" || s === "HIGH")) fixable += 1;
    }
    for (const m of result.Misconfigurations ?? []) {
      if (m.Status && m.Status !== "FAIL") continue;
      const s = SEVERITIES.includes(m.Severity) ? m.Severity : "UNKNOWN";
      misconfigs[s] += 1;
    }
  }
  return { vulnerabilities: vulns, misconfigurations: misconfigs, criticalHighWithFix: fixable };
}

/** gitleaks JSON: an array of findings (redacted). */
export function summariseGitleaks(report) {
  const findings = Array.isArray(report) ? report : [];
  return { findings: findings.length, rules: [...new Set(findings.map((f) => f.RuleID))].sort() };
}

/** Semgrep JSON: results by severity, and errors. */
export function summariseSemgrep(report) {
  const bySeverity = {};
  for (const r of report?.results ?? []) {
    const s = r.extra?.severity ?? "UNKNOWN";
    bySeverity[s] = (bySeverity[s] ?? 0) + 1;
  }
  return { results: report?.results?.length ?? 0, bySeverity, errors: report?.errors?.length ?? 0 };
}

/** KEY=value lines of security/versions.env. */
export function parseEnvFile(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) out[m[1]] = m[2];
  }
  return out;
}

/**
 * Base images pinned in a file: Dockerfile `ARG X_IMAGE=...`, compose
 * `${MYSQL_IMAGE:-...}`, and `X_IMAGE: value` in CI/buildspec YAML.
 */
export function findImagePins(file, text) {
  const pins = [];
  const seen = new Set();
  const add = (name, image) => {
    const key = `${name}=${image}`;
    if (seen.has(key)) return;
    seen.add(key);
    pins.push({ file, name, image });
  };
  for (const m of text.matchAll(/^\s*ARG\s+([A-Z_]*IMAGE)=(\S+)/gm)) add(m[1], m[2]);
  for (const m of text.matchAll(/\$\{([A-Z_]*IMAGE):-([^}]+)\}/g)) add(m[1], m[2]);
  for (const m of text.matchAll(/^\s*([A-Z_]*IMAGE):\s*["']?([^\s"'#]+)/gm)) add(m[1], m[2]);
  return pins;
}

/**
 * The accepted findings in security/trivyignore.yaml. A small reader for the
 * file's own simple layout (two sections of `- id:` items), not general YAML.
 */
export function parseTrivyIgnore(text, now = new Date()) {
  const entries = [];
  let section = "";
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "");
    const sec = /^([a-z]+):/.exec(line);
    if (sec) {
      section = sec[1];
      continue;
    }
    const id = /^\s*-\s+id:\s*(\S+)/.exec(line);
    if (id) {
      current = { section, id: id[1], paths: "", statement: "", expires: "" };
      entries.push(current);
      continue;
    }
    if (!current) continue;
    const kv = /^\s+(paths|statement|expired_at):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const value = kv[2].trim();
    if (kv[1] === "paths") current.paths = value.replace(/[[\]"]/g, "");
    if (kv[1] === "statement") current.statement = value;
    if (kv[1] === "expired_at") current.expires = value;
  }
  return entries.map((e) => ({
    ...e,
    kind: e.expires ? "accepted risk" : "false positive",
    expired: e.expires ? new Date(`${e.expires}T00:00:00Z`) <= now : false,
  }));
}

/** First heading, status line and version line of a policy or procedure. */
export function policyInfo(path, text) {
  const lines = text.split(/\r?\n/);
  const title = (lines.find((l) => /^#\s/.test(l)) ?? "").replace(/^#\s+/, "");
  const id = (/^([A-Z]{2,4}-\d{2,3})\b/.exec(title) ?? [])[1] ?? "";
  // The status may wrap over several lines: **Status: DRAFT — needs ... (x).**
  const status = (/\*\*Status:\s*([^*]+?)\*\*/i.exec(text.slice(0, 3000)) ?? [])[1]?.replace(/\s+/g, " ").replace(/[.\s—-]+$/, "") ?? "";
  const version = (/Version\s+([\d.]+)/.exec(text) ?? [])[1] ?? "";
  const draft = /draft|proposal|not built|design|needs approval/i.test(status);
  return { path, id, title, status: status || "(no status line)", version, draft: status ? draft : null };
}

const PRIVILEGED = /admin|configuration manager/i;

/**
 * One row per account for the access review. `users`: UserSummary[] from
 * GET /api/admin/users; `audit`: entries from GET /api/admin/sign-in-audit.
 */
export function accessReview(users, audit, { now = new Date(), dormantDays = 90, breakGlass = [] } = {}) {
  const lastSignIn = new Map();
  for (const e of audit) {
    if (!["sign_in", "break_glass_sign_in"].includes(e.event)) continue;
    const login = String(e.login).toLowerCase();
    if ((lastSignIn.get(login) ?? 0) < e.at) lastSignIn.set(login, e.at);
  }
  const glass = new Set(breakGlass.map((l) => l.toLowerCase()));
  return users.map((u) => {
    const login = String(u.login).toLowerCase();
    const last = lastSignIn.get(login);
    const days = last ? Math.floor((now.getTime() - last) / DAY) : null;
    const flags = [];
    if (u.profiles.some((p) => PRIVILEGED.test(p))) flags.push("privileged");
    if (glass.has(login)) flags.push("break-glass");
    if (u.status === "enabled" && (days === null || days > dormantDays)) {
      flags.push(days === null ? "no sign-in in audit period" : `dormant > ${dormantDays} days`);
    }
    if (u.status === "enabled" && !u.email) flags.push("no email");
    return {
      login: u.login,
      name: u.name,
      email: u.email,
      type: u.type,
      status: u.status,
      profiles: u.profiles.join("; "),
      lastSignIn: last ? new Date(last).toISOString() : "",
      daysSinceSignIn: days ?? "",
      flags: flags.join("; "),
    };
  });
}

/** Backup folder stamps (20261204T020000Z) to one row per day in [from, to]. */
export function backupDays(stamps, from, to) {
  const byDay = new Map();
  for (const s of stamps) {
    const m = /^(\d{4})(\d{2})(\d{2})T\d{6}Z$/.exec(s);
    if (!m) continue;
    const day = `${m[1]}-${m[2]}-${m[3]}`;
    byDay.set(day, [...(byDay.get(day) ?? []), s]);
  }
  const rows = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += DAY) {
    const day = new Date(t).toISOString().slice(0, 10);
    const list = byDay.get(day) ?? [];
    rows.push({ day, backups: list.length, folders: list.join(" "), result: list.length ? "ok" : "MISSING" });
  }
  return rows;
}

/** `### date — title` session headings of docs/testing/TEST_LOG.md. */
export function testSessions(text) {
  const out = [];
  for (const m of text.matchAll(/^###\s+(\d{4}-\d{2}-\d{2}[^\s]*)\s*(?:\([^)]*\))?\s*[—-]+\s*(.+)$/gm)) {
    out.push({ date: m[1], title: m[2].trim() });
  }
  return out;
}

/** Command-line options. */
export function parseArgs(argv) {
  const opts = { out: "evidence", date: "", reports: "", ci: false, bff: "", aws: false, days: 31 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === "--out") opts.out = next();
    else if (a === "--date") opts.date = next();
    else if (a === "--reports") opts.reports = next();
    else if (a === "--ci") opts.ci = true;
    else if (a === "--bff") opts.bff = next().replace(/\/+$/, "");
    else if (a === "--aws") opts.aws = true;
    else if (a === "--days") opts.days = Number(next());
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new Error(`unknown option ${a}`);
  }
  if (opts.date && !/^\d{4}-\d{2}-\d{2}$/.test(opts.date)) throw new Error("--date must be YYYY-MM-DD");
  if (!Number.isInteger(opts.days) || opts.days < 1 || opts.days > 400) throw new Error("--days must be 1-400");
  return opts;
}
