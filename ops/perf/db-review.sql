-- Database review (PRF-12): what to look at before and after a load test, or
-- when production slows down. Read-only. Run it as root against the server
-- (the bundled MySQL keeps performance_schema and sys on, as MySQL 8 does):
--
--   docker compose exec -T db sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -t' < ops/perf/db-review.sql
--
-- Statement figures are since the server started, or since
--   CALL sys.ps_truncate_all_tables(FALSE);
-- which is what to run just before a load test to see only its queries.
-- See docs/performance-db-tuning.md for what to do with the answers.

SELECT '1. Settings that matter' AS section;
SELECT variable_name, variable_value
  FROM performance_schema.global_variables
 WHERE variable_name IN ('innodb_buffer_pool_size', 'innodb_flush_log_at_trx_commit', 'sync_binlog',
                         'max_connections', 'slow_query_log', 'long_query_time', 'slow_query_log_file',
                         'binlog_expire_logs_seconds', 'innodb_log_file_size', 'innodb_redo_log_capacity',
                         'table_open_cache', 'tmp_table_size', 'max_heap_table_size', 'thread_cache_size');

SELECT '2. Buffer pool: does the data fit in memory?' AS section;
SELECT ROUND(SUM(data_length + index_length) / 1024 / 1024) AS data_and_indexes_mb,
       ROUND(@@innodb_buffer_pool_size / 1024 / 1024) AS buffer_pool_mb
  FROM information_schema.tables WHERE engine = 'InnoDB';
SELECT ROUND(100 * (1 - (SELECT variable_value FROM performance_schema.global_status WHERE variable_name = 'Innodb_buffer_pool_reads')
                    / NULLIF((SELECT variable_value FROM performance_schema.global_status WHERE variable_name = 'Innodb_buffer_pool_read_requests'), 0)), 3)
       AS buffer_pool_hit_pct;

SELECT '3. Connections: peak against the limit' AS section;
SELECT (SELECT variable_value FROM performance_schema.global_status WHERE variable_name = 'Max_used_connections') AS max_used,
       @@max_connections AS max_allowed,
       (SELECT variable_value FROM performance_schema.global_status WHERE variable_name = 'Threads_connected') AS connected_now,
       (SELECT variable_value FROM performance_schema.global_status WHERE variable_name = 'Aborted_connects') AS aborted_connects;
SELECT user, COUNT(*) AS connections, SUM(command = 'Sleep') AS idle
  FROM information_schema.processlist GROUP BY user ORDER BY connections DESC;

SELECT '4. Largest tables' AS section;
SELECT table_schema, table_name, table_rows,
       ROUND(data_length / 1024 / 1024) AS data_mb, ROUND(index_length / 1024 / 1024) AS index_mb
  FROM information_schema.tables
 WHERE table_schema NOT IN ('mysql', 'sys', 'performance_schema', 'information_schema')
 ORDER BY data_length + index_length DESC LIMIT 15;

SELECT '5. Statements by total time (top 15)' AS section;
SELECT LEFT(query, 160) AS query, db, exec_count, total_latency, avg_latency, max_latency,
       rows_examined_avg, rows_sent_avg, full_scan
  FROM sys.statement_analysis
 WHERE db IS NULL OR db NOT IN ('mysql', 'sys', 'performance_schema')
 ORDER BY total_latency DESC LIMIT 15;

SELECT '6. Statements that read every row (full table scans)' AS section;
SELECT LEFT(query, 160) AS query, db, exec_count, total_latency, no_index_used_pct, rows_examined_avg
  FROM sys.statements_with_full_table_scans
 WHERE db NOT IN ('mysql', 'sys', 'performance_schema')
 ORDER BY total_latency DESC LIMIT 15;

SELECT '7. Statements that sort or build temporary tables on disk' AS section;
SELECT LEFT(query, 160) AS query, db, exec_count, total_latency, disk_tmp_tables, tmp_tables_to_disk_pct
  FROM sys.statements_with_temp_tables
 WHERE disk_tmp_tables > 0
 ORDER BY disk_tmp_tables DESC LIMIT 10;

SELECT '8. Tables read without an index (most rows first)' AS section;
SELECT object_schema, object_name, rows_full_scanned, latency
  FROM sys.schema_tables_with_full_table_scans
 WHERE object_schema NOT IN ('mysql', 'sys', 'performance_schema')
 ORDER BY rows_full_scanned DESC LIMIT 15;

SELECT '9. Indexes never used since start (candidates only: check after a full business cycle)' AS section;
SELECT object_schema, object_name, index_name
  FROM sys.schema_unused_indexes
 WHERE object_schema NOT IN ('mysql', 'sys', 'performance_schema')
 ORDER BY object_schema, object_name LIMIT 40;

SELECT '10. Redundant indexes (covered by another)' AS section;
SELECT table_schema, table_name, redundant_index_name, dominant_index_name
  FROM sys.schema_redundant_indexes
 WHERE table_schema NOT IN ('mysql', 'sys', 'performance_schema');

SELECT '11. Lock waits right now' AS section;
SELECT wait_age, locked_table, locked_type, waiting_query, blocking_query
  FROM sys.innodb_lock_waits LIMIT 10;
