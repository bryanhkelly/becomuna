# DB-11 calendar query evidence

Isolated Neon PG18.7, becomuna_test_db01_parity, canonical 0036 compiled baseline plus DB-01 candidate. 100,006 events across 104 calendars. Synthetic fixture: 100 calendars, 1,000 daily events each, followed by ANALYZE.

Query: select id,title,starts_at,ends_at from calendar_events where calendar_id=(select id from calendars where name='DB01 scale 50' limit 1) and starts_at >= '2026-06-01'::timestamptz and starts_at < '2026-07-01'::timestamptz order by starts_at,id limit 25. EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON).

Baseline warm-cache runs: 0.791, 0.843, 0.771 ms; 1,004 shared hit blocks each; bitmap scan discards 970 records, followed by sort. Initial run 145.996 ms with disk reads is not comparable to warm-cache median.

Candidate index (calendar_id, starts_at, id): 0.100, 0.080, 0.089 ms; 30 total shared buffers each; ordered index scan returns 25 rows with no separate sort. Median latency reduction 88.7%; buffer reduction 97.0%. No production-scale claim or primary mutation. Candidate not allocated; preserve existing single-column index pending broader workload evidence.

Index size bytes: 5914624. Table size bytes: 14893056.
