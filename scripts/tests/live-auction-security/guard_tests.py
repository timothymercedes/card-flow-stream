#!/usr/bin/env python3
"""Isolated checks for live_stream_guard_v2. Connects ONLY to the disposable
database given in GUARD_DSN (started by run_guard_tests.sh). Phase "baseline"
runs against today's definitions; phase "candidate" against the candidate."""
import json, os, re, sys
import psycopg

DSN = os.environ['GUARD_DSN']
PHASE = sys.argv[1]
assert '127.0.0.1' in DSN or 'host=/' in DSN, 'refusing to run against a non-local database'

SELLER = '11111111-1111-4111-8111-111111111111'
BUYER = '22222222-2222-4222-8222-222222222222'
BUYER2 = '33333333-3333-4333-8333-333333333333'
OUTSIDER = '44444444-4444-4444-8444-444444444444'
BLOCKED = '55555555-5555-4555-8555-555555555555'
RESTRICTED = '66666666-6666-4666-8666-666666666666'
ADMIN = '77777777-7777-4777-8777-777777777777'
OWNER = '88888888-8888-4888-8888-888888888888'
SELLER2 = '99999999-9999-4999-8999-999999999999'
A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'      # auction show, owner-only RLS (production policy)
FLEX = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'   # Flex show
D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'      # test-only row any signed-in user may target

conn = psycopg.connect(DSN, autocommit=False)
# 0069B retires the public cf_whip_url column; after it the field cannot be written by anyone.
HAS_WHIP_COLUMN = conn.execute("select exists(select 1 from information_schema.columns where table_schema='public' and table_name='live_streams' and column_name='cf_whip_url')").fetchone()[0]
conn.rollback()
passed, failed = [], []

class Denied(Exception):
    pass

def run(role, uid, sql, params=None, replica=False, claims_role=None):
    with conn.transaction():
        cur = conn.cursor()
        if replica:
            cur.execute("SET LOCAL session_replication_role = replica")
        if role != 'postgres':
            cur.execute(f"SET LOCAL ROLE {role}")
        if uid or claims_role:
            claims = {'role': claims_role or role}
            if uid: claims['sub'] = uid
            cur.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps(claims),))
        cur.execute(sql, params)
        return cur.fetchall() if cur.description else cur.rowcount

def setup(sql, params=None):
    """Fixture state only: triggers bypassed explicitly, as superuser."""
    return run('postgres', None, sql, params, replica=True)

def q(sql, params=None):
    return run('postgres', None, sql, params, replica=True)

def user(uid, sql, params=None):
    return run('authenticated', uid, sql, params)

def system(sql, params=None):
    """A scheduled job: no JWT, running as the database owner."""
    return run('postgres', None, sql, params)

def ok(name, fn):
    try:
        r = fn()
        passed.append(name); print(f"PASS  {name}")
        return r
    except Exception as e:
        failed.append(name); print(f"FAIL  {name}: unexpected error: {str(e).splitlines()[0]}")

def deny(name, pattern, fn):
    try:
        fn()
    except Exception as e:
        msg = str(e).splitlines()[0]
        if re.search(pattern, msg, re.I):
            passed.append(name); print(f"PASS  {name}  [denied: {msg}]")
            return
        failed.append(name); print(f"FAIL  {name}: wrong error: {msg}")
        return
    failed.append(name); print(f"FAIL  {name}: was ALLOWED")

def check(name, actual, expected):
    if actual == expected:
        passed.append(name); print(f"PASS  {name}  [{actual}]")
    else:
        failed.append(name); print(f"FAIL  {name}: got {actual!r}, expected {expected!r}")

ROUND_COLS = "current_bid::text, current_bidder_id::text, winner_id::text, winning_bid::text, winner_username, round_number, (ends_at IS NULL) AS no_timer, snipe_extends, sudden_death_active"

def state(sid=A):
    return q(f"SELECT {ROUND_COLS} FROM public.live_streams WHERE id=%s", (sid,))[0]

def counts(sid=A):
    return q("SELECT (SELECT count(*) FROM public.orders WHERE stream_id=%s),(SELECT count(*) FROM public.live_bids WHERE stream_id=%s)", (sid, sid))[0]

def reset(sid=A, **kw):
    base = dict(status='live', mode='auction', stream_type='auction', current_bid=10, starting_bid=10,
                current_bidder_id=None, winner_id=None, winning_bid=None, winner_username=None, round_number=0,
                snipe_price=100, min_bid_increment=1, snipe_extends=0, sudden_death_enabled=False,
                sudden_death_active=False, sudden_death_max_triggers=3, sudden_death_seconds_added=5,
                quick_start_remaining=0, shipping_price=5, default_timer_sec=30, default_starting_bid=10,
                current_item='Card', item_description='Desc')
    ends = kw.pop('ends', '60 seconds')
    base.update(kw)
    for t in ('orders', 'live_bids', 'receipts', 'notifications', 'stream_payment_events', 'direct_messages'):
        col = 'stream_id' if t not in ('notifications', 'direct_messages') else None
        if col: setup(f"DELETE FROM public.{t} WHERE stream_id=%s", (sid,))
    sets = ', '.join(f"{k}=%s" for k in base)
    ends_sql = 'NULL' if ends is None else f"now() + interval '{ends}'"
    setup(f"UPDATE public.live_streams SET {sets}, ends_at={ends_sql} WHERE id=%s", (*base.values(), sid))

def bid(uid, amount, sid=A):
    return user(uid, "SELECT public.place_live_bid(%s, %s::numeric)", (sid, str(amount)))[0][0]

def finalize(uid, sid=A):
    return user(uid, "SELECT public.finalize_auction_round(%s)", (sid,))[0][0]

def seller(sql_set, params=(), sid=A, uid=SELLER):
    return user(uid, f"UPDATE public.live_streams SET {sql_set} WHERE id=%s", (*params, sid))

def seed():
    setup("""INSERT INTO public.profiles(id,username,full_name,address_country) VALUES
      (%s,'seller','Seller','US'),(%s,'buyer','Buyer','US'),(%s,'buyer2','Buyer Two','US'),
      (%s,'outsider','Outsider','US'),(%s,'blocked','Blocked','US'),(%s,'restricted','Restricted','US'),
      (%s,'admin','Admin','US'),(%s,'owner','Owner','US'),(%s,'seller2','Seller Two','US') ON CONFLICT DO NOTHING""",
          (SELLER, BUYER, BUYER2, OUTSIDER, BLOCKED, RESTRICTED, ADMIN, OWNER, SELLER2))
    setup("UPDATE public.profiles SET bid_restricted_until=now()+interval '1 day' WHERE id=%s", (RESTRICTED,))
    setup("INSERT INTO public.user_roles VALUES (%s,'admin'),(%s,'owner')", (ADMIN, OWNER))
    setup("INSERT INTO public.creator_stream_tiers VALUES ('standard',30,40,180,120) ON CONFLICT DO NOTHING")
    setup("""INSERT INTO public.live_streams(id,seller_id,status,mode,stream_type,title) VALUES
      (%s,%s,'live','auction','auction','Auction show'),(%s,%s,'live','show_off','show_off','Flex show'),
      (%s,%s,'live','auction','auction','Open test row')""", (A, SELLER, FLEX, SELLER, D, SELLER))
    setup("INSERT INTO public.live_bid_blocks(stream_id,user_id) VALUES (%s,%s)", (A, BLOCKED))

# =============================================================================
def baseline():
    print("\n== BASELINE: definitions live today (production snapshot + current trigger) ==")
    reset()
    deny("B1 today: buyer bid fails on the dropped-column reference (rehearsal defect reproduced)",
         r'has no field "cf_live_input_id"', lambda: bid(BUYER, 11))
    reset(ends='-5 seconds')
    ok("B2 today: seller can directly assign a bidder and a winner (exposure the candidate closes)",
       lambda: seller("current_bidder_id=%s, current_bid=999, winner_id=%s, winning_bid=999, winner_username='buyer2'",
                      (BUYER2, BUYER2)))
    check("B2 today: forged winner persisted", state()[1:4], (BUYER2, BUYER2, '999'))

    # Isolate the RPCs from the broken trigger to study them.
    setup("CREATE OR REPLACE FUNCTION public.live_streams_restrict_bidder_update() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$")
    reset(current_bid=29)
    setup("INSERT INTO public.live_bids(stream_id,bidder_id,amount,round_number,created_at) VALUES (%s,%s,30,0,now()-interval '1 minute')", (A, BUYER))
    r = ok("B3 today: place_live_bid on a reused round key reports success", lambda: bid(BUYER, 30))
    check("B3 today: reply says duplicate", (r or {}).get('duplicate'), True)
    check("B3 today: show state was changed anyway (bid 30, buyer) although no new bid row exists",
          state()[0:2], ('30', BUYER))
    check("B3 today: still only the stale bid row (no new bid recorded)", counts()[1], 1)
    reset(ends='-5 seconds')
    r = ok("B4 today: no-winner finalize", lambda: finalize(SELLER))
    check("B4 today: round_number NOT advanced after a no-winner round", state()[5], 0)

# =============================================================================
def candidate():
    print("\n== CANDIDATE: live_stream_guard_v2 ==")
    pre = lambda: (state(), counts())

    # ---------- Seller manipulation: four requested states ----------
    states = {
        'S1 no timer running (no bidder)': dict(ends=None),
        'S2 timer expired, bidder holds unsettled round': dict(ends='-5 seconds', current_bid=25, current_bidder_id=BUYER),
        'S2b timer expired, no bidder': dict(ends='-5 seconds'),
        'S3 timer running, no current bidder': dict(ends='60 seconds'),
        'S4 previous round already settled': dict(ends='-30 seconds', current_bid=25, current_bidder_id=BUYER,
                                                  winner_id=BUYER, winning_bid=25, winner_username='buyer', round_number=1),
        'S5 timer running, bidder winning': dict(ends='60 seconds', current_bid=25, current_bidder_id=BUYER),
    }
    attacks = [
        ("assign current_bidder_id", "current_bidder_id=%s", (BUYER2,), r'cannot assign a bidder'),
        ("assign bidder + manufacture current_bid", "current_bidder_id=%s, current_bid=999", (BUYER2,), r'cannot assign a bidder'),
        ("assign winner_id", "winner_id=%s", (BUYER2,), r'cannot assign a winner'),
        ("set winning_bid", "winning_bid=999", (), r'cannot assign a winner'),
        ("set winner_username", "winner_username='buyer2'", (), r'cannot assign a winner'),
        ("settle directly (winner+bid+name)", "winner_id=%s, winning_bid=999, winner_username='buyer2'", (BUYER2,), r'cannot assign a winner'),
        ("settle to self", "winner_id=%s, winning_bid=1", (SELLER,), r'cannot assign a winner'),
    ]
    for sname, cfg in states.items():
        for aname, sql_set, params, pat in attacks:
            reset(**cfg); before = pre()
            deny(f"{sname}: seller {aname}", pat, lambda: seller(sql_set, params))
            check(f"{sname}: seller {aname} -> nothing changed", pre(), before)

    # current_bid where a bidder holds it (S2, S4, S5): denied; S4 would otherwise re-open settlement.
    for sname in ('S2 timer expired, bidder holds unsettled round', 'S4 previous round already settled',
                  'S5 timer running, bidder winning'):
        for v in (999, 1):
            reset(**states[sname]); before = pre()
            deny(f"{sname}: seller changes current_bid to {v} while a bidder holds it",
                 r'cannot change the current bid|locked', lambda: seller("current_bid=%s", (v,)))
            check(f"{sname}: current_bid {v} -> nothing changed", pre(), before)
    # Clearing the bidder of an unsettled round (void a sale) is denied.
    for sname in ('S2 timer expired, bidder holds unsettled round', 'S5 timer running, bidder winning'):
        reset(**states[sname]); before = pre()
        deny(f"{sname}: seller removes winning bidder", r'cannot remove the bidder',
             lambda: seller("current_bidder_id=NULL"))
        check(f"{sname}: remove bidder -> nothing changed", pre(), before)
    # S4: clearing winner fields while keeping the bidder would make the round re-settleable.
    reset(**states['S4 previous round already settled']); before = pre()
    deny("S4: seller clears winner but keeps bidder (re-settlement attempt)", r'cleared together with its bidder',
         lambda: seller("winner_id=NULL, winning_bid=NULL, winner_username=NULL"))
    check("S4: re-settlement attempt -> nothing changed", pre(), before)
    deny("S4: seller cannot change round_number", r'may not change these live show fields: round_number',
         lambda: seller("round_number=0"))
    # Timer tricks with an unsettled bidder.
    reset(**states['S2 timer expired, bidder holds unsettled round']); before = pre()
    deny("S2: seller clears timer on expired unsettled round (would block settlement)", r'must be settled first',
         lambda: seller("ends_at=NULL"))
    deny("S2: seller revives expired unsettled round", r'must be settled first',
         lambda: seller("ends_at=now()+interval '60 seconds'"))
    check("S2: timer tricks -> nothing changed", pre(), before)
    reset(**states['S5 timer running, bidder winning']); before = pre()
    deny("S5: seller shortens running timer", r'only be extended', lambda: seller("ends_at=now()+interval '1 second'"))
    deny("S5: seller toggles sudden death", r'only be reset between rounds|locked', lambda: seller("sudden_death_active=true"))
    deny("S5: seller edits anti-snipe counter", r'only be reset to 0', lambda: seller("snipe_extends=2"))
    deny("S5: seller changes shipping during the round", r'locked while a bidder', lambda: seller("shipping_price=0"))
    deny("S5: seller sets instant-win price below current bid + increment", r'at least the current bid', lambda: seller("snipe_price=25.5"))
    check("S5: running-round tricks -> nothing changed", pre(), before)
    # Opening price with nobody holding the bid is configuration, and it cannot settle anything.
    reset(ends='-5 seconds')
    ok("S2b: seller sets opening price 999 with no bidder (configuration only)", lambda: seller("current_bid=999"))
    r = ok("S2b: settlement of that round", lambda: finalize(SELLER))
    check("S2b: no winner, no order from an opening price", ((r or {}).get('no_winner'), counts()[0]), (True, 0))

    # ---------- Settlement after manipulation attempts stays correct ----------
    reset(**states['S2 timer expired, bidder holds unsettled round'])
    setup("INSERT INTO public.live_bids(stream_id,bidder_id,amount,round_number) VALUES (%s,%s,25,0)", (A, BUYER))
    r = ok("S2: legitimate finalize after attacks", lambda: finalize(SELLER))
    check("S2: winner/amount/round from the real high bid", state()[1:6], (BUYER, BUYER, '25', 'buyer', 1))
    check("S2: one order at bid + shipping (25 + 5)", q("SELECT count(*), max(amount)::text FROM public.orders WHERE stream_id=%s", (A,))[0], (1, '30'))
    r = ok("S2: second finalize is idempotent", lambda: finalize(BUYER))
    check("S2: second finalize -> already_finalized, still one order", ((r or {}).get('already_finalized'), counts()[0]), (True, 1))

    # ---------- Legitimate seller flows (exact app patches) ----------
    reset(ends=None, current_bid=0)
    ok("L1 seller start round (Start Auction patch)", lambda: seller(
        "status='live', listing_type='auction', starting_bid=12, default_starting_bid=12, default_timer_sec=30, "
        "current_bid=12, current_bidder_id=NULL, current_item='Charizard', item_description='NM', shipping_price=5, "
        "shipping_method='ground', ends_at=now()+interval '30 seconds', winner_id=NULL, winning_bid=NULL, "
        "winner_username=NULL, snipe_extends=0, snipe_price=50, sudden_death_active=false, quick_start_quantity=1, "
        "quick_start_remaining=0, voice_trigger_enabled=true, voice_trigger_phrase='next', auction_reveal_mode='none'"))
    ok("L2 buyer bids 13", lambda: bid(BUYER, 13))
    ok("L3 buyer2 outbids 15", lambda: bid(BUYER2, 15))
    ok("L4 seller extends running timer +10s (voice 'extend')", lambda: seller("ends_at=ends_at+interval '10 seconds'"))
    ok("L5 seller sets instant-win price above current bid", lambda: seller("snipe_price=40"))
    ok("L6 seller clears instant-win price", lambda: seller("snipe_price=NULL"))
    ok("L7 seller presentation changes mid-round (slow mode, KO, break, filter, collab, pause text)", lambda: seller(
        "chat_slow_mode_sec=5, ko_accepts_requests=true, break_mode='closed', video_filter='warm', "
        "allow_collab_requests=false, pause_message='brb', auction_reveal_mode='spin', pinned_card='{\"name\":\"x\"}'"))
    setup("UPDATE public.live_streams SET ends_at=now()-interval '1 second' WHERE id=%s", (A,))
    r = ok("L8 seller finalizes expired round", lambda: finalize(SELLER))
    check("L8 settled to buyer2 at 15, round 1", state()[1:6], (BUYER2, BUYER2, '15', 'buyer2', 1))
    ok("L9 seller post-sale clear {ends_at:null,current_bidder_id:null,current_bid:0}",
       lambda: seller("ends_at=NULL, current_bidder_id=NULL, current_bid=0"))
    ok("L10 seller quick-starts next round (clears winners)", lambda: seller(
        "status='live', listing_type='auction', starting_bid=13, default_starting_bid=13, default_timer_sec=30, "
        "current_bid=13, current_bidder_id=NULL, current_item='Bid #2', ends_at=now()+interval '30 seconds', "
        "winner_id=NULL, winning_bid=NULL, winner_username=NULL, snipe_extends=0, snipe_price=NULL, "
        "sudden_death_active=false, shipping_price=5, shipping_method='ground'"))
    setup("UPDATE public.orders SET payment_status='paid' WHERE stream_id=%s", (A,))  # buyer2 pays for round 1
    ok("L11 buyer2 bids 15 again in the new round (new round number, no collision)", lambda: bid(BUYER2, 15))
    reset(ends=None, current_bid=0)
    ok("L12 hype pin without timer (item, opening price, image)", lambda: seller(
        "current_item='Pikachu', current_bid=8, current_bidder_id=NULL, item_image_url='https://x/y.jpg', current_condition='NM'"))
    ok("L13 save auction defaults", lambda: seller(
        "default_timer_sec=45, default_starting_bid=2, shipping_price=4, shipping_method='ground', quick_start_quantity=3, "
        "voice_trigger_enabled=true, voice_trigger_phrase='go', chat_slow_mode_sec=0, auction_reveal_mode='none'"))
    ok("L14 pause and resume show", lambda: (seller("status='paused', is_active=false, pause_until=now()+interval '3 hours', pause_started_at=now()"),
                                              seller("status='live', is_active=true, pause_until=NULL, pause_message=NULL, pause_started_at=NULL")))
    reset(ends='-5 seconds')
    r = ok("L15 no-winner round closes", lambda: finalize(SELLER))
    check("L15 no-winner advances round_number 0 -> 1 and reports it", ((r or {}).get('round_number'), state()[5], state()[6]), (1, 1, True))
    ok("L16 seller clear after no-winner", lambda: seller("ends_at=NULL, current_bidder_id=NULL, current_bid=0"))
    for col, val in (('seller_id', SELLER2), ('mode', "'show_off'"), ('minutes_credited', '999'), ('promotion_score', '99'),
                     ('creator_tier', "'elite'"), ('is_demo', 'true'), ('cf_whip_url', "'rtmp://evil'"),
                     ('inactivity_auto_end_after', "now()+interval '9 days'"), ('total_promoted_amount', '0.01')):
        p = (val,) if col == 'seller_id' else ()
        if col == 'cf_whip_url' and not HAS_WHIP_COLUMN:
            check("L17 protected field cf_whip_url no longer exists after camera-security step B (nothing to change)", HAS_WHIP_COLUMN, False)
            continue
        deny(f"L17 seller cannot change protected field {col}", rf'may not change these live show fields: {col}',
             lambda: seller(f"{col}=%s" if p else f"{col}={val}", p))
    reset(ends='60 seconds')
    deny("L18 new round cannot start carrying a winner", r'cannot assign a winner',
         lambda: (seller("ends_at=NULL"), seller("ends_at=now()+interval '30 seconds', winner_id=%s", (BUYER,))))

    # ---------- place_live_bid ordering and duplicate keys ----------
    reset(current_bid=29)
    setup("INSERT INTO public.live_bids(stream_id,bidder_id,amount,round_number,created_at) VALUES (%s,%s,30,0,now()-interval '1 minute')", (A, BUYER))
    before = pre()
    deny("P1 reused (bidder, round, amount) key -> clear error, not a fake 'duplicate' success",
         r'already placed a \$30 bid in this round', lambda: bid(BUYER, 30))
    check("P1 show state and bid rows unchanged", pre(), before)
    check("P1 no audit entry written", q("SELECT count(*) FROM public.audit_logs WHERE action='live_bid_placed' AND target_id=%s AND (meta->>'amount')::numeric=30", (A,))[0][0], 0)
    reset()
    ok("P2 bid 11", lambda: bid(BUYER, 11))
    r = ok("P2 identical retry inside 2s", lambda: bid(BUYER, 11))
    check("P2 retry reported duplicate, one bid row", ((r or {}).get('duplicate'), counts()[1]), (True, 1))
    deny("P3 seller self-bid", r'Sellers cannot bid', lambda: bid(SELLER, 20))
    deny("P4 restricted bidder", r'restricted from bidding', lambda: bid(RESTRICTED, 20))
    deny("P5 blocked bidder", r'blocked from bidding', lambda: bid(BLOCKED, 20))
    deny("P6 below increment", r'Bid must be at least', lambda: bid(BUYER2, 11.5))
    setup("INSERT INTO public.orders(stream_id,buyer_id,amount,payment_status) VALUES (NULL,%s,1,'awaiting_payment')", (BUYER2,))
    deny("P7 unpaid order blocks bidding", r'Pay your pending order', lambda: bid(BUYER2, 20))
    setup("DELETE FROM public.orders WHERE buyer_id=%s AND stream_id IS NULL", (BUYER2,))
    reset(ends='-1 seconds')
    deny("P8 bid after expiry", r'Auction not running', lambda: bid(BUYER, 20))
    deny("P9 Flex show refuses bids", r'Flex streams are social-only', lambda: bid(BUYER, 20, FLEX))
    # anti-snipe + sudden death
    reset(sudden_death_enabled=True)
    for amt in (20, 30, 40):
        setup("UPDATE public.live_streams SET ends_at=now()+interval '2 seconds' WHERE id=%s", (A,))
        r = ok(f"P10 anti-snipe bid {amt} inside last 3s", lambda: bid(BUYER, amt))
    check("P10 three extensions -> sudden death active", (state()[7], state()[8]), (3, True))
    r = ok("P11 sudden-death winning bid", lambda: bid(BUYER2, 50))
    check("P11 sudden death resolved, flagged in bid history", (state()[8], q("SELECT count(*) FILTER (WHERE was_anti_snipe), count(*) FILTER (WHERE was_sudden_death) FROM public.live_bids WHERE stream_id=%s", (A,))[0]), (False, (3, 1)))
    # instant win
    reset()
    r = ok("P12 instant win at configured price", lambda: user(BUYER, "SELECT public.buy_live_auction_now(%s)", (A,))[0][0])
    check("P12 settled at 100 to buyer, one order (100 + 5)", (state()[1:4], q("SELECT count(*), max(amount)::text FROM public.orders WHERE stream_id=%s", (A,))[0]), ((BUYER, BUYER, '100'), (1, '105')))

    # ---------- Trusted-path integrity ----------
    setup("""CREATE OR REPLACE FUNCTION public.rogue_assign(_s uuid, _b uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
             AS $$ BEGIN UPDATE public.live_streams SET current_bidder_id=_b, current_bid=999 WHERE id=_s; END $$""")
    setup("""CREATE OR REPLACE FUNCTION public.place_live_bid_x(_s uuid, _a numeric) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
             AS $$ BEGIN UPDATE public.live_streams SET current_bidder_id=auth.uid(), current_bid=_a WHERE id=_s; END $$""")
    setup("CREATE SCHEMA IF NOT EXISTS evil")
    setup("""CREATE OR REPLACE FUNCTION evil.place_live_bid(_s uuid, _a numeric) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
             AS $$ BEGIN UPDATE public.live_streams SET current_bidder_id=auth.uid(), current_bid=_a WHERE id=_s; END $$""")
    setup("""CREATE OR REPLACE FUNCTION public.rogue_finalize(_s uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
             AS $$ BEGIN RETURN public.finalize_auction_round(_s); END $$""")
    setup("""CREATE OR REPLACE FUNCTION public.rogue_sql(_s uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
             AS $$ SELECT public.finalize_auction_round(_s) $$""")
    setup("GRANT USAGE ON SCHEMA evil TO authenticated; GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA evil TO authenticated")
    reset()
    before = pre()
    deny("T1 unapproved definer routine as seller cannot assign a bidder", r'cannot assign a bidder', lambda: user(SELLER, "SELECT public.rogue_assign(%s,%s)", (A, BUYER2)))
    deny("T1 unapproved definer routine as buyer", r'not permitted', lambda: user(BUYER, "SELECT public.rogue_assign(%s,%s)", (A, BUYER)))
    deny("T1 unapproved definer routine with no sign-in", r'Not authorized', lambda: system("SELECT public.rogue_assign(%s,%s)", (A, BUYER)))
    deny("T2 look-alike name public.place_live_bid_x", r'not permitted', lambda: user(BUYER, "SELECT public.place_live_bid_x(%s,50)", (A,)))
    deny("T2 same name in another schema evil.place_live_bid", r'not permitted', lambda: user(BUYER, "SELECT evil.place_live_bid(%s,50)", (A,)))
    deny("T5 database owner at top level is NOT trusted by itself", r'Not authorized', lambda: system("UPDATE public.live_streams SET winner_id=%s WHERE id=%s", (BUYER, A)))
    deny("T6 anonymous code block as owner is NOT trusted", r'Not authorized', lambda: system(
        f"DO $$ BEGIN UPDATE public.live_streams SET winner_id='{BUYER}' WHERE id='{A}'; END $$"))
    check("T1-T6 nothing changed", pre(), before)
    reset(ends='-5 seconds', current_bid=25, current_bidder_id=BUYER)
    before = pre()
    deny("T3 wrapper around finalize (unapproved outer frame) as seller", r'cannot assign a winner', lambda: user(SELLER, "SELECT public.rogue_finalize(%s)", (A,)))
    deny("T4 SQL-language wrapper around finalize (scheduled context)", r'Not authorized', lambda: system("SELECT public.rogue_sql(%s)", (A,)))
    check("T3-T4 no order, no winner written (whole call rolled back)", pre(), before)
    setup("GRANT CREATE ON SCHEMA public TO authenticated")  # worst case: users can create functions
    deny("T7 signed-in user cannot replace an approved routine", r'must be owner', lambda: user(BUYER,
        "CREATE OR REPLACE FUNCTION public.place_live_bid(_stream_id uuid, _amount numeric) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$"))
    user(BUYER, """CREATE FUNCTION public.mine(_s uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
                   BEGIN UPDATE public.live_streams SET winner_id=auth.uid(), winning_bid=1 WHERE id=_s; END $$""")
    deny("T7 user-owned definer routine is not trusted (open test row)", r'not permitted', lambda: user(BUYER, "SELECT public.mine(%s)", (D,)))
    setup("REVOKE CREATE ON SCHEMA public FROM authenticated; DROP FUNCTION public.mine(uuid)")

    # ---------- Approved routines keep working, limited to their fields ----------
    reset()
    ok("R1 viewer activity ping (touch_live_stream_activity)", lambda: user(BUYER, "SELECT public.touch_live_stream_activity(%s,'chat')", (A,)))
    check("R1 only activity fields changed", q("SELECT last_activity_type FROM public.live_streams WHERE id=%s", (A,))[0][0], 'chat')
    ok("R2 host confirm (confirm_live_stream_active)", lambda: user(SELLER, "SELECT public.confirm_live_stream_active(%s)", (A,)))
    ok("R3 Flex extension (extend_flex_live_session)", lambda: user(SELLER, "SELECT public.extend_flex_live_session(%s)", (FLEX,)))
    setup("UPDATE public.live_streams SET last_activity_at=now()-interval '2 hours', inactivity_warning_at=now()-interval '1 hour', inactivity_auto_end_after=now()-interval '1 minute' WHERE id=%s", (D,))
    ok("R4 scheduled inactivity safety (apply_live_stream_safety)", lambda: system("SELECT public.apply_live_stream_safety(NULL)"))
    check("R4 inactive show ended with reason", q("SELECT status, auto_end_reason FROM public.live_streams WHERE id=%s", (D,))[0], ('ended', 'extended_inactivity'))
    setup("UPDATE public.live_streams SET status='live', is_active=true, ended_at=NULL, auto_end_reason=NULL, last_activity_at=now()-interval '2 hours', last_host_confirmed_at=NULL WHERE id=%s", (D,))
    ok("R5 scheduled inactivity sweep (sweep_inactive_streams)", lambda: system("SELECT * FROM public.sweep_inactive_streams()"))
    check("R5 inactive show ended", q("SELECT status FROM public.live_streams WHERE id=%s", (D,))[0][0], 'ended')
    setup("UPDATE public.live_streams SET status='live', is_active=true, ended_at=NULL, auto_end_reason=NULL, last_activity_at=now() WHERE id=%s", (D,))
    reset(ends='-20 seconds', current_bid=21, current_bidder_id=BUYER, quick_start_remaining=2)
    ok("R6 scheduled stuck-auction sweep settles the expired round and re-arms the next one", lambda: system("SELECT public.sweep_stuck_auctions()"))
    check("R6 one order for the real high bidder at bid + shipping (21 + 5)", q("SELECT count(*), max(buyer_id::text), max(amount)::text FROM public.orders WHERE stream_id=%s", (A,))[0], (1, BUYER, '26'))
    check("R6 next round open with bidder/winner cleared, quick-start 2 -> 1", (state()[1], state()[2], state()[6], q("SELECT quick_start_remaining FROM public.live_streams WHERE id=%s", (A,))[0][0]), (None, None, False, 1))
    reset(ends='-3 minutes', current_bid=22, current_bidder_id=BUYER2)
    ok("R8 platform reconciliation settles a missed round", lambda: system("SELECT public.run_platform_reconciliation()"))
    check("R8 settled to buyer2", state()[2], BUYER2)
    reset(ends='60 seconds', current_bid=23, current_bidder_id=BUYER)
    setup("INSERT INTO public.live_bids(stream_id,bidder_id,amount,round_number) VALUES (%s,%s,23,0)", (A, BUYER))
    deny("R9 seller cannot use the admin early-close tool", r'Insufficient permissions', lambda: user(SELLER, "SELECT public.admin_replay_finalize(%s)", (A,)))
    ok("R9 admin early-close and settle (admin_replay_finalize)", lambda: user(ADMIN, "SELECT public.admin_replay_finalize(%s)", (A,)))
    check("R9 settled to the real high bidder at 23", state()[1:4], (BUYER, BUYER, '23'))
    ok("R10 admin force re-arm after settlement", lambda: user(ADMIN, "SELECT public.admin_force_rearm(%s)", (A,)))
    reset(ends='-5 seconds', current_bid=24, current_bidder_id=BUYER)
    deny("R11 re-arm refused while the round has an unsettled bidder", r'unsettled winning bidder', lambda: user(SELLER, "SELECT public.rearm_next_round(%s)", (A,)))
    deny("R11 admin force re-arm also refused while unsettled", r'unsettled winning bidder', lambda: user(ADMIN, "SELECT public.admin_force_rearm(%s)", (A,)))

    # ---------- Staff, ordinary users, service role ----------
    reset(D, ends='60 seconds', current_bid=25, current_bidder_id=BUYER)
    _adm_end = lambda: user(ADMIN, "UPDATE public.live_streams SET status='ended', is_active=false, ended_at=now(), auto_end_reason='moderation' WHERE id=%s", (D,))
    if os.environ.get('GUARD_WITH_SETTLEMENT_FIXES'):
        # settlement_fixes_v1 changes this one behaviour on purpose: the show here has an unsettled bidder.
        deny("S-ADM (with settlement fixes) admin cannot end a show over an unsettled bidder", r'Wait for the timer to finish', _adm_end)
        reset(D, ends='60 seconds', current_bid=25)
        ok("S-ADM admin ends another seller's show with no bidder (moderation fields)", _adm_end)
    else:
        ok("S-ADM admin ends another seller's show (moderation fields)", _adm_end)
    reset(D, ends='60 seconds', current_bid=25, current_bidder_id=BUYER)
    for col, val in (('winner_id', f"'{BUYER2}'"), ('winning_bid', '1'), ('current_bidder_id', f"'{BUYER2}'"),
                     ('current_bid', '999'), ('ends_at', 'NULL'), ('seller_id', f"'{SELLER2}'"), ('round_number', '7'),
                     ('shipping_price', '0')):
        deny(f"S-ADM admin cannot change {col} directly", rf'Staff may not change these live show fields: {col}',
             lambda: user(ADMIN, f"UPDATE public.live_streams SET {col}={val} WHERE id=%s", (D,)))
    deny("S-OWN owner role cannot assign a winner directly", r'Staff may not change.*winner_id', lambda: user(OWNER, "UPDATE public.live_streams SET winner_id=%s WHERE id=%s", (BUYER, D)))
    for col, val in (('current_bid', '999'), ('status', "'ended'"), ('ends_at', "now()+interval '1 hour'"), ('title', "'x'")):
        deny(f"U-ORD ordinary user cannot change {col} (open test row)", r'not permitted',
             lambda: user(OUTSIDER, f"UPDATE public.live_streams SET {col}={val} WHERE id=%s", (D,)))
    reset()
    check("U-RLS ordinary user write to a normal show matches zero rows", user(BUYER, "UPDATE public.live_streams SET current_bid=999 WHERE id=%s", (A,)), 0)
    ok("SR service role maintenance update", lambda: run('service_role', None, "UPDATE public.live_streams SET title='maint' WHERE id=%s", (A,), claims_role='service_role'))
    # Dec 5 2026: only the VERIFIED token role counts as the server credential; the session role alone does not.
    for col, val in (('title', "'maint2'"), ('current_bid', '999'), ('winner_id', f"'{BUYER}'"), ('status', "'ended'")):
        deny(f"SR2 server database role without a verified token cannot change {col}", r'not authorized|not permitted',
             lambda: run('service_role', None, f"UPDATE public.live_streams SET {col}={val} WHERE id=%s", (A,)))
    deny("SR3 server database role carrying a signed-in member's token is not the server credential", r'not authorized|not permitted',
         lambda: run('service_role', OUTSIDER, "UPDATE public.live_streams SET title='maint3' WHERE id=%s", (A,), claims_role='authenticated'))
    ok("SR4 verified server token still works after the refused attempts", lambda: run('service_role', None, "UPDATE public.live_streams SET title='maint' WHERE id=%s", (A,), claims_role='service_role'))

def main():
    if PHASE == 'seed':
        seed(); return
    baseline() if PHASE == 'baseline' else candidate()
    print(f"\n{PHASE}: {len(passed)} passed, {len(failed)} failed")
    if failed:
        print("FAILED:"); [print("  -", f) for f in failed]
        sys.exit(1)

main()
