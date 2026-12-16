/**
 * The out-of-the-box configuration (FUN-04) from the command line:
 *
 *   npm run baseline -- apply [--org 12] [--no-notifications]
 *   npm run baseline -- notifications            only the notification rules
 *   npm run baseline -- show                     what it holds, changes nothing
 *
 * In production, in the bff container: node dist/cli/baseline.js apply.
 * Safe to repeat: only what is missing is created. Or set
 * BASELINE_ON_START=on to apply it at every start of a fresh installation.
 */
import { loadConfig } from "../config/env.js";
import { runAsServiceAccount } from "../core/request-context.js";
import { buildServices } from "../services.js";
import { ARTICLES, CATALOG, NOTIFICATION_TEMPLATES, SLA_TEMPLATES } from "../platform/baseline/content.js";

const [command, ...args] = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

async function main(): Promise<void> {
  if (command === "show") {
    console.log(`SLAs: ${SLA_TEMPLATES.map((s) => `${s.name} (${s.targets.length} targets)`).join(", ")}`);
    console.log(`Services: ${CATALOG.map((s) => `${s.name.en} (${s.items.length})`).join(", ")}`);
    console.log(`Articles: ${ARTICLES.length}, of which known issues: ${ARTICLES.filter((a) => a.category === "known_issues").length}`);
    console.log(`Notification rules: ${NOTIFICATION_TEMPLATES.map((t) => t.name).join(", ")}`);
    return;
  }
  if (command === "notifications") {
    const services = buildServices(loadConfig());
    const { created, existing } = await runAsServiceAccount(() => services.baseline.applyNotificationRules());
    console.log(`Notification rules created: ${created.length ? created.join(", ") : "none"}. Already there: ${existing.length}.`);
    process.exit(0);
  }
  if (command !== "apply") {
    console.error("Usage: baseline apply [--org <id>] [--no-notifications] | baseline notifications | baseline show");
    process.exit(2);
  }
  const config = loadConfig();
  const services = buildServices(config);
  const org = flag("org") ?? config.defaultOrgId;
  const report = await runAsServiceAccount(() =>
    services.baseline.apply({ ...(org ? { orgId: Number(org) } : {}), notifications: !args.includes("--no-notifications") }),
  );
  console.log(`Baseline applied to organisation ${report.orgId}.`);
  console.table(
    [...new Set([...Object.keys(report.created), ...Object.keys(report.existing)])].map((cls) => ({
      record: cls,
      created: report.created[cls] ?? 0,
      "already there": report.existing[cls] ?? 0,
    })),
  );
  console.log(`Arabic texts stored: ${report.translations}. Notification rules: ${report.notifications}${report.notificationsNote ? ` (${report.notificationsNote})` : ""}.`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
