#!/usr/bin/env node
/**
 * Large-history generator (PRF-05): grows a perf-seed.mjs database to millions
 * of tickets and ~100,000 CIs by cloning, inside MySQL, the records the seed
 * made through the engine's REST API.
 *
 * Why clone instead of seed: the REST API creates ~4 tickets a second on the
 * test laptop (docs/performance.md), so 2,000,000 tickets would take six days.
 * Cloning the seeded rows (valid, made by the engine itself) with new ids runs
 * at thousands of rows a second, and keeps every column the engine expects:
 * the column lists are read from information_schema at run time.
 *
 * Each copy k of the template (every ticket and CI that existed at the first
 * run):
 *   - gets new ids (template id + the table's current highest id) on every
 *     table of the class hierarchy (ticket, ticket_request, change,
 *     change_normal, …; functionalci, physicaldevice, pc, …), on the tickets'
 *     CI links and on the history (priv_changeop*), which follow the new ids;
 *   - tickets: dates moved into the past, spread over --years; closed when
 *     moved more than 30 days back (old tickets are closed in real life, so
 *     open queues do not grow with history); ref "<prefix>-H<id>";
 *   - CIs: name "<name>-H<k>".
 *
 * Writes SQL to stdout; pipe it into the perf database's mysql client:
 *
 *   node scripts/perf-history.mjs --tickets 2000000 --cis 100000 --years 2 \
 *     | docker exec -i arcus-perf-db-1 mysql -uroot -p<root> itop_perf
 *
 * The SQL stops unless the database name contains "perf" (--database-check
 * changes the word): never run it against itop_prod or production.
 * Re-running with bigger numbers adds copies; with the same numbers, nothing.
 *
 * Not cloned: attachments, contacts linked to tickets, work orders, CI-to-CI
 * links. The engine's own counters (ticket numbering) are untouched.
 */

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const TICKETS = Number(arg('tickets', '2000000'));
const CIS = Number(arg('cis', '100000'));
const YEARS = Number(arg('years', '2'));
const DB_CHECK = arg('database-check', 'perf');
const PREFIX = arg('table-prefix', '');

if (!Number.isInteger(TICKETS) || !Number.isInteger(CIS) || !(YEARS > 0)) {
  console.error('Usage: perf-history.mjs --tickets N --cis N [--years 2] [--table-prefix p_] [--database-check perf]');
  process.exit(2);
}

/** The tables of each hierarchy, root first (iTop datamodel: <db_table> of each class). */
const TICKET_FAMILY = ['ticket', 'ticket_request', 'ticket_incident', 'ticket_problem', 'change', 'change_approved', 'change_normal', 'change_routine', 'change_emergency'];
const CI_FAMILY = ['functionalci', 'physicaldevice', 'connectableci', 'datacenterdevice', 'telephonyci', 'pc', 'server', 'networkdevice', 'printer', 'mobilephone', 'applicationsolution'];
const TICKET_CLASSES = 'UserRequest,Incident,Problem,NormalChange,RoutineChange,EmergencyChange';
const CI_CLASSES = 'PC,Server,NetworkDevice,Printer,MobilePhone,ApplicationSolution';

const t = (name) => `${PREFIX}${name}`;
const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
const csv = (xs) => xs.map(t).join(',');

/** SQL text, with backticks written as \` in the template. */
const sql = (strings, ...values) => String.raw(strings, ...values).replace(/\\`/g, '`');

process.stdout.write(sql`
-- perf-history.mjs: up to ${TICKETS} tickets and ${CIS} CIs, history spread over ${YEARS} years.
SET SESSION sql_mode = '';
SET SESSION group_concat_max_len = 1000000;
SET SESSION unique_checks = 0;
SET SESSION foreign_key_checks = 0;

DROP PROCEDURE IF EXISTS arcus_perf_clone;
DROP PROCEDURE IF EXISTS arcus_perf_copy;
DROP PROCEDURE IF EXISTS arcus_perf_history;
DELIMITER //

-- Copies the rows of one table matching p_where.
--   p_off      added to id
--   p_key_off  added to ticket_id (CI links) or objkey (history)
--   p_days     days every date and datetime moves back
--   p_close    1: status and operational_status become 'closed', close_date is set
--   p_suffix   appended to name (CIs)
--   p_ref      1: ref becomes <prefix>-H<new id> (tickets)
CREATE PROCEDURE arcus_perf_clone(IN p_table VARCHAR(64), IN p_where TEXT, IN p_off BIGINT, IN p_key_off BIGINT,
                                  IN p_days INT, IN p_close TINYINT, IN p_suffix VARCHAR(16), IN p_ref TINYINT)
BEGIN
  DECLARE v_cols TEXT;
  DECLARE v_sel TEXT;
  SELECT GROUP_CONCAT(CONCAT('\`', column_name, '\`') ORDER BY ordinal_position),
         GROUP_CONCAT(
           CASE
             WHEN column_name = 'id' THEN CONCAT('\`id\` + ', p_off)
             WHEN p_ref = 1 AND column_name = 'ref'
               THEN CONCAT('CONCAT(LEFT(\`ref\`, LOCATE(''-'', \`ref\`)), ''H'', \`id\` + ', p_off, ')')
             WHEN column_name IN ('ticket_id', 'objkey') AND p_key_off <> 0 THEN CONCAT('\`', column_name, '\` + ', p_key_off)
             WHEN p_close = 1 AND column_name IN ('status', 'operational_status') THEN '''closed'''
             WHEN p_close = 1 AND column_name = 'close_date'
               THEN CONCAT('DATE_SUB(COALESCE(\`close_date\`, DATE_ADD(\`start_date\`, INTERVAL 1 DAY)), INTERVAL ', p_days, ' DAY)')
             WHEN data_type IN ('datetime', 'date', 'timestamp') AND p_days <> 0
               THEN CONCAT('DATE_SUB(\`', column_name, '\`, INTERVAL ', p_days, ' DAY)')
             WHEN p_suffix <> '' AND column_name = 'name' THEN CONCAT('CONCAT(\`name\`, ''', p_suffix, ''')')
             ELSE CONCAT('\`', column_name, '\`')
           END ORDER BY ordinal_position)
    INTO v_cols, v_sel
    FROM information_schema.columns
   WHERE table_schema = DATABASE() AND table_name = p_table;
  IF v_cols IS NOT NULL THEN
    SET @arcus_sql = CONCAT('INSERT INTO \`', p_table, '\` (', v_cols, ') SELECT ', v_sel, ' FROM \`', p_table, '\` WHERE ', p_where);
    PREPARE s FROM @arcus_sql;
    EXECUTE s;
    DEALLOCATE PREPARE s;
  END IF;
END //

-- One copy of a hierarchy: its tables, its CI links (tickets), its history. One transaction.
CREATE PROCEDURE arcus_perf_copy(IN p_kind VARCHAR(8), IN p_k INT, IN p_days INT)
BEGIN
  DECLARE v_done INT DEFAULT 0;
  DECLARE v_table VARCHAR(64);
  DECLARE v_root VARCHAR(64);
  DECLARE v_family TEXT;
  DECLARE v_classes TEXT;
  DECLARE v_tmax BIGINT; DECLARE v_lmax BIGINT; DECLARE v_omax BIGINT;
  DECLARE v_off BIGINT; DECLARE v_loff BIGINT; DECLARE v_ooff BIGINT;
  DECLARE v_close TINYINT DEFAULT IF(p_kind = 'tickets' AND p_days > 30, 1, 0);
  DECLARE c CURSOR FOR
    SELECT table_name FROM information_schema.tables
     WHERE table_schema = DATABASE() AND FIND_IN_SET(table_name, v_family)
     ORDER BY FIND_IN_SET(table_name, v_family);
  DECLARE o CURSOR FOR
    SELECT table_name FROM information_schema.tables
     WHERE table_schema = DATABASE() AND table_name LIKE ${q(t('priv_changeop') + '%')}
     ORDER BY table_name = ${q(t('priv_changeop'))} DESC, table_name;
  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;

  SET v_family = IF(p_kind = 'tickets', ${q(csv(TICKET_FAMILY))}, ${q(csv(CI_FAMILY))});
  SET v_classes = IF(p_kind = 'tickets', ${q(TICKET_CLASSES)}, ${q(CI_CLASSES)});
  SET v_root = IF(p_kind = 'tickets', ${q(t('ticket'))}, ${q(t('functionalci'))});
  SELECT template_max, lnk_max, op_max INTO v_tmax, v_lmax, v_omax FROM arcus_perf_history_state WHERE kind = p_kind;

  START TRANSACTION;
  -- New ids start past the highest id in the table now: no clash with the
  -- engine's own records, whenever they were made.
  SET @arcus_sql = CONCAT('SELECT COALESCE(MAX(id), 0) INTO @arcus_max FROM \`', v_root, '\`');
  PREPARE s FROM @arcus_sql; EXECUTE s; DEALLOCATE PREPARE s;
  SET v_off = @arcus_max;
  OPEN c;
  copy_tables: LOOP
    FETCH c INTO v_table;
    IF v_done = 1 THEN LEAVE copy_tables; END IF;
    CALL arcus_perf_clone(v_table, CONCAT('id <= ', v_tmax), v_off, 0, IF(p_kind = 'tickets', p_days, 0), v_close,
                          IF(p_kind = 'cis', CONCAT('-H', p_k), ''), IF(p_kind = 'tickets', 1, 0));
  END LOOP;
  CLOSE c;

  IF p_kind = 'tickets' AND v_lmax > 0 THEN
    SELECT COALESCE(MAX(id), 0) INTO v_loff FROM \`${t('lnkfunctionalcitoticket')}\`;
    CALL arcus_perf_clone(${q(t('lnkfunctionalcitoticket'))}, CONCAT('id <= ', v_lmax, ' AND ticket_id <= ', v_tmax),
                          v_loff, v_off, 0, 0, '', 0);
  END IF;

  IF v_omax > 0 THEN
    SELECT COALESCE(MAX(id), 0) INTO v_ooff FROM \`${t('priv_changeop')}\`;
    -- The template's operations on these classes. Snapshotted first: the copy
    -- adds rows to the very table the condition reads.
    DROP TEMPORARY TABLE IF EXISTS arcus_perf_ops;
    SET @arcus_sql = CONCAT('CREATE TEMPORARY TABLE arcus_perf_ops (id BIGINT PRIMARY KEY) SELECT id FROM \`', ${q(t('priv_changeop'))},
                            '\` WHERE id <= ', v_omax, ' AND objkey <= ', v_tmax, ' AND FIND_IN_SET(objclass, ''', v_classes, ''')');
    PREPARE s FROM @arcus_sql; EXECUTE s; DEALLOCATE PREPARE s;
    SET v_done = 0;
    OPEN o;
    copy_ops: LOOP
      FETCH o INTO v_table;
      IF v_done = 1 THEN LEAVE copy_ops; END IF;
      -- Only the root table has objkey; its subclass tables share its ids.
      CALL arcus_perf_clone(v_table, 'id IN (SELECT id FROM arcus_perf_ops)', v_ooff,
                            IF(v_table = ${q(t('priv_changeop'))}, v_off, 0), IF(p_kind = 'tickets', p_days, 0), 0, '', 0);
    END LOOP;
    CLOSE o;
    DROP TEMPORARY TABLE arcus_perf_ops;
  END IF;
  UPDATE arcus_perf_history_state SET copies = p_k WHERE kind = p_kind;
  COMMIT;
END //

CREATE PROCEDURE arcus_perf_history(IN p_tickets BIGINT, IN p_cis BIGINT, IN p_years DOUBLE)
BEGIN
  DECLARE v_count BIGINT; DECLARE v_have INT; DECLARE v_copies INT; DECLARE k INT; DECLARE v_days INT;
  DECLARE v_t0 DATETIME(3);
  IF LOCATE(${q(DB_CHECK)}, DATABASE()) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'perf-history: refusing to run outside a perf database';
  END IF;
  CREATE TABLE IF NOT EXISTS arcus_perf_history_state (
    kind VARCHAR(8) PRIMARY KEY, template_max BIGINT, template_count BIGINT, lnk_max BIGINT, op_max BIGINT, copies INT
  );
  -- The template is fixed at the first run: later runs add copies of the same rows.
  IF NOT EXISTS (SELECT 1 FROM arcus_perf_history_state) THEN
    INSERT INTO arcus_perf_history_state
      SELECT 'tickets', MAX(id), COUNT(*), (SELECT COALESCE(MAX(id), 0) FROM \`${t('lnkfunctionalcitoticket')}\`),
             (SELECT COALESCE(MAX(id), 0) FROM \`${t('priv_changeop')}\`), 0 FROM \`${t('ticket')}\`;
    INSERT INTO arcus_perf_history_state
      SELECT 'cis', MAX(id), COUNT(*), 0, (SELECT COALESCE(MAX(id), 0) FROM \`${t('priv_changeop')}\`), 0 FROM \`${t('functionalci')}\`;
  END IF;

  SELECT template_count, copies INTO v_count, v_have FROM arcus_perf_history_state WHERE kind = 'tickets';
  SET v_copies = GREATEST(0, CEIL((p_tickets - v_count) / v_count));
  SET k = v_have + 1;
  WHILE k <= v_copies DO
    SET v_t0 = NOW(3);
    -- Copy k moves k/N of the way back through the years: the history fills evenly.
    SET v_days = ROUND(k * p_years * 365 / v_copies);
    CALL arcus_perf_copy('tickets', k, v_days);
    SELECT CONCAT('tickets: copy ', k, ' of ', v_copies, ', ', v_days, ' days back, ',
                  ROUND(TIMESTAMPDIFF(MICROSECOND, v_t0, NOW(3)) / 1e6, 1), ' s') AS progress;
    SET k = k + 1;
  END WHILE;

  SELECT template_count, copies INTO v_count, v_have FROM arcus_perf_history_state WHERE kind = 'cis';
  SET v_copies = GREATEST(0, CEIL((p_cis - v_count) / v_count));
  SET k = v_have + 1;
  WHILE k <= v_copies DO
    SET v_t0 = NOW(3);
    CALL arcus_perf_copy('cis', k, 0);
    SELECT CONCAT('CIs: copy ', k, ' of ', v_copies, ', ', ROUND(TIMESTAMPDIFF(MICROSECOND, v_t0, NOW(3)) / 1e6, 1), ' s') AS progress;
    SET k = k + 1;
  END WHILE;

  SELECT (SELECT COUNT(*) FROM \`${t('ticket')}\`) AS tickets,
         (SELECT COUNT(*) FROM \`${t('functionalci')}\`) AS cis,
         (SELECT COUNT(*) FROM \`${t('lnkfunctionalcitoticket')}\`) AS ci_links,
         (SELECT COUNT(*) FROM \`${t('priv_changeop')}\`) AS history_rows;
END //
DELIMITER ;

CALL arcus_perf_history(${TICKETS}, ${CIS}, ${YEARS});
ANALYZE TABLE \`${t('ticket')}\`, \`${t('ticket_request')}\`, \`${t('ticket_incident')}\`, \`${t('functionalci')}\`,
              \`${t('lnkfunctionalcitoticket')}\`, \`${t('priv_changeop')}\`;
DROP PROCEDURE arcus_perf_clone;
DROP PROCEDURE arcus_perf_copy;
DROP PROCEDURE arcus_perf_history;
`);
