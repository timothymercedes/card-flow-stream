"""Chooses and neutralises the Team Testing files that may travel toward production."""
import sys, re, os, glob
src, dst = sys.argv[1], sys.argv[2]; os.makedirs(dst, exist_ok=True)
SKIP = {16: 'opens permanent audit protection for named test rows', 17: 'restores what 0016 opened (nothing to restore here)',
        18: 'deletes one test account staff history', 20: 'test payout identity exception',
        34: 'single test order shipping table', 35: 'single test order shipping', 37: 'single test order shipping',
        38: 'single test order shipping', 39: 'single test order shipping'}
NAMED = re.compile(r" AND NOT \(_actor='[0-9a-f-]{36}' AND _order_id='[0-9a-f-]{36}'\)")
for f in sorted(glob.glob(src + '/*.sql')):
    n = int(os.path.basename(f)[:4])
    if n < 12: continue
    if n in SKIP: print(f"skip   {os.path.basename(f)}: {SKIP[n]}"); continue
    t = open(f).read(); note = []
    if NAMED.search(t): t = NAMED.sub('', t); note.append('named test account exception removed')
    if n == 40:
        a = t.index('UPDATE public.team_live_shipments'); b = t.index(';', t.index("transaction_id='2e0f7b595ace41adb0943b0cdcccb92f'")) + 1
        t = t[:a] + t[b:]; note.append('test order correction removed')
    if n == 62:
        t, k = re.subn(r"INSERT INTO public\.payment_environment_config[^;]*;", '', t); assert k == 1; note.append("no 'test' payment mode row (absent row means live)")
        for trg in ['listings_require_verified_seller_to_publish']:
            t, k = re.subn(r"CREATE TRIGGER " + trg + r"[^;]*;", '', t); assert k == 1; note.append('publish gate trigger held for Owner approval')
    if n == 63:
        t, k = re.subn(r"CREATE TRIGGER [^;]*;", '', t); assert k >= 1; note.append('sale show gate trigger held for Owner approval')
    if n == 67:
        assert 'enabled boolean NOT NULL DEFAULT true' in t and 'VALUES(true,true)' in t
        t = t.replace('enabled boolean NOT NULL DEFAULT true', 'enabled boolean NOT NULL DEFAULT false').replace('VALUES(true,true)', 'VALUES(true,false)'); note.append('private beta gate installed switched OFF')
    if re.search(r"'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'|acct_1|team_live", t): print(f"!! still names test material: {os.path.basename(f)}"); sys.exit(1)
    open(os.path.join(dst, os.path.basename(f)), 'w').write(t)
    print(f"take   {os.path.basename(f)}" + (': ' + '; '.join(note) if note else ''))
# Four staff/owner rules had no role list, so they also "applied" to signed-out visitors, who cannot run the staff checks.
# They never granted a visitor anything; naming signed-in members keeps the same access and avoids a visitor-side error.
open(os.path.join(dst, '9999_signed_in_only_staff_rules.sql'), 'w').write('''
ALTER POLICY "Admins manage evidence" ON public.moderation_evidence TO authenticated;
ALTER POLICY "Admins manage reports" ON public.moderation_reports TO authenticated;
ALTER POLICY "Admins view all orders" ON public.orders TO authenticated;
ALTER POLICY "User views own suspension" ON public.user_suspensions TO authenticated;
''')
print("add    9999_signed_in_only_staff_rules.sql: four staff rules named for signed-in members only")
