# Shared-database read-only checks — Dec 3 2026 (04:45–05:20 UTC)

Every statement below is a `SELECT` against catalogs or tables. No INSERT/UPDATE/DELETE/DDL, no function
execution other than built-in catalog readers (`pg_get_functiondef`, `md5`, `has_*_privilege`, `aclexplode`).
Definitions were also saved to files with `psql` inside `BEGIN READ ONLY … COMMIT` for byte comparison.

## Check 1 — live definitions vs. the rollback / pre-change baseline

Baseline = `../live_stream_guard_v2_rollback.sql` (bodies from the Nov 12 snapshot `docs/model-a-phase1/function-definitions.json`).

```sql
SELECT p.oid::regprocedure::text AS signature, pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS security_definer,
       p.proconfig AS config, md5(p.prosrc) AS prosrc_md5, length(p.prosrc) AS prosrc_len,
       md5(pg_get_functiondef(p.oid)) AS def_md5, length(pg_get_functiondef(p.oid)) AS def_len
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('place_live_bid','finalize_auction_round','buy_live_auction_now','live_streams_restrict_bidder_update')
ORDER BY 1
```

| signature | owner | definer | config | live prosrc md5 / len | baseline prosrc md5 / len | live def md5 / len | baseline def md5 / len |
|---|---|---|---|---|---|---|---|
| finalize_auction_round(uuid) | postgres | true | search_path=public | e9b3128095b7f0f667088e14a423382a / 5486 | e9b3128095b7f0f667088e14a423382a / 5486 | 37bcd6d8998a8d2154c1ac9d32fcdd16 / 5664 | 37bcd6d8998a8d2154c1ac9d32fcdd16 / 5664 |
| place_live_bid(uuid,numeric) | postgres | true | search_path=public | 68c55fd0b55bd32a5ee1fd41cf7c6e91 / 3856 | 68c55fd0b55bd32a5ee1fd41cf7c6e91 / 3856 | 9c5d023f117be8bc44e772fa27c402b7 / 4043 | 9c5d023f117be8bc44e772fa27c402b7 / 4043 |
| live_streams_restrict_bidder_update() | postgres | true | search_path=public | f38b5c254d2ed16cfc50688839c86d6c / 3027 | f38b5c254d2ed16cfc50688839c86d6c / 3027 | 98dbb5960914b8b3bad96ca795564109 / 3205 | 557f18b7d391d1a4e229774c9234e16c / 3201 |
| buy_live_auction_now(uuid) | — no row returned — | | | | | | |

Result:
- `place_live_bid(uuid,numeric)` and `finalize_auction_round(uuid)`: **identical** to the baseline, full definition and body.
- `buy_live_auction_now(uuid)`: **does not exist** on the shared database. The baseline has no definition for it either
  (the rollback file drops it; the Nov 12 snapshot does not contain it). There is therefore nothing to compare, and nothing is inferred.
- Trigger function: **body identical**. The full-definition hashes differ by 4 characters because the rollback file writes its four
  header lines without the one-space indent that `pg_get_functiondef` prints; owner, SECURITY DEFINER and search_path are the same.

## Check 2 — routines Guard V2 trusts or calls

```sql
SELECT n.nspname AS schema, p.proname, pg_get_function_identity_arguments(p.oid) AS args, pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS secdef, p.proconfig AS config, l.lanname AS lang, p.provolatile AS vol,
       (SELECT string_agg(a.grantee_name||':'||a.privilege_type, ', ' ORDER BY 1)
          FROM (SELECT COALESCE(r.rolname,'PUBLIC') AS grantee_name, x.privilege_type
                  FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) x LEFT JOIN pg_roles r ON r.oid=x.grantee) a) AS execute_grants
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
WHERE (n.nspname='public' AND p.proname IN ('place_live_bid','buy_live_auction_now','finalize_auction_round','admin_replay_finalize',
        'rearm_next_round','touch_live_stream_activity','confirm_live_stream_active','extend_flex_live_session','apply_live_stream_safety',
        'sweep_inactive_streams','admin_force_rearm','sweep_stuck_auctions','reconcile_auction_states','run_platform_reconciliation',
        'live_streams_restrict_bidder_update','has_role','is_bid_restricted','is_bid_blocked'))
   OR (n.nspname='auth' AND p.proname IN ('uid','role'))
ORDER BY 1,2,3
```

| routine | owner | SECURITY | search_path | EXECUTE granted to |
|---|---|---|---|---|
| auth.role() | supabase_auth_admin | INVOKER (sql, stable) | none | PUBLIC, dashboard_user, supabase_auth_admin |
| auth.uid() | supabase_auth_admin | INVOKER (sql, stable) | none | PUBLIC, dashboard_user, supabase_auth_admin |
| admin_force_rearm(_stream_id uuid) | postgres | DEFINER | public | PUBLIC, anon, authenticated, service_role, postgres |
| admin_replay_finalize(_stream_id uuid) | postgres | DEFINER | public | PUBLIC, anon, authenticated, service_role, postgres |
| apply_live_stream_safety(_stream_id uuid) | postgres | DEFINER | public | authenticated, service_role, postgres |
| confirm_live_stream_active(_stream_id uuid) | postgres | DEFINER | public | authenticated, service_role, postgres |
| extend_flex_live_session(_stream_id uuid) | postgres | DEFINER | public | authenticated, service_role, postgres |
| finalize_auction_round(_stream_id uuid) | postgres | DEFINER | public | PUBLIC, anon, authenticated, service_role, postgres |
| has_role(_user_id uuid, _role app_role) | postgres | DEFINER (sql, stable) | public, pg_temp | authenticated, service_role, postgres |
| is_bid_blocked(_stream_id uuid, _user_id uuid) | postgres | DEFINER (sql, stable) | public | PUBLIC, anon, authenticated, service_role, postgres |
| is_bid_restricted(_user uuid) | postgres | DEFINER (sql, stable) | public | PUBLIC, anon, authenticated, service_role, postgres |
| live_streams_restrict_bidder_update() | postgres | DEFINER | public | service_role, postgres |
| place_live_bid(_stream_id uuid, _amount numeric) | postgres | DEFINER | public | PUBLIC, anon, authenticated, service_role, postgres |
| rearm_next_round(_stream_id uuid) | postgres | DEFINER | public | PUBLIC, anon, authenticated, service_role, postgres |
| reconcile_auction_states() | postgres | DEFINER | public | service_role, postgres |
| run_platform_reconciliation() | postgres | DEFINER | public | service_role, postgres |
| sweep_inactive_streams() | postgres | DEFINER | public | service_role, postgres |
| sweep_stuck_auctions() | postgres | DEFINER | public | anon, authenticated, service_role, postgres |
| touch_live_stream_activity(_stream_id uuid, _activity_type text) | postgres | DEFINER | public | authenticated, service_role, postgres |
| buy_live_auction_now(uuid) | — missing (created by Guard V2) — | | | |

Result: all 13 routines in the Guard V2 pre-flight list exist with the exact signatures it names, are SECURITY DEFINER,
have `search_path=public`, and share one owner (`postgres`) — **owners match**. `has_role` (search_path `public, pg_temp`) and the two
`is_bid_*` helpers are also `postgres`-owned definers. `auth.uid()`/`auth.role()` are owned by `supabase_auth_admin` (platform-managed, as expected).
Two things differ from the Nov 12 snapshot the first Guard V2 tests used: `apply_live_stream_safety` and `has_role` have newer live bodies
(the new isolated run uses the live Dec 3 bodies).

## Check 3 — who can edit, settle or end `live_streams`

```sql
-- 3a table and column grants
SELECT 'table' AS level, NULL::text AS column_name, COALESCE(r.rolname,'PUBLIC') AS grantee, string_agg(x.privilege_type, ', ' ORDER BY x.privilege_type) AS privileges
FROM pg_class c, aclexplode(c.relacl) x LEFT JOIN pg_roles r ON r.oid=x.grantee WHERE c.oid='public.live_streams'::regclass GROUP BY 3
UNION ALL
SELECT 'column', a.attname, COALESCE(r.rolname,'PUBLIC'), string_agg(x.privilege_type, ', ' ORDER BY x.privilege_type)
FROM pg_attribute a, aclexplode(a.attacl) x LEFT JOIN pg_roles r ON r.oid=x.grantee
WHERE a.attrelid='public.live_streams'::regclass AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL GROUP BY 2,3 ORDER BY 1 DESC, 3, 2
```
Table level: `anon` DELETE, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE · `authenticated` DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ·
`service_role` and `postgres` all eight · `sandbox_exec` INSERT, SELECT.
Column level: 96 of 103 columns carry extra column grants (`anon` SELECT; `authenticated` INSERT, SELECT, UPDATE). The 7 without column grants are
`cf_whip_url, minutes_credited, recurrence, recurrence_parent_id, recurrence_until, scheduled_for, shipping_service_tier` — but the table-level
grants above already cover every column, so the column grants do not restrict anything:

```sql
SELECT r AS role, has_table_privilege(r,'public.live_streams','SELECT') AS table_select,
       has_column_privilege(r,'public.live_streams','cf_whip_url','SELECT') AS whip_col_select,
       has_column_privilege(r,'public.live_streams','cf_whip_url','UPDATE') AS whip_col_update,
       has_column_privilege(r,'public.live_streams','current_bidder_id','UPDATE') AS bidder_col_update,
       has_column_privilege(r,'public.live_streams','minutes_credited','UPDATE') AS minutes_col_update,
       has_table_privilege(r,'public.live_streams','TRUNCATE') AS can_truncate, has_table_privilege(r,'public.live_streams','DELETE') AS can_delete
FROM unnest(ARRAY['anon','authenticated','service_role']) r
```
| role | table SELECT | cf_whip_url SELECT | cf_whip_url UPDATE | current_bidder_id UPDATE | minutes_credited UPDATE | TRUNCATE | DELETE |
|---|---|---|---|---|---|---|---|
| anon | true | true | false | false | false | true | true |
| authenticated | true | true | true | true | true | true | true |
| service_role | true | true | true | true | true | true | true |

```sql
-- 3b row-level security
SELECT c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced, pg_get_userbyid(c.relowner) AS table_owner, pol.polname,
       CASE pol.polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE' WHEN 'd' THEN 'DELETE' ELSE 'ALL' END AS cmd,
       pol.polpermissive AS permissive,
       (SELECT string_agg(CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r) END, ',') FROM unnest(pol.polroles) r) AS roles,
       pg_get_expr(pol.polqual, pol.polrelid) AS using_expr, pg_get_expr(pol.polwithcheck, pol.polrelid) AS check_expr
FROM pg_class c LEFT JOIN pg_policy pol ON pol.polrelid=c.oid WHERE c.oid='public.live_streams'::regclass ORDER BY pol.polname
```
RLS enabled = true, forced = false, table owner = postgres.
| policy | cmd | permissive | roles | USING | WITH CHECK |
|---|---|---|---|---|---|
| Owner reads full stream | SELECT | yes | PUBLIC | auth.uid() = seller_id | — |
| Owner updates stream | UPDATE | yes | PUBLIC | auth.uid() = seller_id | — |
| Review private stream audience | SELECT | **restrictive** | anon, authenticated | security_review_stream_can_read(id) | — |
| Sellers create streams | INSERT | yes | PUBLIC | — | auth.uid() = seller_id |
| Streams visible unless blocked | SELECT | yes | anon, authenticated | social_users_unblocked(seller_id) | — |

No DELETE policy exists, so client deletes match no rows. Exactly one UPDATE policy: the show owner.

```sql
-- 3c roles
SELECT r.rolname, r.rolsuper, r.rolbypassrls, r.rolcanlogin, r.rolinherit,
       (SELECT string_agg(m.rolname, ', ' ORDER BY m.rolname) FROM pg_auth_members am JOIN pg_roles m ON m.oid=am.roleid WHERE am.member=r.oid) AS member_of,
       has_table_privilege(r.rolname,'public.live_streams','UPDATE') AS can_update, has_table_privilege(r.rolname,'public.live_streams','DELETE') AS can_delete,
       has_table_privilege(r.rolname,'public.live_streams','INSERT') AS can_insert
FROM pg_roles r WHERE r.rolname NOT LIKE 'pg\_%' ORDER BY r.rolname
```
| role | super | BYPASSRLS | login | member of | UPDATE | DELETE | INSERT |
|---|---|---|---|---|---|---|---|
| anon | no | no | no | — | no | yes | no |
| authenticated | no | no | no | — | yes | yes | yes |
| authenticator | no | no | yes (NOINHERIT) | anon, authenticated, service_role | no | no | no |
| postgres | no | **yes** | yes | anon, authenticated, authenticator, pg_create_subscription, pg_monitor, pg_read_all_data, pg_signal_backend, sandbox_exec, service_role, supabase_privileged_role | yes | yes | yes |
| sandbox_exec | no | **yes** | yes | — | no | no | yes |
| service_role | no | **yes** | no | — | yes | yes | yes |
| supabase_admin | **yes** | **yes** | yes | — | yes | yes | yes |
| supabase_etl_admin | no | yes | yes | pg_monitor, pg_read_all_data, supabase_privileged_role | no | no | no |
| supabase_read_only_user | no | yes | yes | pg_monitor, pg_read_all_data | no | no | no |
| dashboard_user, pgbouncer, supabase_auth_admin, supabase_functions_admin, supabase_privileged_role, supabase_realtime_admin, supabase_replication_admin, supabase_storage_admin | no | no | — | (supabase_storage_admin → authenticator) | no | no | no |

Roles that can change rows regardless of RLS: `postgres`, `service_role`, `supabase_admin`. (`sandbox_exec` can only insert/select.)

```sql
-- 3d triggers on live_streams
SELECT t.tgname, CASE WHEN t.tgtype & 2 = 2 THEN 'BEFORE' ELSE 'AFTER' END AS timing,
       concat_ws('/', CASE WHEN t.tgtype & 4 = 4 THEN 'INSERT' END, CASE WHEN t.tgtype & 8 = 8 THEN 'DELETE' END, CASE WHEN t.tgtype & 16 = 16 THEN 'UPDATE' END) AS events,
       t.tgenabled, t.tgfoid::regprocedure::text AS fn, p.prosecdef AS secdef, pg_get_userbyid(p.proowner) AS owner
FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid WHERE t.tgrelid='public.live_streams'::regclass AND NOT t.tgisinternal ORDER BY 2, 1
```
BEFORE UPDATE: `security_break_reveal` → security_break_reveal_guard(), `trg_live_streams_restrict_bidder` → live_streams_restrict_bidder_update().
BEFORE INSERT: `live_streams_apply_saved_shipping`. AFTER: `trg_audit_live_stream_change` (UPDATE), `trg_notify_followers_on_live` (INSERT/UPDATE),
`trg_spawn_next_recurrence` (UPDATE). All enabled, all `postgres`-owned definers.

```sql
-- 3e database routines that write live_streams or call the settlement engine
SELECT p.oid::regprocedure::text AS routine, pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS secdef,
       (p.prosrc ~* 'update\s+(public\.)?live_streams') AS updates, (p.prosrc ~* 'delete\s+from\s+(public\.)?live_streams') AS deletes,
       (p.prosrc ~* 'insert\s+into\s+(public\.)?live_streams') AS inserts, (p.prosrc ~* 'finalize_auction_round') AS calls_finalize,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec, has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname NOT IN ('pg_catalog','information_schema')
  AND (p.prosrc ~* '(update|delete\s+from|insert\s+into)\s+(public\.)?live_streams\M' OR p.prosrc ~* 'finalize_auction_round') ORDER BY 1
```
| routine | updates | inserts | calls finalize | anon may execute | signed-in may execute | in Guard V2 trusted list |
|---|---|---|---|---|---|---|
| admin_replay_finalize(uuid) | yes | | yes | yes | yes | yes |
| apply_live_stream_safety(uuid) | yes | | | no | yes | yes |
| confirm_live_stream_active(uuid) | yes | | | no | yes | yes |
| extend_flex_live_session(uuid) | yes | | | no | yes | yes |
| finalize_auction_round(uuid) | yes | | | yes | yes | yes |
| place_live_bid(uuid,numeric) | yes | | | yes | yes | yes |
| rearm_next_round(uuid) | yes | | | yes | yes | yes |
| reconcile_auction_states() | | | yes | no | no | yes (outer) |
| **record_stream_minutes(uuid)** | yes | | | no | yes | **NO — Guard V2 alone would refuse it** |
| spawn_next_recurrence() | | yes | | yes | yes | n/a (insert only; trigger) |
| sweep_inactive_streams() | yes | | | no | no | yes |
| sweep_stuck_auctions() | | | yes | yes | yes | yes (outer) |
| touch_live_stream_activity(uuid,text) | yes | | | no | yes | yes |

No routine deletes from `live_streams`. All are `postgres`-owned definers.

Scheduled jobs (platform schedule listing; SELECT on `cron.job` is refused to the agent's read tools — "Agent SQL cannot inspect cron
internals" / `permission denied for schema cron` — so **job command text was NOT read from the shared database**):
21 active jobs. Those whose names concern live shows: `sweep-stuck-auctions` (every minute), `platform-reconciliation-5min`,
`sweep-inactive-streams` (every 2 min), `purge_stale_stream_presence`, `purge_stale_cohost_tracks`, `auction-ending-alerts`
(HTTP → /api/public/hooks/auction-ending), `show-reminders-every-10min`. The project's migration files define the first three as
`SELECT public.sweep_stuck_auctions();`, `SELECT public.run_platform_reconciliation();`, `SELECT public.sweep_inactive_streams();`.
That is repository evidence, not a reading of the live job table: **whether any live job contains a raw UPDATE on live_streams is unverified.**

Application server code using the service role on `live_streams` (read from the repository): `deleteMyAccount` (clears
`current_bidder_id`), `endLiveSession` (staff end, after calling finalize), Live shipping settings (price/method of the seller's shows),
Stripe webhook (promotion score fields).

## Check 4 — unsettled bidder with no timer

Exact predicate for "unsettled": `current_bidder_id IS NOT NULL AND NOT (winner_id IS NOT DISTINCT FROM current_bidder_id AND winning_bid IS NOT DISTINCT FROM current_bid)`
(the same test the settlement engine uses for "already finalized").

```sql
SELECT (SELECT count(*) FROM public.live_streams) AS total_streams,
       (SELECT count(*) FROM public.live_streams WHERE current_bidder_id IS NOT NULL) AS with_current_bidder,
       (SELECT count(*) FROM public.live_streams s WHERE s.current_bidder_id IS NOT NULL AND NOT (s.winner_id IS NOT DISTINCT FROM s.current_bidder_id AND s.winning_bid IS NOT DISTINCT FROM s.current_bid)) AS unsettled_any_timer,
       (SELECT count(*) FROM public.live_streams s WHERE s.current_bidder_id IS NOT NULL AND NOT (s.winner_id IS NOT DISTINCT FROM s.current_bidder_id AND s.winning_bid IS NOT DISTINCT FROM s.current_bid) AND s.ends_at IS NULL) AS unsettled_no_timer,
       (SELECT count(*) FROM public.live_streams s WHERE s.current_bidder_id IS NOT NULL AND NOT (s.winner_id IS NOT DISTINCT FROM s.current_bidder_id AND s.winning_bid IS NOT DISTINCT FROM s.current_bid) AND s.ends_at IS NOT NULL AND s.ends_at <= now()) AS unsettled_expired_timer,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='live_streams') AS live_streams_columns
```
Output: `total_streams 90 · with_current_bidder 0 · unsettled_any_timer 0 · unsettled_no_timer 0 · unsettled_expired_timer 0 · live_streams_columns 103`

```sql
SELECT s.status, s.is_active, (s.ended_at IS NOT NULL) AS has_ended_at, (s.ends_at IS NULL) AS timer_null,
       (s.ends_at IS NOT NULL AND s.ends_at <= now()) AS timer_expired, COALESCE(s.is_demo,false) AS is_demo, count(*) AS streams
FROM public.live_streams s
WHERE s.current_bidder_id IS NOT NULL AND NOT (s.winner_id IS NOT DISTINCT FROM s.current_bidder_id AND s.winning_bid IS NOT DISTINCT FROM s.current_bid)
GROUP BY 1,2,3,4,5,6 ORDER BY 1,2,3,4,5,6
```
Output: no rows — there is no status / ended-state breakdown because **zero** shows hold an unsettled bidder (no show has any current bidder at all).

## Supporting reads used to design the candidates
- `orders` indexes: `uq_orders_stream_winner_bid` UNIQUE (stream_id, buyer_id, amount) WHERE stream_id IS NOT NULL — the cause of issue 3;
  `idx_orders_stream_auction_no` (stream_id, auction_number) non-unique; column `auction_number` exists and is filled by trigger
  `trg_set_order_auction_number` as "highest number in the show + 1" (an order counter, not the round).
- Show orders: 3 with a show, 1 of them without an auction number, 0 duplicate (show, auction number) groups.
- Foreign keys: `live_streams.current_bidder_id → profiles(id)` NO ACTION; `winner_id`, `orders.buyer_id`, `live_bids.bidder_id` have none.
- Other routines that insert show orders: `claim_break_slots`, `create_giveaway_order`, `queue_buy_now_reserve` (no ON CONFLICT, none names the index).
- Pre-flight hashes of the two inactivity routines the candidate replaces match live: sweep_inactive_streams `82da40be46a0cd186446d713e6d09d96`,
  apply_live_stream_safety `be9b4da2c5a1dd1fb0b48cbcec5bc750`.
- Camera security: `live_streams.cf_whip_url` still exists; 61 shows have a value; the 0069A marker comment is present on
  `live_stream_credentials.cf_whip_url`; the only database routine mentioning `cf_whip_url` is today's trigger; 0 genuine shows live or paused.
