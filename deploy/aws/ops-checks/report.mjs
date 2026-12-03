// The daily backup report (readiness BKP-06): what is in the backup bucket,
// the disk snapshots, and the alarms now firing, as one plain-text email.
// Pure: the AWS answers are passed in, so the tests need no AWS.

const STAMP = /^20\d{6}T\d{6}Z$/;
export const REQUIRED_FILES = ["itop.sql.gz", "arcus_bff.sql.gz", "itop-files.tar.gz"];
export const MAX_AGE_HOURS = 26;

export function stampDate(stamp) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(stamp);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}

function hours(from, to) {
  return Math.round(((to - from) / 3_600_000) * 10) / 10;
}

function size(bytes) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * folders: the backup folder names in S3 (daily/<stamp>/)
 * newestFiles: [{ name, bytes }] in the newest folder
 * snapshots: [{ id, startTime: Date, state }]
 * alarmsFiring: [alarm name]
 */
export function buildReport({ project, bucket, folders, newestFiles, snapshots, alarmsFiring, now = new Date() }) {
  const problems = [];
  const stamps = folders.filter((f) => STAMP.test(f)).sort();
  const newest = stamps.at(-1);
  const lines = [];

  lines.push(`Backups in s3://${bucket}/daily/: ${stamps.length} folders`);
  if (!newest) {
    problems.push("no backup in S3 at all");
  } else {
    const age = hours(stampDate(newest), now);
    lines.push(`Newest: ${newest} (${age} hours ago)`);
    if (age > MAX_AGE_HOURS) problems.push(`newest backup in S3 is ${age} hours old (limit ${MAX_AGE_HOURS})`);
    for (const required of REQUIRED_FILES) {
      const file = newestFiles.find((f) => f.name === required);
      if (!file) problems.push(`${newest} has no ${required}`);
      else if (file.bytes === 0) problems.push(`${newest}/${required} is empty`);
      lines.push(`  ${required.padEnd(18)} ${file ? size(file.bytes) : "MISSING"}`);
    }
    const total = newestFiles.reduce((sum, f) => sum + f.bytes, 0);
    lines.push(`  ${"total".padEnd(18)} ${size(total)}`);
    lines.push(`Oldest kept: ${stamps[0]}`);
  }

  lines.push("");
  const done = snapshots.filter((s) => s.state === "completed").sort((a, b) => a.startTime - b.startTime);
  lines.push(`Disk snapshots: ${done.length} completed, ${snapshots.length - done.length} other`);
  const lastSnap = done.at(-1);
  if (!lastSnap) {
    problems.push("no completed disk snapshot");
  } else {
    const age = hours(lastSnap.startTime, now);
    lines.push(`Newest: ${lastSnap.id}, ${lastSnap.startTime.toISOString()} (${age} hours ago)`);
    if (age > MAX_AGE_HOURS) problems.push(`newest disk snapshot is ${age} hours old (limit ${MAX_AGE_HOURS})`);
  }
  for (const s of snapshots.filter((x) => x.state === "error")) problems.push(`snapshot ${s.id} failed`);

  lines.push("");
  lines.push(alarmsFiring.length ? `Alarms firing now: ${alarmsFiring.join(", ")}` : "Alarms firing now: none");

  const ok = problems.length === 0;
  const day = now.toISOString().slice(0, 10);
  const subject = `[${project}] Daily backup report ${day}: ${ok ? "OK" : "PROBLEM"}`;
  const body = [
    ok ? "Everything is as expected." : `PROBLEMS:\n${problems.map((p) => `  - ${p}`).join("\n")}`,
    "",
    ...lines,
    "",
    "Restore steps: deploy/aws/README.md, \"Restoring a backup\".",
  ].join("\n");
  return { ok, subject: subject.slice(0, 99), body, problems };
}
