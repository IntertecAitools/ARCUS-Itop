/**
 * The practice-script runner's pure parts (practice-run.mjs), kept apart so
 * test/practice-run.test.ts checks them without running anything.
 */

/** Every ITIL practice with an end-to-end script, in the order a release check runs them. */
export const PRACTICES = [
  { id: "incidents", practice: "Incident management", script: "e2e-incidents.mjs" },
  { id: "events", practice: "Event management", script: "e2e-events.mjs" },
  { id: "problems", practice: "Problem management", script: "e2e-problems.mjs" },
  { id: "rca", practice: "Problem: root cause", script: "e2e-rca.mjs" },
  { id: "changes", practice: "Change enablement", script: "e2e-changes.mjs" },
  { id: "requests", practice: "Service request management", script: "e2e-requests.mjs" },
  { id: "approvals", practice: "Service request: approvals", script: "e2e-approvals.mjs" },
  { id: "knowledge", practice: "Knowledge management", script: "e2e-change-knowledge.mjs" },
  { id: "sla", practice: "Service level management", script: "e2e-sla.mjs" },
  { id: "business-hours", practice: "Service level: calendars", script: "e2e-business-hours.mjs" },
  { id: "dispatch", practice: "Service desk: dispatch", script: "e2e-dispatch.mjs" },
  { id: "auto-close", practice: "Service desk: closure", script: "e2e-auto-close.mjs" },
  { id: "data-import", practice: "Configuration: data import", script: "e2e-data-import.mjs" },
];

/**
 * A script's outcome from its exit and output. Scripts print
 * "N passed, M failed" last; exit 2 means a requirement was missing.
 */
export function summarise(code, signal, output) {
  const counts = [...String(output).matchAll(/(\d+) passed, (\d+) failed/g)].pop();
  const passed = counts ? Number(counts[1]) : 0;
  const failed = counts ? Number(counts[2]) : 0;
  const lastLine = String(output).trim().split(/\r?\n/).filter(Boolean).pop() ?? "";
  if (signal) return { result: "failed", passed, failed, note: `stopped (${signal}): timed out` };
  if (code === 2 && !counts) return { result: "not run", passed, failed, note: lastLine.slice(0, 200) };
  if (code === 0) return { result: "passed", passed, failed, note: "" };
  const failing = [...String(output).matchAll(/^\s*FAIL\s+(.+)$/gm)].map((m) => m[1].trim()).slice(0, 5);
  return { result: "failed", passed, failed, note: (failing.join("; ") || lastLine).slice(0, 300) };
}

const cell = (text) => String(text).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

/** The run's Markdown record. */
export function renderRecord({ startedAt, finishedAt, rc, branch, commit, bff, results }) {
  const ran = results.filter((r) => r.result !== "not run");
  const failedCount = results.filter((r) => r.result === "failed").length;
  const verdict = ran.length === 0 ? "NOTHING RAN" : failedCount ? `FAILED (${failedCount} practice${failedCount === 1 ? "" : "s"})` : "PASSED";
  const lines = [
    `# Practice run ${startedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
    "",
    `- Release candidate: ${rc || "(not given)"}`,
    `- Code: ${branch}@${commit}`,
    `- BFF: ${bff}`,
    `- Duration: ${Math.round((finishedAt - startedAt) / 1000)} s`,
    `- Result: **${verdict}**, ${ran.length} of ${results.length} practices ran`,
    "",
    "| Practice | Script | Result | Checks passed | Checks failed | Time | Notes |",
    "|---|---|---|---|---|---|---|",
    ...results.map(
      (r) =>
        `| ${cell(r.practice)} | \`${cell(r.script)}\` | ${r.result} | ${r.passed} | ${r.failed} | ${r.seconds ?? 0} s | ${cell(r.note || "")} |`,
    ),
    "",
  ];
  return lines.join("\n");
}
