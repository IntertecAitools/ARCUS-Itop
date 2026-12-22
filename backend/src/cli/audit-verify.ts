/**
 * Checks the audit trail's hash chain (SEC-15) in the BFF database.
 *
 *   npm run audit:verify
 *   docker compose -f docker/docker-compose.prod.yml exec bff node dist/cli/audit-verify.js   (production)
 *
 * Reads SESSION_DB_HOST / _PORT / _NAME / _USER / _PASSWORD and, when the
 * trail is keyed, AUDIT_TRAIL_KEY. Prints how many entries were checked and
 * exits 0 when the chain is whole; otherwise names the first entry that no
 * longer matches and exits 1.
 */
import { MySqlAuditTrail } from "../platform/audit-trail/audit-trail.js";
import { createDbPool } from "../shared/mysql-pool.js";

const env = (name: string, fallback?: string) => {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`${name} is not set.`);
  return value;
};

const pool = createDbPool({
  host: env("SESSION_DB_HOST", "127.0.0.1"),
  port: Number(env("SESSION_DB_PORT", "3306")),
  user: env("SESSION_DB_USER"),
  password: env("SESSION_DB_PASSWORD"),
  database: env("SESSION_DB_NAME"),
  connectionLimit: 1,
});

try {
  const key = process.env["AUDIT_TRAIL_KEY"] || undefined;
  const result = await new MySqlAuditTrail(pool, key).verify();
  if (result.ok) {
    console.log(`Audit trail intact: ${result.checked} entries checked${result.lastSeq ? `, head at #${result.lastSeq}` : ""}${key ? " (keyed)" : ""}.`);
  } else {
    console.error(`Audit trail BROKEN at entry #${result.brokenAt}: ${result.reason}. ${result.checked} entries before it are intact.`);
    process.exitCode = 1;
  }
} finally {
  await pool.end();
}
