# Two things at the same moment, in two separate sessions.
RUN() { $M -c "SELECT public.t(\$n\$$1\$n\$, '$2', '$3', \$q\$$4\$q\$, '$5')" >/dev/null; }
S5=00000000-0000-0000-0000-000000000005; B6=00000000-0000-0000-0000-000000000006; B8=00000000-0000-0000-0000-000000000008; C9=00000000-0000-0000-0000-000000000109
RUN "race setup: two buyers offer on the same Vault item" authenticated $B6 "SELECT public.create_vault_offer('$S5','$C9', 5000)->>'ok'" true
RUN "race setup b" authenticated $B8 "SELECT public.create_vault_offer('$S5','$C9', 5500)->>'ok'" true
$P -v ON_ERROR_STOP=1 -c "CREATE TABLE public.race_out(v text); GRANT ALL ON public.race_out TO authenticated, service_role, authenticator;"
for b in $B6 $B8; do
  ( $M -c "BEGIN; SELECT set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"$S5\"}', true); SET LOCAL ROLE authenticated; INSERT INTO public.race_out SELECT public.respond_vault_offer((SELECT o.id FROM public.vault_offers o JOIN public.vault_offer_items i ON i.offer_id = o.id WHERE i.card_id = '$C9' AND o.buyer_id = '$b'), 'accept')->>'ok'; COMMIT;" >/dev/null 2>&1 ) &
done; wait
RUN "race: two acceptances at once on the same Vault item, exactly one wins" service_role "" "SELECT (count(*) FILTER (WHERE v = 'true'))::text || ' of ' || count(*) FROM public.race_out" "1 of 2"
RUN "race: the item is held once, for the winner only" service_role "" "SELECT count(*) FROM public.vault_offers o JOIN public.vault_cards c ON c.reserved_offer_id = o.id WHERE c.id = '$C9' AND o.status = 'accepted'" 1
# Buy Now and offer acceptance at the same moment on a one-unit listing: one of them, never both.
$P -v ON_ERROR_STOP=1 -c "TRUNCATE public.race_out"
L=00000000-0000-0000-0000-000000000235
( $M -c "BEGIN; SELECT set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true); SET LOCAL ROLE service_role; SELECT 1 FROM public.listings WHERE id = '$L' FOR UPDATE; INSERT INTO public.orders(listing_id, buyer_id, seller_id, title, amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, quantity) VALUES ('$L', '$B6', '$S5', 'buy now', 50, 'n', 'a', 'c', 'z', 'pending', 'awaiting_payment', 1); SELECT pg_sleep(1.2); INSERT INTO public.race_out VALUES ('order'); COMMIT;" >/dev/null 2>"$D/race.err" ) &
sleep 0.4
( $M -c "BEGIN; SELECT set_config('request.jwt.claims', '{\"role\":\"authenticated\",\"sub\":\"$S5\"}', true); SET LOCAL ROLE authenticated; UPDATE public.offers SET status = 'accepted' WHERE id = '00000000-0000-0000-0000-000000003235'; INSERT INTO public.race_out VALUES ('offer'); COMMIT;" >/dev/null 2>&1 ) &
wait
cat "$D/race.err" | head -5 >&2 || true
RUN "race: Buy Now and offer acceptance at once on a one-unit item, only the first holds it" service_role "" "SELECT string_agg(v, ',') || '|' || (SELECT status FROM public.offers WHERE id = '00000000-0000-0000-0000-000000003235') FROM public.race_out" "order|pending"
# A failing notice service never blocks an owner's change or a settlement.
$P -v ON_ERROR_STOP=1 -c "CREATE OR REPLACE FUNCTION public.notify_user(_user_id uuid, _type text, _category text, _body text, _link text) RETURNS uuid LANGUAGE plpgsql AS \$f\$ BEGIN RAISE EXCEPTION 'notice service down'; END \$f\$;"
RUN "with the notice service down, an owner can still open offers on a hearted item" authenticated $S5 "UPDATE public.vault_cards SET accept_offers = true WHERE id = '00000000-0000-0000-0000-000000000111' RETURNING accept_offers" true
RUN "and a buyer can still make an offer" authenticated $B8 "SELECT public.create_vault_offer('$S5','00000000-0000-0000-0000-000000000111', 3100)->>'ok'" true
# A broken reserve never blocks a commission from being recorded; the Owner's reconciliation picks it up later.
$P -v ON_ERROR_STOP=1 -c "ALTER TABLE public.protection_reserve_ledger ADD CONSTRAINT rehearsal_break CHECK (accrued_cents <> 77) NOT VALID"
RUN "with the reserve failing, the commission is still recorded" service_role "" "WITH i AS (INSERT INTO public.platform_revenue(id, kind, amount_cents, order_id) VALUES ('00000000-0000-0000-0000-00000000a009', 'marketplace_commission', 513, '00000000-0000-0000-0000-000000001004') RETURNING id) SELECT count(*) FROM i" 1
RUN "the Owner sees one commission entry is missing from the reserve" authenticated 00000000-0000-0000-0000-000000000001 "SELECT public.owner_reserve_overview()->>'commission_entries_missing'" 1
$P -v ON_ERROR_STOP=1 -c "ALTER TABLE public.protection_reserve_ledger DROP CONSTRAINT rehearsal_break"
RUN "reconciliation adds it exactly once" authenticated 00000000-0000-0000-0000-000000000001 "SELECT public.owner_reserve_reconcile() || '|' || public.owner_reserve_reconcile()" "1|0"
RUN "an administrator cannot run reconciliation" authenticated 00000000-0000-0000-0000-000000000002 "SELECT public.owner_reserve_reconcile()" "ERROR: forbidden: owner role required"
