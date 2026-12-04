#!/usr/bin/env python3
"""Isolated checks for settlement_fixes_v1_2_close_guard (no caller may pause/end/strand a show
with an unsettled winning bidder). Connects ONLY to the disposable database in GUARD_DSN.
Modes: reproduce (v1.2 NOT applied: shows the defect) / fixes (v1.2 applied)."""
import os, sys, threading, time
import psycopg

HERE = os.path.dirname(os.path.abspath(__file__))
MODE = sys.argv[1]
sys.argv = [sys.argv[0], 'candidate']
exec(open(os.path.join(HERE, 'guard_tests.py')).read().rsplit('\nmain()', 1)[0], globals())

MSG = 'not settled yet'
def service(sql, params=None):
    return run('service_role', None, sql, params, claims_role='service_role')
def held(ends='60 seconds'):
    """Show A live, BUYER holding an unsettled high bid of 20."""
    fresh(); bid(BUYER, 20, A)
    if ends != '60 seconds':
        setup(f"UPDATE public.live_streams SET ends_at = now() + interval '{ends}' WHERE id=%s", (A,))
def fresh():
    """Show A back to a clean live state; no stray bidder references left by other suites."""
    setup("UPDATE public.live_streams SET current_bidder_id=NULL WHERE id<>%s AND current_bidder_id IS NOT NULL", (A,))
    setup("UPDATE public.live_streams SET is_active=true, ended_at=NULL, pause_until=NULL WHERE id=%s", (A,))
    reset(A)
def snap():
    return q("SELECT status, is_active, ended_at IS NULL, ends_at IS NOT NULL, current_bidder_id::text, current_bid::text, shipping_price::text FROM public.live_streams WHERE id=%s", (A,))[0]
def orders():
    return q("SELECT buyer_id::text, amount::text FROM public.orders WHERE stream_id=%s ORDER BY created_at", (A,))
LIVE = ('live', True, True, True, BUYER, '20', '5')
END_SQL = "UPDATE public.live_streams SET status='ended', is_active=false, ended_at=now(), pause_until=NULL WHERE id=%s AND status<>'ended'"

def reproduce():
    held()
    ok("R1 before v1.2: server code with the service credential can END a show over an unsettled winning bidder (the staff end-show path)", lambda: service(END_SQL, (A,)))
    check("R1 ... show ended, bidder still unsettled, no order for the buyer", (snap()[0], snap()[4], orders()), ('ended', BUYER, []))
    deny("R2 ... and the round can no longer be settled at all", r'Only a live auction|not live', lambda: finalize(ADMIN, A))
    check("R3 ... the buyer's account deletion then silently drops the stranded bid", service("SELECT public.account_deletion_release_bidder(%s)", (BUYER,))[0][0].get('ok'), True)
    check("R3 ... bidder reference gone, still no order", (snap()[4], orders()), (None, []))
    held()
    ok("R4 before v1.2: the service credential can PAUSE the show over an unsettled bidder", lambda: service("UPDATE public.live_streams SET status='paused' WHERE id=%s", (A,)))
    held()
    ok("R5 before v1.2: the service credential can remove the timer, so the sweep never settles the round", lambda: service("UPDATE public.live_streams SET ends_at=NULL WHERE id=%s", (A,)))
    system("SELECT public.sweep_stuck_auctions()")
    check("R5 ... scheduled sweep leaves it unsettled, no order", (snap()[4], orders()), (BUYER, []))
    held()
    ok("R6 before v1.2: the service credential can change shipping for the round a bidder already holds", lambda: service("UPDATE public.live_streams SET shipping_price=99 WHERE id=%s", (A,)))

def fixes():
    held()
    for name, sql in (("C1 END the show", END_SQL),
                      ("C2 PAUSE the show", "UPDATE public.live_streams SET status='paused' WHERE id=%s"),
                      ("C3 switch the show inactive", "UPDATE public.live_streams SET is_active=false WHERE id=%s"),
                      ("C4 stamp the show ended", "UPDATE public.live_streams SET ended_at=now() WHERE id=%s"),
                      ("C5 remove the timer", "UPDATE public.live_streams SET ends_at=NULL WHERE id=%s"),
                      ("C6 move it to any other state", "UPDATE public.live_streams SET status='scheduled' WHERE id=%s")):
        deny(f"{name}: refused for the service credential while a bidder holds an unsettled round", MSG, lambda: service(sql, (A,)))
    deny("C7 shipping of the held round cannot be changed by the service credential", 'Shipping for this round is locked', lambda: service("UPDATE public.live_streams SET shipping_price=99 WHERE id=%s", (A,)))
    check("C1-C7 show, timer, bidder, bid and shipping all unchanged", snap(), LIVE)
    deny("C8 a scheduled job issuing raw SQL (no signed-in user) cannot end it", MSG + '|Not authorized', lambda: system(END_SQL, (A,)))
    try: n9 = user(ADMIN, END_SQL, (A,))
    except Exception as e: n9 = 'denied'
    check("C9 staff signed in from a browser cannot end another seller's show directly (0 rows or refused)", n9 in (0, 'denied'), True)
    deny("C10 the seller cannot end it", MSG + '|Wait for the timer', lambda: user(SELLER, END_SQL, (A,)))
    deny("C11 retry gives the same refusal", MSG, lambda: service(END_SQL, (A,)))
    check("C8-C11 unchanged, no order yet", (snap(), orders()), (LIVE, []))
    ok("C12 unrelated server maintenance still works on that show", lambda: service("UPDATE public.live_streams SET title='Auction show' WHERE id=%s", (A,)))
    # Emergency staff end: settle first (early close to the current high bidder), then end.
    r = user(ADMIN, "SELECT public.admin_replay_finalize(%s)", (A,))[0][0]
    check("C13 emergency: staff early-close settles the running round to the high bidder", r.get('ok'), True)
    check("C13 ... exactly one order, for the high bidder", [o[0] for o in orders()], [BUYER])
    ok("C14 ... after settlement the service credential ends the show", lambda: service(END_SQL, (A,)))
    check("C14 show ended; winner kept", q("SELECT status, winner_id::text FROM public.live_streams WHERE id=%s", (A,))[0], ('ended', BUYER))
    ok("C15 retry of the end is a harmless no-op", lambda: service(END_SQL, (A,)))
    check("C15 still exactly one order (no duplicate)", len(orders()), 1)
    # seller path: expired timer
    held(ends='-1 second')
    deny("C16 expired but unsettled: the service credential still cannot end", MSG, lambda: service(END_SQL, (A,)))
    ok("C16 seller settles the expired round", lambda: finalize(SELLER, A))
    r2 = finalize(SELLER, A)
    check("C17 second settlement is recognised as already done", r2.get('already_finalized'), True)
    ok("C17 then the show ends", lambda: service(END_SQL, (A,)))
    check("C17 one order", len(orders()), 1)
    # legitimate closes
    fresh()
    ok("C18 a show with no bidder can be paused by server code", lambda: service("UPDATE public.live_streams SET status='paused' WHERE id=%s", (A,)))
    ok("C18 ... and ended", lambda: service(END_SQL, (A,)))
    fresh()
    ok("C19 shipping of a show with no bidder can be changed by server code", lambda: service("UPDATE public.live_streams SET shipping_price=7 WHERE id=%s", (A,)))
    # legacy state (cannot be created any more): paused + unsettled can be resumed, then settled
    held(ends='-1 second'); setup("UPDATE public.live_streams SET status='paused' WHERE id=%s", (A,))
    deny("C20 a paused show with an unsettled bidder cannot be ended", MSG, lambda: service(END_SQL, (A,)))
    ok("C20 ... but it can be resumed", lambda: service("UPDATE public.live_streams SET status='live' WHERE id=%s", (A,)))
    ok("C20 ... and then settled", lambda: finalize(SELLER, A))
    check("C20 order created", len(orders()), 1)
    # scheduled paths
    held(ends='-20 seconds')
    system("SELECT public.sweep_stuck_auctions()")
    check("C21 scheduled sweep settles an expired round (order for the high bidder)", [o[0] for o in orders()], [BUYER])
    held(ends='-20 seconds')
    setup("UPDATE public.live_streams SET last_activity_at = now() - interval '3 hours', last_host_confirmed_at = NULL WHERE id=%s", (A,))
    system("SELECT * FROM public.sweep_inactive_streams()")
    check("C22 inactivity sweep: settles the expired round first, then ends the show", (snap()[0], [o[0] for o in orders()]), ('ended', [BUYER]))
    held()
    setup("UPDATE public.live_streams SET last_activity_at = now() - interval '3 hours', last_host_confirmed_at = NULL WHERE id=%s", (A,))
    system("SELECT * FROM public.sweep_inactive_streams()")
    system("SELECT public.run_platform_reconciliation()")
    check("C23 inactivity sweep + 5-minute reconciliation leave a RUNNING held round open", snap()[:5], LIVE[:5])
    # concurrency: bid in flight while the server end is issued
    fresh()
    c1 = psycopg.connect(DSN, autocommit=False); cur1 = c1.cursor()
    cur1.execute("SET LOCAL ROLE authenticated"); cur1.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps({'role': 'authenticated', 'sub': BUYER}),))
    cur1.execute("SELECT public.place_live_bid(%s, 20)", (A,))
    out = {}
    def end_flow():
        c2 = psycopg.connect(DSN, autocommit=False); k = c2.cursor()
        try:
            k.execute("SET LOCAL ROLE service_role"); k.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps({'role': 'service_role'}),))
            k.execute(END_SQL, (A,)); c2.commit(); out['end'] = 'ended'
        except Exception as e:
            out['end'] = str(e).splitlines()[0]
        c2.close()
    t = threading.Thread(target=end_flow); t.start(); time.sleep(1.0)
    check("C24 concurrent: the end WAITS for the in-flight bid", (t.is_alive(), 'end' in out), (True, False))
    c1.commit(); c1.close(); t.join(10)
    check("C24 ... and is refused once the bid commits", MSG in out.get('end', ''), True)
    check("C24 show live, bidder kept", snap()[:5], LIVE[:5])
    # reverse order: end commits first, bid arrives after
    fresh(); service(END_SQL, (A,))
    deny("C25 a bid after the show ended is refused (nothing to strand)", r'not running|not live|Auction', lambda: bid(BUYER, 20, A))
    # TRUNCATE
    held()
    deny("C26 the shows table cannot be emptied while a bidder holds an unsettled round", 'cannot be emptied', lambda: system("TRUNCATE public.live_streams CASCADE"))
    check("C26 intact", snap(), LIVE)
    fresh()
    c3 = psycopg.connect(DSN, autocommit=False); k3 = c3.cursor()
    try:
        k3.execute("TRUNCATE public.live_streams CASCADE"); res = 'allowed'
    except Exception as e:
        res = str(e).splitlines()[0]
    c3.rollback(); c3.close()
    check("C27 with no unsettled round the guard does not interfere (transaction rolled back)", res, 'allowed')
    check("C28 guard functions are not callable by browsers", q("""SELECT bool_or(has_function_privilege(r, f, 'execute')) FROM unnest(ARRAY['anon','authenticated']) r,
        unnest(ARRAY['public.live_streams_settle_before_close()','public.live_streams_block_unsettled_truncate()']) f""")[0][0], False)
    fresh()

{'reproduce': reproduce, 'fixes': fixes}[MODE]()
fresh()
print(f"\nclose-guard {MODE}: {len(passed)} passed, {len(failed)} failed")
if failed:
    print("FAILED:"); [print("  -", f) for f in failed]
    sys.exit(1)
