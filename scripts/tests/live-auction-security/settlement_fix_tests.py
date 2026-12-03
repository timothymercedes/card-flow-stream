#!/usr/bin/env python3
"""Isolated checks for settlement_fixes_v1 (layered on live_stream_guard_v2).
Connects ONLY to the disposable database in GUARD_DSN (started by
run_settlement_fix_tests.sh). Helpers are reused from guard_tests.py."""
import os, sys, threading, time
import psycopg

HERE = os.path.dirname(os.path.abspath(__file__))
MODE = sys.argv[1]
sys.argv = [sys.argv[0], 'candidate']
exec(open(os.path.join(HERE, 'guard_tests.py')).read().rsplit('\nmain()', 1)[0], globals())

_reset = reset
def reset(sid=A, **kw):
    """guard_tests.reset plus: show switched on, and no unpaid order left that would block bidding."""
    for k, v in (('is_active', True), ('ended_at', None), ('auto_end_reason', None), ('pause_until', None)):
        kw.setdefault(k, v)
    _reset(sid, **kw)
    setup("UPDATE public.orders SET payment_status='paid' WHERE payment_status='awaiting_payment'")

DEL = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'   # account that asks to be deleted
UNSETTLED = "current_bidder_id IS NOT NULL AND NOT (winner_id IS NOT DISTINCT FROM current_bidder_id AND winning_bid IS NOT DISTINCT FROM current_bid)"

def service(sql, params=None):
    return run('service_role', None, sql, params, claims_role='service_role')

def expire(sid=A):
    setup("UPDATE public.live_streams SET ends_at = now() - interval '1 second' WHERE id=%s", (sid,))

def age_bids(sid=A):
    """Move earlier bids outside the 2-second same-amount retry window."""
    setup("UPDATE public.live_bids SET created_at = created_at - interval '1 minute' WHERE stream_id=%s", (sid,))

def pay_all(sid=A):
    setup("UPDATE public.orders SET payment_status='paid' WHERE stream_id=%s", (sid,))

def inactive(sid=A, hours=3, warned=False):
    """Host silent for `hours`. warned=True: the inactivity warning was already issued and its grace period is over."""
    setup("UPDATE public.live_streams SET last_activity_at = now() - make_interval(hours => %s), last_host_confirmed_at=NULL, "
          "inactivity_warning_at = CASE WHEN %s THEN now() - interval '1 hour' END, "
          "inactivity_auto_end_after = CASE WHEN %s THEN now() - interval '1 minute' END WHERE id=%s", (hours, warned, warned, sid))

def show(sid=A):
    return q(f"SELECT status, current_bidder_id::text, winner_id::text, ({UNSETTLED}) AS unsettled FROM public.live_streams WHERE id=%s", (sid,))[0]

HAS_ROUND = q("SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='orders' AND column_name='auction_round'")[0][0] == 1
ROUND = 'auction_round' if HAS_ROUND else 'NULL::int'

def orders(sid=A):
    return q(f"SELECT buyer_id::text, amount::text, {ROUND}, auction_number FROM public.orders WHERE stream_id=%s ORDER BY created_at, auction_number", (sid,))

def new_round(sid=A, start=10, uid=SELLER):
    return seller("current_bidder_id=NULL, winner_id=NULL, winning_bid=NULL, winner_username=NULL, current_bid=%s, "
                  "ends_at=now()+interval '30 seconds', snipe_extends=0, sudden_death_active=false", (start,), sid=sid, uid=uid)

def win(uid, amount, sid=A):
    """Bid, let the timer run out, settle as the seller. Returns finalize's reply."""
    age_bids(sid); bid(uid, amount, sid); expire(sid)
    return finalize(SELLER if sid == A else uid, sid)

def audit(action, target=None):
    return q("SELECT count(*) FROM public.audit_logs WHERE action=%s AND (%s::uuid IS NULL OR target_id=%s::uuid)", (action, target, target))[0][0]

def ensure_del_user():
    setup("INSERT INTO public.profiles(id,username,full_name,address_country) VALUES (%s,'leaver','Leaver','US') ON CONFLICT DO NOTHING", (DEL,))
    setup("INSERT INTO auth.users(id) VALUES (%s) ON CONFLICT DO NOTHING", (DEL,))

def clean_del():
    setup("UPDATE public.live_streams SET current_bidder_id=NULL WHERE current_bidder_id=%s", (DEL,))
    setup("DELETE FROM public.orders WHERE buyer_id=%s", (DEL,))

# =============================================================================
def reproduce():
    print("\n== REPRODUCTION on Guard V2 alone (the three issues exist before the fixes) ==")
    reset(); bid(BUYER, 20)
    ok("X1a V2: seller ends the show while a bidder holds a running round", lambda: seller("status='ended', is_active=false, ended_at=now()"))
    check("X1a V2: show ended with the bidder stranded (ended, bidder set, no winner, unsettled)", show(), ('ended', BUYER, None, True))
    check("X1a V2: no order was created", counts()[0], 0)
    deny("X1a V2: the stranded round can no longer be settled", r'Only a live auction can be finalized', lambda: finalize(SELLER))
    reset(); bid(BUYER, 20)
    ok("X1b V2: seller pauses the show while a bidder holds the round", lambda: seller("status='paused', is_active=false"))
    check("X1b V2: paused with an unsettled bidder", show()[::3], ('paused', True))
    reset(); bid(BUYER, 20); expire(); inactive()
    ok("X1c V2: inactivity sweep runs", lambda: system("SELECT * FROM public.sweep_inactive_streams()"))
    check("X1c V2: auto-ended with the winning bidder never settled", show(), ('ended', BUYER, None, True))
    check("X1c V2: no order was created", counts()[0], 0)

    reset(); bid(BUYER, 20)
    ok("X2 V2: account deletion's server statement clears the high bidder of an unsettled round",
       lambda: service("UPDATE public.live_streams SET current_bidder_id=NULL WHERE current_bidder_id=%s", (BUYER,)))
    check("X2 V2: high bidder wiped", show()[1], None)
    expire(); r = finalize(SELLER)
    check("X2 V2: the round then closes with no winner and no order", (r.get('no_winner'), counts()[0]), (True, 0))

    reset(); r1 = win(BUYER, 20); pay_all(); new_round()
    r2 = win(BUYER, 20)
    check("X3 V2: second same-price win creates NO second order", len(orders()), 1)
    check("X3 V2: finalize reports the FIRST item's order for the second item", r2.get('order_id'), r1.get('order_id'))

    reset()
    setup("UPDATE public.live_streams SET started_at = now() - interval '90 minutes', minutes_credited=0 WHERE id=%s", (A,))
    deny("X4 V2: seller's streaming-minutes credit is refused by Guard V2 alone", r'may not change these live show fields: minutes_credited',
         lambda: user(SELLER, "SELECT public.record_stream_minutes(%s)", (A,)))

# =============================================================================
def fixes():
    print("\n== FIX 1: pause / end / inactivity auto-end never strands a winning bidder ==")
    reset(); bid(BUYER, 20)
    deny("P1 seller cannot end the show while a bidder holds a running round", r'Wait for the timer to finish', lambda: seller("status='ended', is_active=false, ended_at=now()"))
    deny("P2 seller cannot pause it either", r'Wait for the timer to finish', lambda: seller("status='paused', pause_until=now()+interval '1 hour'"))
    deny("P3 seller cannot switch the show inactive", r'Wait for the timer to finish', lambda: seller("is_active=false"))
    deny("P4 seller cannot stamp an end time", r'Wait for the timer to finish', lambda: seller("ended_at=now()"))
    deny("P5 seller cannot move it back to scheduled", r'Wait for the timer to finish', lambda: seller("status='scheduled'"))
    check("P6 bidder and bid preserved after the refused attempts", (show(), state()[0]), (('live', BUYER, None, True), '20'))
    ok("P7 presentation change still works mid-round", lambda: seller("chat_slow_mode_sec=5"))
    expire()
    deny("P8 expired but unsettled: end refused with 'settle first'", r'Settle the round first', lambda: seller("status='ended', is_active=false, ended_at=now()"))
    deny("P9 expired but unsettled: pause refused", r'Settle the round first', lambda: seller("status='paused'"))
    r = ok("P10 seller settles the round", lambda: finalize(SELLER))
    check("P10 order created for the bidder (bid 20 + 5 shipping)", orders(), [(BUYER, '25', 1, 1)])
    ok("P11 after settlement the seller can pause", lambda: seller("status='paused', is_active=false, pause_until=now()+interval '1 hour', pause_started_at=now()"))
    ok("P12 ... resume", lambda: seller("status='live', is_active=true, pause_until=NULL, pause_started_at=NULL"))
    ok("P13 ... and end the show", lambda: seller("status='ended', is_active=false, ended_at=now()"))
    check("P13 ended with the winner recorded and exactly one order", (show(), counts()[0]), (('ended', BUYER, BUYER, False), 1))
    reset()
    ok("P14 no bidder, timer running: pause still allowed", lambda: seller("status='paused', is_active=false"))
    ok("P15 no bidder: end still allowed", lambda: seller("status='ended', is_active=false, ended_at=now()"))
    reset(); bid(BUYER, 20); setup("UPDATE public.live_streams SET status='paused' WHERE id=%s", (A,)); expire()
    deny("P16 legacy state (already paused with an unsettled bidder): cannot be ended", r'Settle the round first', lambda: seller("status='ended', is_active=false, ended_at=now()"))
    ok("P17 legacy state: seller can resume", lambda: seller("status='live', is_active=true"))
    ok("P18 legacy state: then settle", lambda: finalize(SELLER))
    check("P18 order created", orders(), [(BUYER, '25', 1, 1)])

    reset(sid=D); bid(BUYER, 20, sid=D)
    deny("P19 admin cannot end another seller's show over an unsettled bidder", r'Wait for the timer to finish',
         lambda: user(ADMIN, "UPDATE public.live_streams SET status='ended', is_active=false, ended_at=now() WHERE id=%s", (D,)))
    deny("P20 owner cannot either", r'Wait for the timer to finish',
         lambda: user(OWNER, "UPDATE public.live_streams SET status='ended', is_active=false, ended_at=now() WHERE id=%s", (D,)))
    ok("P21 admin closes the round through the existing admin settle action", lambda: user(ADMIN, "SELECT public.admin_replay_finalize(%s)", (D,)))
    ok("P22 admin can then end the show", lambda: user(ADMIN, "UPDATE public.live_streams SET status='ended', is_active=false, ended_at=now() WHERE id=%s", (D,)))
    check("P22 ended, winner recorded, one order", (show(D), len(orders(D))), (('ended', BUYER, BUYER, False), 1))
    deny("P23 ordinary user still cannot end someone's show", r'not permitted',
         lambda: (reset(sid=D), user(OUTSIDER, "UPDATE public.live_streams SET status='ended' WHERE id=%s", (D,))))

    print("\n-- inactivity auto-end --")
    reset(); bid(BUYER, 20); expire(); inactive()
    r = ok("I1 inactivity sweep over an expired, unsettled round", lambda: system("SELECT ended_stream_id::text, reason FROM public.sweep_inactive_streams()"))
    check("I1 sweep reports the show ended", (A, 'inactivity_auto_end') in (r or []), True)
    check("I1 round settled first: winner = bidder, show ended", show(), ('ended', BUYER, BUYER, False))
    check("I1 order for the right buyer and amount", orders(), [(BUYER, '25', 1, 1)])
    check("I1 buyer was told to pay", q("SELECT count(*) FROM public.notifications WHERE user_id=%s AND type='won'", (BUYER,))[0][0] >= 1, True)
    ok("I2 sweep again: nothing more happens", lambda: system("SELECT * FROM public.sweep_inactive_streams()"))
    check("I2 still exactly one order", counts()[0], 1)
    reset(); bid(BUYER, 20); inactive()
    ok("I3 sweep while the round is still running", lambda: system("SELECT * FROM public.sweep_inactive_streams()"))
    check("I3 show left open, bidder preserved", show(), ('live', BUYER, None, True))
    expire(); ok("I4 next sweep after the timer ran out", lambda: system("SELECT * FROM public.sweep_inactive_streams()"))
    check("I4 settled then ended", (show(), counts()[0]), (('ended', BUYER, BUYER, False), 1))
    reset(); bid(BUYER, 20); setup("UPDATE public.live_streams SET ends_at=NULL WHERE id=%s", (A,)); inactive()
    n0 = audit('inactivity_end_deferred_unsettled', A)
    ok("I5 legacy unsettled bidder with no timer: sweep twice", lambda: (system("SELECT * FROM public.sweep_inactive_streams()"), system("SELECT * FROM public.sweep_inactive_streams()")))
    check("I5 show left open for staff review, bidder preserved", show(), ('live', BUYER, None, True))
    check("I5 one audit entry (not one per sweep)", audit('inactivity_end_deferred_unsettled', A) - n0, 1)
    reset(); bid(BUYER, 20); expire(); inactive()
    setup("INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,auction_round,payment_status) VALUES (%s,%s,%s,99,1,'paid')", (A, BUYER2, SELLER))
    n0 = audit('inactivity_settle_failed', A)
    ok("I6 settlement fails during the sweep (forced collision)", lambda: system("SELECT * FROM public.sweep_inactive_streams()"))
    check("I6 show NOT ended, bidder preserved, failure audited", (show(), audit('inactivity_settle_failed', A) - n0), (('live', BUYER, None, True), 1))
    reset(); inactive()
    ok("I7 inactive show with no bidder", lambda: system("SELECT * FROM public.sweep_inactive_streams()"))
    check("I7 ends as before", show()[0], 'ended')
    reset(sid=FLEX, mode='show_off', stream_type='show_off'); inactive(FLEX)
    ok("I8 inactive Flex show", lambda: system("SELECT * FROM public.sweep_inactive_streams()"))
    check("I8 ends as before, no settlement attempted", (show(FLEX)[0], counts(FLEX)[0]), ('ended', 0))
    reset(); bid(BUYER, 20); expire(); inactive(warned=True)
    ok("I9a 5-minute reconciliation over a just-expired unsettled round does not error", lambda: system("SELECT public.run_platform_reconciliation()"))
    check("I9a safety routine skipped the show: still live, bidder preserved", (show(), counts()[0]), (('live', BUYER, None, True), 0))
    setup("UPDATE public.live_streams SET ends_at = now() - interval '3 minutes' WHERE id=%s", (A,))
    ok("I9b reconciliation once the round is 2+ minutes overdue", lambda: system("SELECT public.run_platform_reconciliation()"))
    check("I9b round settled first, then the show ended, one order", (show(), orders()), (('ended', BUYER, BUYER, False), [(BUYER, '25', 1, 1)]))
    reset(); bid(BUYER, 20); inactive(warned=True)
    ok("I10 seller-triggered safety check over a running unsettled round", lambda: user(SELLER, "SELECT public.apply_live_stream_safety(%s)", (A,)))
    check("I10 show not ended, bidder preserved", show(), ('live', BUYER, None, True))
    expire()
    ok("I10b same, round expired but unsettled", lambda: user(SELLER, "SELECT public.apply_live_stream_safety(%s)", (A,)))
    check("I10b show not ended, bidder preserved", show(), ('live', BUYER, None, True))
    reset(); inactive(warned=True)
    ok("I11 safety routine with no bidder", lambda: system("SELECT public.apply_live_stream_safety(%s)", (A,)))
    check("I11 ends as before", q("SELECT status, auto_end_reason FROM public.live_streams WHERE id=%s", (A,))[0], ('ended', 'extended_inactivity'))
    setup("CREATE OR REPLACE FUNCTION public.sweep_inactive_streams_v2() RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN UPDATE public.live_streams SET status='ended' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; END $$")
    reset(); bid(BUYER, 20)
    deny("I12 look-alike routine cannot end a show", r'Not authorized', lambda: system("SELECT public.sweep_inactive_streams_v2()"))
    setup("DROP FUNCTION public.sweep_inactive_streams_v2()")

    print("\n-- streaming minutes (Guard V2 gap closed) --")
    reset(); setup("UPDATE public.live_streams SET started_at = now() - interval '90 minutes', minutes_credited=0 WHERE id=%s", (A,))
    check("M1 seller's minutes credit works", user(SELLER, "SELECT public.record_stream_minutes(%s)", (A,))[0][0], 90)
    check("M2 repeat credits nothing", user(SELLER, "SELECT public.record_stream_minutes(%s)", (A,))[0][0], 0)
    check("M3 another user gets nothing", user(BUYER, "SELECT public.record_stream_minutes(%s)", (A,))[0][0], 0)
    deny("M4 seller cannot write minutes directly", r'may not change these live show fields: minutes_credited', lambda: seller("minutes_credited=1440"))
    check("M5 minutes as credited", q("SELECT minutes_credited FROM public.live_streams WHERE id=%s", (A,))[0][0], 90)

    print("\n== FIX 2: account deletion cannot remove an unsettled high bidder ==")
    ensure_del_user(); clean_del()
    reset(); bid(DEL, 20)
    deny("D1 server code cannot clear the high bidder of an unsettled round (today's deletion statement)", r'cannot be removed or changed',
         lambda: service("UPDATE public.live_streams SET current_bidder_id=NULL WHERE current_bidder_id=%s", (DEL,)))
    deny("D2 server code cannot hand the round to another user", r'cannot be removed or changed', lambda: service("UPDATE public.live_streams SET current_bidder_id=%s WHERE id=%s", (BUYER2, A)))
    deny("D3 server code cannot alter the held bid", r'cannot be removed or changed', lambda: service("UPDATE public.live_streams SET current_bid=1 WHERE id=%s", (A,)))
    ok("D4 server maintenance on other fields still works", lambda: service("UPDATE public.live_streams SET title='maint' WHERE id=%s", (A,)))
    deny("D5 signed-in user cannot call the release routine", r'permission denied for function', lambda: user(DEL, "SELECT public.account_deletion_release_bidder(%s)", (DEL,)))
    deny("D6 anonymous cannot call it", r'permission denied for function', lambda: run('anon', None, "SELECT public.account_deletion_release_bidder(%s)", (DEL,), claims_role='anon'))
    deny("D7 no server credential, no release", r'Not authorized', lambda: system("SELECT public.account_deletion_release_bidder(%s)", (DEL,)))
    n0 = audit('account_deletion_bidder_released')
    r = service("SELECT public.account_deletion_release_bidder(%s)", (DEL,))[0][0]
    check("D8 release refused while the round is unsettled", (r.get('ok'), r.get('reason'), r['streams'][0]['stream_id']), (False, 'unsettled_high_bid', A))
    check("D8 nothing changed, nothing audited", (show(), audit('account_deletion_bidder_released') - n0), (('live', DEL, None, True), 0))
    deny("D9 database itself refuses to delete the profile of a current high bidder", r'violates foreign key constraint', lambda: system("DELETE FROM public.profiles WHERE id=%s", (DEL,)))
    setup("UPDATE public.live_streams SET status='paused' WHERE id=%s", (A,))
    check("D10 same on a paused show", service("SELECT public.account_deletion_release_bidder(%s)", (DEL,))[0][0].get('ok'), False)
    setup("UPDATE public.live_streams SET status='live' WHERE id=%s", (A,)); expire()
    r = ok("D11 the round settles normally for the departing buyer", lambda: finalize(SELLER))
    check("D11 order exists for that buyer", orders(), [(DEL, '25', 1, 1)])
    r = service("SELECT public.account_deletion_release_bidder(%s)", (DEL,))[0][0]
    check("D12 after settlement the release succeeds", (r.get('ok'), r.get('released')), (True, 1))
    check("D12 bidder reference cleared, winner record kept", show(), ('live', None, DEL, False))
    check("D12 release audited with the show snapshot", q("SELECT meta->'streams'->0->>'stream_id', meta->'streams'->0->>'winning_bid' FROM public.audit_logs WHERE action='account_deletion_bidder_released' AND target_id=%s ORDER BY created_at DESC LIMIT 1", (DEL,))[0], (A, '20'))
    ok("D13 profile deletion now succeeds", lambda: system("DELETE FROM public.profiles WHERE id=%s", (DEL,)))
    check("D13 evidence kept: bid history and order still present", (q("SELECT count(*) FROM public.live_bids WHERE stream_id=%s AND bidder_id=%s", (A, DEL))[0][0], len(orders())), (1, 1))
    ok("D14 seller starts the next round afterwards", lambda: new_round())
    expire(); check("D14 ... and an unsold round closes normally", finalize(SELLER).get('no_winner'), True)

    ensure_del_user(); clean_del(); reset()
    check("D15 nothing to release: ok", service("SELECT public.account_deletion_release_bidder(%s)", (DEL,))[0][0], {'ok': True, 'released': 0})
    bid(DEL, 20)
    deny("D15 race: a bid placed after the check still blocks the profile deletion", r'violates foreign key constraint', lambda: system("DELETE FROM public.profiles WHERE id=%s", (DEL,)))
    check("D15 bidder intact", show(), ('live', DEL, None, True))
    reset(); reset(sid=D)
    win(DEL, 20); pay_all(); bid(DEL, 30, sid=D)
    r = service("SELECT public.account_deletion_release_bidder(%s)", (DEL,))[0][0]
    check("D16 settled on one show, unsettled on another: refused as a whole", (r.get('ok'), len(r.get('streams', []))), (False, 1))
    check("D16 the settled show's reference was NOT partially cleared", (show()[1], show(D)[1]), (DEL, DEL))
    reset(sid=D); reset(); bid(DEL, 20); setup("UPDATE public.live_streams SET status='ended', is_active=false WHERE id=%s", (A,))
    r = service("SELECT public.account_deletion_release_bidder(%s)", (DEL,))[0][0]
    check("D17 dead reference on an ended show is released (deletion is never blocked forever)", (r.get('ok'), r.get('released')), (True, 1))
    check("D17 bid history kept and the release audited with the unsettled snapshot", (q("SELECT count(*) FROM public.live_bids WHERE stream_id=%s AND bidder_id=%s", (A, DEL))[0][0],
          q("SELECT meta->'streams'->0->>'winner_id' IS NULL, meta->'streams'->0->>'current_bid' FROM public.audit_logs WHERE action='account_deletion_bidder_released' AND target_id=%s ORDER BY created_at DESC LIMIT 1", (DEL,))[0]), (1, (True, '20')))

    # Concurrency: a bid still in flight (not committed) while the account is being deleted.
    clean_del(); reset()
    c1 = psycopg.connect(DSN, autocommit=False); cur1 = c1.cursor()
    cur1.execute("SET LOCAL ROLE authenticated"); cur1.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps({'role': 'authenticated', 'sub': DEL}),))
    cur1.execute("SELECT public.place_live_bid(%s, 20)", (A,))        # bid made, transaction still open
    out = {}
    def delete_flow():
        c2 = psycopg.connect(DSN, autocommit=True); k = c2.cursor()
        k.execute("BEGIN"); k.execute("SET LOCAL ROLE service_role"); k.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps({'role': 'service_role'}),))
        k.execute("SELECT public.account_deletion_release_bidder(%s)", (DEL,)); out['release'] = k.fetchone()[0]; k.execute("COMMIT")
        try:
            k.execute("DELETE FROM public.profiles WHERE id=%s", (DEL,)); out['delete'] = 'deleted'
        except Exception as e:
            out['delete'] = str(e).splitlines()[0]
        c2.close()
    t = threading.Thread(target=delete_flow); t.start(); time.sleep(1.0)
    check("D18 concurrent: the release cannot see an uncommitted bid (reports ok) ...", out.get('release', {}).get('ok'), True)
    check("D18 ... but the profile deletion WAITS for the in-flight bid", (t.is_alive(), 'delete' in out), (True, False))
    c1.commit(); c1.close(); t.join(10)
    check("D18 ... and is refused by the database once the bid commits", 'violates foreign key constraint' in out.get('delete', ''), True)
    check("D18 bidder intact, account not deleted", (show(), q("SELECT count(*) FROM public.profiles WHERE id=%s", (DEL,))[0][0]), (('live', DEL, None, True), 1))
    clean_del()

    print("\n== FIX 3: one order per show round ==")
    reset(); r1 = win(BUYER, 20); pay_all(); new_round(); r2 = win(BUYER, 20); pay_all(); new_round(); r3 = win(BUYER, 20)
    check("O1 three same-price wins by one buyer: three separate orders", orders(), [(BUYER, '25', 1, 1), (BUYER, '25', 2, 2), (BUYER, '25', 3, 3)])
    check("O1 three distinct order ids", len({r1['order_id'], r2['order_id'], r3['order_id']}), 3)
    check("O1 one receipt and one payment record per item", (q("SELECT count(*) FROM public.receipts WHERE stream_id=%s", (A,))[0][0],
          q("SELECT count(DISTINCT order_id) FROM public.stream_payment_events WHERE stream_id=%s", (A,))[0][0]), (3, 3))
    check("O2 retry of the last settlement returns the THIRD order, creates nothing", (finalize(SELLER).get('order_id'), finalize(BUYER).get('already_finalized'), len(orders())), (r3['order_id'], True, 3))
    check("O2 no duplicate receipt on retry", q("SELECT count(*) FROM public.receipts WHERE stream_id=%s", (A,))[0][0], 3)

    reset(); age_bids(); bid(BUYER, 20); expire()
    res = []
    def fin(uid):
        c = psycopg.connect(DSN, autocommit=False); k = c.cursor()
        k.execute("SET LOCAL ROLE authenticated"); k.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps({'role': 'authenticated', 'sub': uid}),))
        k.execute("SELECT public.finalize_auction_round(%s)", (A,)); res.append(k.fetchone()[0]); c.commit(); c.close()
    ts = [threading.Thread(target=fin, args=(u,)) for u in (SELLER, BUYER, SELLER, BUYER)]
    [t.start() for t in ts]; [t.join(15) for t in ts]
    check("O3 four simultaneous settle calls: exactly one order", len(orders()), 1)
    check("O3 one call settled, three report already-settled, all name the same order",
          (sum(1 for r in res if not r.get('already_finalized')), sum(1 for r in res if r.get('already_finalized')), len({r.get('order_id') for r in res})), (1, 3, 1))

    reset(snipe_price=50); age_bids()
    b1 = user(BUYER, "SELECT public.buy_live_auction_now(%s)", (A,))[0][0]; pay_all(); new_round(); age_bids()
    b2 = user(BUYER, "SELECT public.buy_live_auction_now(%s)", (A,))[0][0]
    check("O4 two instant wins at the same price: two orders", orders(), [(BUYER, '55', 1, 1), (BUYER, '55', 2, 2)])
    check("O4 instant-win retry returns the second order", user(BUYER, "SELECT public.buy_live_auction_now(%s)", (A,))[0][0].get('order_id'), b2['order_id'])

    reset()
    setup("INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,payment_status) VALUES (%s,%s,%s,25,'paid')", (A, BUYER, SELLER))
    r = win(BUYER, 20)
    check("O5 an older same-price order from before the fix does not suppress a new win", [(o[1], o[2]) for o in orders()], [('25', None), ('25', 1)])
    setup("UPDATE public.live_streams SET round_number=7, winner_id=%s, winning_bid=20, current_bidder_id=%s, current_bid=20 WHERE id=%s", (BUYER, BUYER, A))
    setup("DELETE FROM public.orders WHERE stream_id=%s AND auction_round IS NOT NULL", (A,))
    legacy = q("SELECT id::text FROM public.orders WHERE stream_id=%s", (A,))[0][0]
    check("O6 a round settled before the fix still resolves to its original order", finalize(SELLER).get('order_id'), legacy)

    reset()
    ok("O7 non-auction show order (no round) by the server", lambda: service("INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,payment_status) VALUES (%s,%s,%s,5,'awaiting_payment')", (A, BUYER, SELLER)))
    deny("O7 the existing same-buyer/same-amount rule for non-auction show orders is unchanged", r'uq_orders_stream_winner_bid',
         lambda: service("INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,payment_status) VALUES (%s,%s,%s,5,'awaiting_payment')", (A, BUYER, SELLER)))

    reset(); age_bids(); bid(BUYER, 20); expire()
    setup("INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,auction_round,payment_status) VALUES (%s,%s,%s,99,1,'paid')", (A, BUYER2, SELLER))
    deny("O8 a round that already has another buyer's order stops loudly", r'different buyer; settlement stopped', lambda: finalize(SELLER))
    check("O8 nothing half-done: round still unsettled, no receipt, no extra order", (show(), q("SELECT count(*) FROM public.receipts WHERE stream_id=%s", (A,))[0][0], len(orders())), (('live', BUYER, None, True), 0, 1))
    setup("UPDATE public.orders SET buyer_id=%s, amount=25 WHERE stream_id=%s", (BUYER, A))
    r = ok("O9 a round whose order already exists for the SAME buyer is completed without a duplicate", lambda: finalize(SELLER))
    check("O9 one order, winner recorded", (len(orders()), show()), (1, ('live', BUYER, BUYER, False)))

    reset(); age_bids(); bid(BUYER, 20); expire()
    setup("INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,order_number) VALUES (NULL,%s,%s,1,'DUP')", (OUTSIDER, SELLER))
    setup("CREATE FUNCTION public.t_dup_no() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.order_number := 'DUP'; RETURN NEW; END $$")
    setup("CREATE TRIGGER t_dup_no BEFORE INSERT ON public.orders FOR EACH ROW EXECUTE FUNCTION public.t_dup_no()")
    deny("O10 an unrelated uniqueness failure is NOT swallowed (old code would have reported success)", r'orders_order_number_key', lambda: finalize(SELLER))
    setup("DROP TRIGGER t_dup_no ON public.orders"); setup("DROP FUNCTION public.t_dup_no()"); setup("DELETE FROM public.orders WHERE order_number='DUP'")
    check("O10 round still unsettled and retryable", show(), ('live', BUYER, None, True))
    r = ok("O10 retry settles", lambda: finalize(SELLER)); check("O10 one order", len(orders()), 1)
    oid = r['order_id']

    deny("O11 buyer cannot create an order carrying a show round", r'Only auction settlement can assign',
         lambda: user(BUYER2, "INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,auction_round,payment_status) VALUES (%s,%s,%s,1,2,'awaiting_payment')", (A, BUYER2, SELLER)))
    deny("O12 seller cannot either", r'Only auction settlement can assign',
         lambda: user(SELLER, "INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,auction_round,payment_status) VALUES (%s,%s,%s,1,2,'awaiting_payment')", (A, BUYER2, SELLER)))
    deny("O13 server code cannot either", r'Only auction settlement can assign',
         lambda: service("INSERT INTO public.orders(stream_id,buyer_id,seller_id,amount,auction_round,payment_status) VALUES (%s,%s,%s,1,2,'awaiting_payment')", (A, BUYER2, SELLER)))
    setup("CREATE FUNCTION public.finalize_auction_round_x(uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN INSERT INTO public.orders(stream_id,buyer_id,amount,auction_round) VALUES ($1,'33333333-3333-4333-8333-333333333333',1,2); END $$")
    deny("O14 a look-alike routine cannot stamp a round", r'Only auction settlement can assign', lambda: user(BUYER2, "SELECT public.finalize_auction_round_x(%s)", (A,)))
    setup("DROP FUNCTION public.finalize_auction_round_x(uuid)")
    for who, fn_ in (('buyer', lambda s, p: user(BUYER, s, p)), ('seller', lambda s, p: user(SELLER, s, p)), ('server code', service)):
        deny(f"O15 {who} cannot change an order's show round", r'show round of an order cannot be changed', lambda: fn_("UPDATE public.orders SET auction_round=9 WHERE id=%s", (oid,)))
        deny(f"O16 {who} cannot blank an order's show round", r'show round of an order cannot be changed', lambda: fn_("UPDATE public.orders SET auction_round=NULL WHERE id=%s", (oid,)))
    deny("O17 an order cannot be moved to another show", r'show round of an order cannot be changed', lambda: service("UPDATE public.orders SET stream_id=%s WHERE id=%s", (D, oid)))
    ok("O18 normal order updates still work", lambda: service("UPDATE public.orders SET payment_status='paid' WHERE id=%s", (oid,)))
    ok("O19 ordinary client order without a round still works", lambda: user(BUYER2, "INSERT INTO public.orders(buyer_id,seller_id,amount,payment_status) VALUES (%s,%s,3,'awaiting_payment')", (BUYER2, SELLER)))
    setup("DELETE FROM public.orders WHERE stream_id IS NULL")

def after_rollback():
    print("-- behaviour after the fixes rollback equals Guard V2 alone --")
    reset(); bid(BUYER, 20)
    ok("RB1 seller can again end a show over an unsettled bidder (V2 behaviour)", lambda: seller("status='ended', is_active=false, ended_at=now()"))
    reset(); r1 = win(BUYER, 20); pay_all(); new_round(); r2 = win(BUYER, 20)
    check("RB2 second same-price order is again suppressed (V2 behaviour)", (len(orders()), r2.get('order_id') == r1.get('order_id')), (1, True))
    reset()

def make_same_price_orders():
    reset(); win(BUYER, 20); pay_all(); new_round(); win(BUYER, 20)
    check("two same-price orders exist before the rollback", len(orders()), 2)

{'reproduce': reproduce, 'fixes': fixes, 'after_rollback': after_rollback, 'make_same_price_orders': make_same_price_orders}[MODE]()
print(f"\n{MODE}: {len(passed)} passed, {len(failed)} failed")
if failed:
    print("FAILED:"); [print("  -", f) for f in failed]
    sys.exit(1)
