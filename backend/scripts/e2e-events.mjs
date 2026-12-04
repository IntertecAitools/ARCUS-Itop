/**
 * Event management end to end (FUN-05), against a running BFF with event
 * intake on (EVENTS_TOKEN) and the local system of record:
 *
 *   - a monitoring fault posted to /api/events/ingest becomes one incident
 *     (origin "monitoring", urgency and impact from the severity);
 *   - repeats of the same fault within the correlation window add a log
 *     entry to that incident instead of opening another;
 *   - an "ok" event logs that the fault cleared;
 *   - a second, different fault opens its own incident.
 *
 * The incidents it opens are deleted at the end, pass or fail.
 *
 *   npm run e2e:events                       BFF on http://127.0.0.1:4010
 *   E2E_BFF=http://127.0.0.1:4000 npm run e2e:events
 *
 * Reads EVENTS_TOKEN and the service account (ITOP_*) from backend/.env, or
 * E2E_EVENTS_TOKEN. The BFF's worker must be on (EVENTS_WORKER not "off").
 */
import fs from "node:fs";

const ENV_FILE = new URL("../.env", import.meta.url);
const env = Object.fromEntries(
  (fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, "utf8") : "")
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => {
      const i = l.indexOf("=");
      return [l.slice(0, i), l.slice(i + 1).replace(/^["']|["']$/g, "")];
    }),
);
const BFF = (process.env.E2E_BFF ?? "http://127.0.0.1:4010").replace(/\/+$/, "");
const TOKEN = process.env.E2E_EVENTS_TOKEN ?? env.EVENTS_TOKEN ?? "";
const ITOP = (env.ITOP_BASE_URL ?? "http://localhost:8080").replace(/\/+$/, "");
const RUN = `e2e${Date.now().toString(36)}`;
const SOURCE = `practice-${RUN}`;

if (!TOKEN) {
  console.error("No event token: set EVENTS_TOKEN in backend/.env (the BFF's) or E2E_EVENTS_TOKEN.");
  process.exit(2);
}

let passed = 0;
const failures = [];
const opened = new Set();

function check(name, ok, detail = "") {
  if (ok) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? `: ${detail}` : ""}`);
  }
}

async function itop(payload) {
  const body = new URLSearchParams({ auth_user: env.ITOP_USER ?? "", auth_pwd: env.ITOP_PASSWORD ?? "", json_data: JSON.stringify(payload) });
  const res = await fetch(`${ITOP}/webservices/rest.php?version=1.4`, { method: "POST", body });
  const json = await res.json();
  if (json.code !== 0) throw new Error(`engine: ${json.message}`);
  return Object.values(json.objects ?? {}).map((o) => ({ id: Number(o.key), ...o.fields }));
}

const incidentsOfRun = () =>
  itop({
    operation: "core/get",
    class: "Incident",
    key: `SELECT Incident WHERE title LIKE '%${SOURCE}%'`,
    output_fields: "id,ref,title,origin,urgency,impact,public_log,private_log,status",
  });

async function post(events) {
  const res = await fetch(`${BFF}/api/events/ingest`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ events }),
  });
  return res.status;
}

/** Waits until `test` holds on this run's incidents (the worker drains every few seconds). */
async function until(test, ms = 30_000) {
  const end = Date.now() + ms;
  let last = [];
  while (Date.now() < end) {
    last = await incidentsOfRun();
    for (const i of last) opened.add(i.id);
    if (test(last)) return last;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  return last;
}

const logText = (i) => JSON.stringify([i.public_log, i.private_log]);

try {
  console.log(`Event management practice run ${RUN} against ${BFF}`);
  const fault = { source: SOURCE, resource: "db01", title: "Disk /var 91% full", severity: "major" };

  check("a fault is accepted (202)", (await post([fault])) === 202);
  let found = await until((list) => list.length >= 1);
  check("the fault opened one incident", found.length === 1, `found ${found.length}`);
  const incident = found[0];
  if (incident) {
    check("its origin is monitoring", incident.origin === "monitoring", incident.origin);
    check("major gives urgency 2, impact 2", incident.urgency === "2" && incident.impact === "2", `${incident.urgency}/${incident.impact}`);
  }

  await post([{ ...fault, title: "Disk /var 95% full" }, { ...fault, title: "Disk /var 97% full", severity: "critical" }]);
  found = await until((list) => list.length >= 1 && /more monitoring event/.test(logText(list[0])));
  check("repeats within the window add to the same incident", found.length === 1 && /more monitoring event/.test(logText(found[0] ?? {})));

  await post([{ ...fault, title: "Disk /var 60% full", severity: "ok" }]);
  found = await until((list) => /fault cleared/.test(logText(list[0] ?? {})));
  check("an ok event logs that the fault cleared", /fault cleared/.test(logText(found[0] ?? {})));

  await post([{ source: SOURCE, resource: "web01", title: "HTTP 5xx rate high", severity: "critical" }]);
  found = await until((list) => list.length >= 2);
  check("a different fault opens its own incident", found.length === 2, `found ${found.length}`);
  const web = found.find((i) => /5xx/.test(i.title));
  check("critical gives urgency 1, impact 1", web?.urgency === "1" && web?.impact === "1", `${web?.urgency}/${web?.impact}`);
} catch (error) {
  failures.push(`run: ${error.message}`);
  console.log(`  FAIL  ${error.message}`);
} finally {
  for (const id of opened) {
    await itop({ operation: "core/delete", class: "Incident", key: id, comment: "e2e-events cleanup" }).catch((e) =>
      console.log(`  cleanup of Incident ${id} failed: ${e.message}`),
    );
  }
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
