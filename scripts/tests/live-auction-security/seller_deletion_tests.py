#!/usr/bin/env python3
"""Isolated checks for settlement_fixes_v1_1_seller_deletion (seller-side account deletion).
Connects ONLY to the disposable database in GUARD_DSN. Helpers are reused from guard_tests.py.
Modes: reproduce (addendum NOT applied: shows the defect) / fixes (addendum applied)."""
import os, sys, threading, time
import psycopg

HERE = os.path.dirname(os.path.abspath(__file__))
MODE = sys.argv[1]
sys.argv = [sys.argv[0], 'candidate']
exec(open(os.path.join(HERE, 'guard_tests.py')).read().rsplit('\nmain()', 1)[0], globals())

S3 = 'cccccccc-1111-4111-8111-cccccccccccc'   # seller who asks to be deleted
X = 'cccccccc-2222-4222-8222-cccccccccccc'    # that seller's show
MSG = 'unsettled winning bidder'

def mk(status='live', bidder=True):
    """Fresh seller + show; optionally an unsettled high bid from BUYER."""
    for sql in ("DELETE FROM public.live_bids WHERE stream_id=%s", "DELETE FROM public.orders WHERE stream_id=%s",
                "DELETE FROM public.receipts WHERE stream_id=%s", "DELETE FROM public.stream_payment_events WHERE stream_id=%s",
                "DELETE FROM public.live_streams WHERE id=%s"):
        setup(sql, (X,))
    setup("DELETE FROM public.profiles WHERE id=%s", (S3,)); setup("DELETE FROM auth.users WHERE id=%s", (S3,))
    setup("UPDATE public.orders SET payment_status='paid' WHERE payment_status='awaiting_payment'")
    setup("INSERT INTO auth.users(id) VALUES (%s)", (S3,))
    setup("INSERT INTO public.profiles(id,username,full_name,address_country) VALUES (%s,'seller3','Seller Three','US')", (S3,))
    setup("""INSERT INTO public.live_streams(id,seller_id,status,mode,stream_type,title,current_item,current_bid,starting_bid,
             min_bid_increment,round_number,shipping_price,is_active,ends_at)
             VALUES (%s,%s,'live','auction','auction','Seller Three show','Card',10,10,1,0,5,true,now()+interval '60 seconds')""", (X, S3))
    if bidder:
        bid(BUYER, 20, X)
    if status != 'live':
        setup("UPDATE public.live_streams SET status=%s WHERE id=%s", (status, X))

def left():
    return (q("SELECT count(*) FROM public.live_streams WHERE id=%s", (X,))[0][0],
            q("SELECT count(*) FROM public.live_bids WHERE stream_id=%s", (X,))[0][0],
            q("SELECT count(*) FROM public.profiles WHERE id=%s", (S3,))[0][0])

def del_profile():
    return system("DELETE FROM public.profiles WHERE id=%s", (S3,))

def reproduce():
    mk()
    ok("R1 today: a seller's profile can be deleted while a buyer holds an unsettled winning bid", del_profile)
    check("R1 ... and the show and its whole bid history are gone, nothing settled (show, bids, profile)", left(), (0, 0, 0))
    check("R1 ... no order was created for the winning buyer", q("SELECT count(*) FROM public.orders WHERE stream_id=%s", (X,))[0][0], 0)
    mk()
    ok("R2 today: the show row itself can be deleted by server code over an unsettled bidder",
       lambda: system("DELETE FROM public.live_streams WHERE id=%s", (X,)))
    check("R2 ... bid history destroyed with it", left()[:2], (0, 0))

def fixes():
    mk()
    deny("X1 seller profile cannot be deleted while a live round has an unsettled winning bidder", MSG, del_profile)
    check("X1 show, bid history and profile all intact", left(), (1, 1, 1))
    deny("X1 repeat attempt gives the same refusal (retry-safe)", MSG, del_profile)
    deny("X2 account removal at the sign-in layer (auth.users cascade) is refused too", MSG,
         lambda: system("DELETE FROM auth.users WHERE id=%s", (S3,)))
    check("X2 nothing removed", (left(), q("SELECT count(*) FROM auth.users WHERE id=%s", (S3,))[0][0]), ((1, 1, 1), 1))
    deny("X3 server code cannot delete the show row directly", MSG, lambda: system("DELETE FROM public.live_streams WHERE id=%s", (X,)))
    deny("X3 service credential cannot delete it either", MSG + '|permission denied',
         lambda: run('service_role', None, "DELETE FROM public.live_streams WHERE id=%s", (X,), claims_role='service_role'))
    try: user(S3, "DELETE FROM public.live_streams WHERE id=%s", (X,))
    except Exception: pass
    check("X4 the seller's own signed-in session cannot delete the show", left(), (1, 1, 1))
    mk(status='paused')
    deny("X5 same refusal on a paused show", MSG, del_profile)
    check("X5 intact", left(), (1, 1, 1))
    # legitimate paths
    mk()
    setup("UPDATE public.live_streams SET ends_at = now() - interval '1 second' WHERE id=%s", (X,))
    ok("X6 the round settles normally", lambda: finalize(S3, X))
    ok("X6 after settlement the seller's account deletion goes through", del_profile)
    check("X6 the buyer's order survives the seller's deletion", q("SELECT buyer_id::text, amount::text FROM public.orders WHERE stream_id=%s", (X,)), [(BUYER, '25')])
    mk(bidder=False)
    ok("X7 a show with no bidder deletes as before", del_profile)
    check("X7 gone", left(), (0, 0, 0))
    mk(status='ended')
    ok("X8 an ended show with a dead bidder reference never blocks deletion forever", del_profile)
    # concurrency: bid in flight while the seller's deletion starts
    mk(bidder=False)
    c1 = psycopg.connect(DSN, autocommit=False); cur1 = c1.cursor()
    cur1.execute("SET LOCAL ROLE authenticated"); cur1.execute("SELECT set_config('request.jwt.claims', %s, true)", (json.dumps({'role': 'authenticated', 'sub': BUYER}),))
    cur1.execute("SELECT public.place_live_bid(%s, 20)", (X,))        # bid made, transaction still open
    out = {}
    def delete_flow():
        c2 = psycopg.connect(DSN, autocommit=True); k = c2.cursor()
        try:
            k.execute("DELETE FROM public.profiles WHERE id=%s", (S3,)); out['delete'] = 'deleted'
        except Exception as e:
            out['delete'] = str(e).splitlines()[0]
        c2.close()
    t = threading.Thread(target=delete_flow); t.start(); time.sleep(1.0)
    check("X9 concurrent: the seller deletion WAITS for the in-flight bid", (t.is_alive(), 'delete' in out), (True, False))
    c1.commit(); c1.close(); t.join(10)
    check("X9 ... and is refused once the bid commits", MSG in out.get('delete', ''), True)
    check("X9 show, bid and profile intact", left(), (1, 1, 1))
    check("X10 guard function is not callable by browsers", q("SELECT has_function_privilege('authenticated','public.live_streams_block_unsettled_delete()','execute') OR has_function_privilege('anon','public.live_streams_block_unsettled_delete()','execute')")[0][0], False)
    mk(bidder=False); del_profile()

{'reproduce': reproduce, 'fixes': fixes}[MODE]()
print(f"\nseller-deletion {MODE}: {len(passed)} passed, {len(failed)} failed")
if failed:
    print("FAILED:"); [print("  -", f) for f in failed]
    sys.exit(1)
