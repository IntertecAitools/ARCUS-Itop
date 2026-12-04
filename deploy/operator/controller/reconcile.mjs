// Day-2 operator for Arcus: the decision logic (SKELETON, docs/deployment/operator-design.md).
//
// plan() is pure: given the ArcusInstallation, its status and what is observed in the
// cluster, it returns the ordered actions for one reconcile pass. main.mjs carries
// them out with helm and kubectl. Only plan() is tested (reconcile.test.mjs);
// main.mjs has never run against a cluster.
//
// One action per pass for anything that changes data (backup, upgrade, restore): the
// next pass observes the result before doing more. That keeps a crash between two
// steps safe: the plan is recomputed from what is really there.

/** @typedef {{ id: string, at: string }} Backup */
/**
 * @typedef {{
 *   release: null | { version: string, status: "deployed" | "failed" | "pending-install" | "pending-upgrade" | "pending-rollback" | "uninstalling" },
 *   backups: Backup[],
 *   runningJobs: string[],
 *   replicas: { web?: number, bff?: number, engine?: number },
 *   now: string,
 * }} Observed
 */

const HOUR = 3_600_000;

export function plan(resource, observed) {
  const spec = resource.spec ?? {};
  const status = resource.status ?? {};
  const actions = [];
  const conditions = [];
  const want = String(spec.version ?? "");

  if (!want) return { phase: "Degraded", actions: [], conditions: [cond("Valid", "False", "NoVersion", "spec.version is required")] };
  if (spec.paused) return { phase: "Paused", actions: [], conditions: [] };

  // A backup, upgrade or restore Job is running: wait for it.
  if (observed.runningJobs.length > 0) {
    return { phase: phaseForJobs(observed.runningJobs), actions: [{ type: "wait", reason: `job running: ${observed.runningJobs.join(", ")}` }], conditions };
  }

  const rel = observed.release;
  if (rel && rel.status.startsWith("pending")) {
    return { phase: "Degraded", actions: [{ type: "wait", reason: `helm release is ${rel.status}` }], conditions };
  }

  // 1. Restore: explicit, one-shot, destructive. Takes precedence over everything else.
  const restore = spec.restore;
  if (restore?.requestId && restore.requestId !== status.handledRestoreRequest) {
    if (!observed.backups.some((b) => b.id === restore.backupId)) {
      return {
        phase: "Degraded",
        actions: [{ type: "markRestoreHandled", requestId: restore.requestId, outcome: "failed" }],
        conditions: [cond("Restored", "False", "BackupNotFound", `no backup ${restore.backupId}`)],
      };
    }
    return {
      phase: "Restoring",
      actions: [
        { type: "scaleToZero", components: ["web", "bff", "worker", "engine"] },
        { type: "restoreJob", backupId: restore.backupId },
        { type: "markRestoreHandled", requestId: restore.requestId, outcome: "started" },
      ],
      conditions,
    };
  }

  const values = buildValues(spec);

  // 2. First install.
  if (!rel) {
    return { phase: "Installing", actions: [{ type: "helmInstall", version: want, values }], conditions };
  }

  // 3. Upgrade, with a backup first unless switched off.
  if (rel.version !== want) {
    const backupFirst = spec.upgrade?.backupFirst !== false;
    if (backupFirst && status.upgradeBackupFor !== want) {
      return {
        phase: "BackingUp",
        actions: [{ type: "backupJob", reason: `before upgrade ${rel.version} -> ${want}` }, { type: "setStatus", upgradeBackupFor: want }],
        conditions,
      };
    }
    return { phase: "Upgrading", actions: [{ type: "helmUpgrade", version: want, values }], conditions };
  }

  if (rel.status === "failed") {
    // No automatic rollback: an upgrade may have migrated the database.
    return { phase: "Degraded", actions: [], conditions: [cond("Ready", "False", "ReleaseFailed", "helm release failed; see the operator design, \"Failed upgrade\"")] };
  }

  // 4. Scale drift: re-apply the values (the chart sets HPA minimums / replicas).
  for (const c of ["web", "bff", "engine"]) {
    const w = spec.scale?.[c];
    if (w && observed.replicas[c] !== undefined && observed.replicas[c] < w) {
      actions.push({ type: "helmUpgrade", version: want, values, reason: `scale ${c} to ${w}` });
      break;
    }
  }

  // 5. Backup freshness (the chart's CronJob takes them; the operator watches).
  const maxAge = (spec.backup?.maxAgeHours ?? 26) * HOUR;
  const newest = [...observed.backups].sort((a, b) => b.at.localeCompare(a.at))[0];
  if (!newest) conditions.push(cond("BackupFresh", "False", "NoBackup", "no backup yet"));
  else if (Date.parse(observed.now) - Date.parse(newest.at) > maxAge) conditions.push(cond("BackupFresh", "False", "BackupStale", `newest backup ${newest.id}`));
  else conditions.push(cond("BackupFresh", "True", "Recent", `newest backup ${newest.id}`));

  conditions.push(cond("Ready", "True", "Deployed", `version ${want}`));
  return { phase: "Ready", actions, conditions };
}

/** Helm values: the user's values plus what the operator's own fields decide. */
export function buildValues(spec) {
  const v = structuredClone(spec.values ?? {});
  const set = (path, value) => {
    let o = v;
    for (const k of path.slice(0, -1)) o = o[k] ??= {};
    o[path.at(-1)] = value;
  };
  for (const c of ["web", "bff", "engine"]) {
    const n = spec.scale?.[c];
    if (n) {
      set([c, "replicaCount"], n);
      set([c, "autoscaling", "minReplicas"], n);
    }
  }
  if (spec.backup?.schedule) set(["backup", "schedule"], spec.backup.schedule);
  if (spec.backup?.keepDays) set(["backup", "keepDays"], spec.backup.keepDays);
  return v;
}

function phaseForJobs(jobs) {
  if (jobs.some((j) => j.includes("restore"))) return "Restoring";
  if (jobs.some((j) => j.includes("backup"))) return "BackingUp";
  return "Upgrading";
}

function cond(type, status, reason, message) {
  return { type, status, reason, message };
}
