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
# --- Counteroffers and Vault holds under simultaneous requests ---
VE=00000000-0000-0000-0000-00000000000e
J() { echo "BEGIN; SELECT set_config('request.jwt.claims', '{\"role\":\"$1\",\"sub\":\"$2\"}', true); SET LOCAL ROLE $1;"; }
# Buy Now by one buyer and acceptance of a counteroffer by another, on a one-unit listing.
RUN "race setup: the seller counters at 80" authenticated $S5 "SELECT public.seller_counter_listing_offer('00000000-0000-0000-0000-000000003242', 80)->>'status'" countered
$P -v ON_ERROR_STOP=1 -c "TRUNCATE public.race_out"
L=00000000-0000-0000-0000-000000000241
( $M -c "$(J service_role '') INSERT INTO public.orders(listing_id, buyer_id, seller_id, title, amount, ship_name, ship_address, ship_city, ship_zip, status, payment_status, quantity) VALUES ('$L', '$B8', '$S5', 'buy now', 100, 'n', 'a', 'c', 'z', 'pending', 'awaiting_payment', 1); SELECT pg_sleep(1.2); INSERT INTO public.race_out VALUES ('order'); COMMIT;" >/dev/null 2>&1 ) &
sleep 0.4
( $M -c "$(J authenticated $B6) INSERT INTO public.race_out SELECT 'counter:' || coalesce(r->>'status', r->>'reason') FROM (SELECT public.buyer_answer_listing_counter('00000000-0000-0000-0000-000000003242', true, 80) r) x; COMMIT;" >/dev/null 2>&1 ) &
wait
RUN "race: Buy Now and a counteroffer acceptance at once, the buyer who was first holds it and the other is told" service_role "" "SELECT string_agg(v, ',' ORDER BY v) || '|' || (SELECT status FROM public.offers WHERE id = '00000000-0000-0000-0000-000000003242') || '|' || (SELECT (closed_at IS NULL)::text FROM public.listings WHERE id = '$L') FROM public.race_out" "counter:being_purchased,order|countered|true"
# Two buyers accept two counteroffers on the same one-unit listing at the same moment.
RUN "race setup: the seller counters two buyers on one item" authenticated $S5 "SELECT (public.seller_counter_listing_offer('00000000-0000-0000-0000-000000003244', 80)->>'status') || (public.seller_counter_listing_offer('00000000-0000-0000-0000-000000003245', 75)->>'status')" counteredcountered
$P -v ON_ERROR_STOP=1 -c "TRUNCATE public.race_out"
( $M -c "$(J authenticated $B6) INSERT INTO public.race_out SELECT coalesce(r->>'status', r->>'reason') FROM (SELECT public.buyer_answer_listing_counter('00000000-0000-0000-0000-000000003244', true, 80) r) x; COMMIT;" >/dev/null 2>&1 ) &
( $M -c "$(J authenticated $B8) INSERT INTO public.race_out SELECT coalesce(r->>'status', r->>'reason') FROM (SELECT public.buyer_answer_listing_counter('00000000-0000-0000-0000-000000003245', true, 75) r) x; COMMIT;" >/dev/null 2>&1 ) &
wait
RUN "race: two counteroffers accepted at once on one item, exactly one is held and the other buyer is told it is gone" service_role "" "SELECT string_agg(v, ',' ORDER BY v) || '|' || (SELECT count(*) FROM public.offers WHERE listing_id = '00000000-0000-0000-0000-000000000243' AND status = 'accepted') FROM public.race_out" "accepted,listing_closed|1"
# The owner accepts a Vault offer while the same item is being listed on the Marketplace.
RUN "race setup: a buyer offers on a Vault item" authenticated $B6 "SELECT public.create_vault_offer('$VE','00000000-0000-0000-0000-000000000306', 2500, 2)->>'ok'" true
$P -v ON_ERROR_STOP=1 -c "TRUNCATE public.race_out"
( $M -c "$(J authenticated $VE) INSERT INTO public.race_out SELECT 'offer:' || coalesce(r->>'status', r->>'reason') FROM (SELECT public.respond_vault_offer((SELECT o.id FROM public.vault_offers o JOIN public.vault_offer_items i ON i.offer_id = o.id WHERE i.card_id = '00000000-0000-0000-0000-000000000306' AND o.status = 'pending'), 'accept') r) x; SELECT pg_sleep(1.2); COMMIT;" >/dev/null 2>&1 ) &
sleep 0.4
( $M -c "$(J service_role '') INSERT INTO public.listings(seller_id, title, channel, visibility, price, vault_card_id) VALUES ('$VE', 'same item', 'marketplace', 'public', 10, '00000000-0000-0000-0000-000000000306'); INSERT INTO public.race_out VALUES ('listed'); COMMIT;" >/dev/null 2>&1 ) &
wait
RUN "race: a Vault offer is accepted while the same item is being listed, the item is sold one way only" service_role "" "SELECT string_agg(v, ',' ORDER BY v) || '|' || (SELECT count(*) FROM public.listings WHERE vault_card_id = '00000000-0000-0000-0000-000000000306') FROM public.race_out" "offer:accepted|0"
# Auction protection: an offer being accepted at the same moment as the first bid. Exactly one may win.
J5="set request.jwt.claims = '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-000000000005\"}'; set role authenticated;"
JF="set request.jwt.claims = '{\"role\":\"authenticated\",\"sub\":\"00000000-0000-0000-0000-00000000000f\"}'; set role authenticated;"
( $M -c "$J5 select public.accept_listing_offer('00000000-0000-0000-0000-000000003256');" >/dev/null 2>&1 ) &
( $M -c "$JF select public.place_listing_bid('00000000-0000-0000-0000-000000000255', 12);" >/dev/null 2>&1 ) &
wait
$M -c "SELECT public.t('R.10 an offer accepted at the same moment as the first bid: the item goes one way only, never both', 'service_role', NULL, \$q\$SELECT ((closed_by IS NOT DISTINCT FROM 'offer')::int + (EXISTS (SELECT 1 FROM public.listing_bids b WHERE b.listing_id = l.id))::int)::text FROM public.listings l WHERE l.id = '00000000-0000-0000-0000-000000000255'\$q\$, '1');" >/dev/null
