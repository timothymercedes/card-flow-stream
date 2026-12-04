#!/usr/bin/env python3
"""Builds the disposable-database fixture for live_stream_guard_v2.

* live_streams columns come from src/integrations/supabase/types.ts (generated
  from the live schema), so every real column exists in the test table.
* Production routines that touch live_streams come verbatim from
  docs/model-a-phase1/function-definitions.json (Nov 12 2026 snapshot).
* The pre-candidate trigger comes verbatim from the latest migration defining it.
* auth.uid()/auth.role() mirror Supabase: they read only the JWT claim settings.
Never connects anywhere; prints SQL to stdout.
"""
import json, re, sys

ROOT = sys.argv[1] if len(sys.argv) > 1 else '.'
types = open(f'{ROOT}/src/integrations/supabase/types.ts').read()
i = types.index('      live_streams: {')
j = types.index('Row: {', i)
k = types.index('}', j)
cols = []
for line in types[j + 6:k].splitlines():
    m = re.match(r'^\s+(\w+):\s*(.*)$', line)
    if m:
        cols.append([m.group(1), m.group(2)])
    elif cols and line.strip():
        cols[-1][1] += ' ' + line.strip()
cols = [(n, t.lstrip('| ').strip()) for n, t in cols]

UUID = {'id', 'seller_id', 'current_bidder_id', 'winner_id', 'recurrence_parent_id'}
INTS = {'round_number', 'snipe_extends', 'default_timer_sec', 'chat_slow_mode_sec', 'quantity',
        'quantity_remaining', 'quick_start_quantity', 'quick_start_remaining', 'sudden_death_max_triggers',
        'sudden_death_seconds_added', 'sudden_death_triggers_used', 'break_slot_count',
        'break_wheel_target_slot', 'max_collab_count', 'minutes_credited'}
TS = {'ends_at', 'scheduled_for', 'recurrence_until', 'pause_until', 'flex_extended_until', 'inactivity_auto_end_after'}
DEFAULTS = {
    'id': 'gen_random_uuid()', 'status': "'scheduled'", 'mode': "'auction'", 'stream_type': "'auction'",
    'title': "'Show'", 'created_at': 'now()', 'last_activity_at': 'now()', 'last_activity_type': "'created'",
    'current_bid': '0', 'starting_bid': '1', 'min_bid_increment': '1', 'round_number': '0',
    'snipe_extends': '0', 'default_timer_sec': '30', 'default_starting_bid': '1', 'chat_slow_mode_sec': '0',
    'quantity': '1', 'quick_start_quantity': '1', 'sudden_death_max_triggers': '3',
    'sudden_death_seconds_added': '5', 'sudden_death_triggers_used': '0', 'break_slot_price': '0',
    'max_collab_count': '3', 'minutes_credited': '0', 'promotion_min_amount': '0', 'promotion_score': '0',
    'total_promoted_amount': '0', 'creator_tier': "'standard'", 'recurrence': "'none'",
    'listing_type': "'auction'", 'auction_reveal_mode': "'none'", 'video_filter': "'none'",
    'blocked_countries': "'{}'", 'tcg_tags': "'{}'", 'ko_destinations': "'[]'::jsonb",
}

def sqltype(name, ts):
    nullable = '| null' in ts
    base = ts.replace('| null', '').strip()
    if name in UUID: t = 'uuid'
    elif 'card_condition' in base: t = 'public.card_condition'
    elif base == 'boolean': t = 'boolean'
    elif base == 'number': t = 'integer' if name in INTS else 'numeric'
    elif base == 'string[]': t = 'text[]'
    elif 'Json' in base: t = 'jsonb'
    elif name.endswith('_at') or name in TS: t = 'timestamptz'
    else: t = 'text'
    d = DEFAULTS.get(name)
    if d is None and t == 'boolean' and not nullable: d = 'false'
    out = f'{name} {t}'
    if d: out += f' DEFAULT {d}'
    if not nullable: out += ' NOT NULL'
    if name == 'id': out += ' PRIMARY KEY'
    return out

defs = {f['name']: f for f in json.load(open(f'{ROOT}/docs/model-a-phase1/function-definitions.json'))}
mig = open(f'{ROOT}/supabase/migrations/20260524045556_84da132a-c59e-4260-8a6c-ddc460bc589d.sql').read()
a = mig.index('CREATE OR REPLACE FUNCTION public.live_streams_restrict_bidder_update()')
b = mig.index('$function$;', a) + len('$function$;')

print("""
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $roles$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticator') THEN CREATE ROLE authenticator LOGIN NOINHERIT; END IF;
END $roles$;
GRANT anon, authenticated, service_role TO authenticator;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;
-- Same shape as Supabase: only the JWT claim settings PostgREST sets per request.
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT COALESCE(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT COALESCE(nullif(current_setting('request.jwt.claim.role', true), ''),
                  (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'))::text $$;
CREATE TYPE public.card_condition AS ENUM ('NM','LP','MP','Damaged');
CREATE TYPE public.app_role AS ENUM ('owner','admin','moderator','support','user');
CREATE TABLE public.profiles(id uuid PRIMARY KEY, username text, shipping_cap numeric, full_name text,
  address_line1 text, address_city text, address_state text, address_zip text, address_country text,
  bid_restricted_until timestamptz);
CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
CREATE TABLE public.live_bid_blocks(stream_id uuid, user_id uuid, expires_at timestamptz);
CREATE TABLE public.creator_stream_tiers(tier text PRIMARY KEY, inactive_warning_minutes int,
  inactive_auto_end_minutes int, flex_soft_limit_minutes int, flex_extension_minutes int);
""")
print('CREATE TABLE public.live_streams(\n  ' + ',\n  '.join(sqltype(n, t) for n, t in cols) + '\n);')
print(f"-- live_streams columns from types.ts: {len(cols)}")
print("""
CREATE TABLE public.live_bids(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, bidder_id uuid,
  bidder_username text, amount numeric, round_number integer, was_anti_snipe boolean DEFAULT false,
  was_sudden_death boolean DEFAULT false, created_at timestamptz DEFAULT now());
CREATE UNIQUE INDEX uq_live_bids_dedupe ON public.live_bids (stream_id, bidder_id, round_number, amount);
CREATE TABLE public.orders(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), stream_id uuid, buyer_id uuid,
  seller_id uuid, title text, description text, amount numeric, shipping_amount numeric, item_image_url text,
  condition text, status text, payment_status text, ship_name text, ship_address text, ship_city text,
  ship_state text, ship_zip text, ship_country text, created_at timestamptz DEFAULT now());
CREATE UNIQUE INDEX uq_orders_stream_winner_bid ON public.orders (stream_id, buyer_id, amount) WHERE stream_id IS NOT NULL;
CREATE TABLE public.receipts(stream_id uuid, buyer_id uuid, seller_id uuid, item_name text, item_image_url text, amount numeric);
CREATE TABLE public.notifications(user_id uuid, sender_id uuid, type text, body text, link text);
CREATE TABLE public.direct_messages(sender_id uuid, sender_username text, recipient_id uuid, content text);
CREATE TABLE public.stream_payment_events(stream_id uuid, seller_id uuid, buyer_id uuid, buyer_username text,
  order_id uuid, event_type text, amount numeric, item_label text, message text);
CREATE TABLE public.audit_logs(actor_id uuid, actor_username text, action text, target_type text, target_id uuid, meta jsonb);
CREATE FUNCTION public.reconcile_sold_items() RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
CREATE FUNCTION public.reconcile_stale_payments() RETURNS integer LANGUAGE sql AS $$ SELECT 0 $$;
""")
for name in ['has_role', 'is_bid_restricted', 'is_bid_blocked', 'place_live_bid', 'finalize_auction_round',
             'rearm_next_round', 'sweep_stuck_auctions', 'reconcile_auction_states', 'run_platform_reconciliation',
             'admin_replay_finalize', 'admin_force_rearm', 'touch_live_stream_activity',
             'confirm_live_stream_active', 'extend_flex_live_session', 'apply_live_stream_safety',
             'sweep_inactive_streams']:
    f = defs[name]
    assert f['owner'] == 'postgres', name
    print(f"-- production snapshot: {name}\n{f['definition'].rstrip()};\n")
print("-- pre-candidate trigger, verbatim from the latest migration that defines it")
print(mig[a:b])
print("""
CREATE TRIGGER trg_live_streams_restrict_bidder BEFORE UPDATE ON public.live_streams
  FOR EACH ROW EXECUTE FUNCTION public.live_streams_restrict_bidder_update();
ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Streams viewable by all" ON public.live_streams FOR SELECT USING (true);
CREATE POLICY "Owner updates stream" ON public.live_streams FOR UPDATE USING (auth.uid() = seller_id);
-- TEST-ONLY: one row any signed-in user may target, so the trigger (not RLS) is what is exercised
-- for buyers and staff. Production has no such policy.
CREATE POLICY test_only_open_row ON public.live_streams FOR UPDATE
  USING (id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd') WITH CHECK (id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd');
GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT INSERT, UPDATE ON public.live_streams TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
""")
