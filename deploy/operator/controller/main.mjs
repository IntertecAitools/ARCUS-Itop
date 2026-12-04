// Day-2 operator for Arcus: the loop (SKELETON - NEVER RUN AGAINST A CLUSTER).
// docs/deployment/operator-design.md says what is missing before this is a product:
// watches instead of polling, leader election, events, a container image, metrics.
//
//   ARCUS_NAMESPACE=arcus ARCUS_CHART=/chart node main.mjs
//
// It shells out to kubectl and helm (both in the operator image) so the decision
// logic in reconcile.mjs stays free of client libraries and easy to test.
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { plan } from "./reconcile.mjs";

const NS = process.env.ARCUS_NAMESPACE ?? "arcus";
const CHART = process.env.ARCUS_CHART ?? "/chart";
const PERIOD_MS = Number(process.env.ARCUS_RESYNC_SECONDS ?? 60) * 1000;

const run = (cmd, args, input) => execFileSync(cmd, args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });
const kubectl = (...args) => run("kubectl", ["-n", NS, ...args]);
const json = (...args) => JSON.parse(kubectl(...args, "-o", "json"));

function observe(name) {
  let release = null;
  try {
    const list = JSON.parse(run("helm", ["list", "-n", NS, "-a", "-o", "json", "--filter", `^${name}$`]));
    if (list[0]) release = { version: list[0].app_version, status: list[0].status };
  } catch { /* no release */ }
  const jobs = json("get", "jobs", "-l", `app.kubernetes.io/instance=${name}`).items;
  const runningJobs = jobs.filter((j) => !j.status?.succeeded && !j.status?.failed).map((j) => j.metadata.name);
  const replicas = {};
  for (const c of ["web", "bff", "engine"]) {
    try { replicas[c] = json("get", "deployment", `${name}-arcus-${c}`).status?.readyReplicas ?? 0; } catch { /* not yet */ }
  }
  // TODO: list backups. The chart's CronJob writes <stamp>/ directories into the backup
  // volume; the operator needs an index (a ConfigMap the backup job updates, or the
  // object store listing once backups go to object storage).
  return { release, backups: [], runningJobs, replicas, now: new Date().toISOString() };
}

function act(name, action) {
  const values = () => {
    const dir = mkdtempSync(join(tmpdir(), "arcus-"));
    const f = join(dir, "values.json");
    writeFileSync(f, JSON.stringify(action.values ?? {}));
    return f;
  };
  switch (action.type) {
    case "helmInstall":
    case "helmUpgrade":
      run("helm", ["upgrade", "--install", name, CHART, "-n", NS, "-f", values(), "--set", `engine.image.tag=${action.version}`,
        "--set", `web.image.tag=${action.version}`, "--set", `bff.image.tag=${action.version}`, "--wait", "--timeout", "20m"]);
      break;
    case "backupJob":
      kubectl("create", "job", `${name}-backup-op-${Date.now()}`, `--from=cronjob/${name}-arcus-backup`);
      break;
    case "scaleToZero":
      for (const c of action.components) {
        try { kubectl("scale", `deployment/${name}-arcus-${c}`, "--replicas=0"); } catch { /* absent */ }
      }
      // TODO: suspend the HPAs first, or they scale straight back up.
      break;
    case "restoreJob":
      // TODO: a Job from a restore template (docker/backup/restore.sh with the engine
      // volume read-write), then a helm upgrade to bring the components back.
      throw new Error("restoreJob not implemented in the skeleton");
    case "markRestoreHandled":
    case "setStatus":
      // TODO: patch the status subresource (kubectl patch --subresource=status).
      break;
    case "wait":
      break;
    default:
      throw new Error(`unknown action ${action.type}`);
  }
}

async function loop() {
  for (;;) {
    for (const r of json("get", "arcusinstallations").items) {
      const name = r.metadata.name;
      try {
        const p = plan(r, observe(name));
        console.log(JSON.stringify({ name, phase: p.phase, actions: p.actions.map((a) => a.type) }));
        for (const a of p.actions) act(name, a);
        kubectl("patch", "arcusinstallation", name, "--subresource=status", "--type=merge", "-p",
          JSON.stringify({ status: { phase: p.phase, conditions: p.conditions, observedGeneration: r.metadata.generation } }));
      } catch (err) {
        console.error(JSON.stringify({ name, error: String(err) }));
      }
    }
    await new Promise((r) => setTimeout(r, PERIOD_MS));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) void loop();
