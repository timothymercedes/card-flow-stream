# Shipping Margin Revenue and Shipping Shortfalls — database change for your approval

**Status: revised Dec 1, 2026 for the Permanent Shipping Responsibility Policy. Prepared and tested on a throwaway database. NOT applied to the shared database. Nothing published. No seller deduction is switched on.**

## What it does
- Records the real cost of every shipping label PullBid Live buys for a Marketplace or Live order.
- **Surplus:** when the buyer's shipping is more than the final label cost, the difference is PullBid Live shipping revenue (buyer $8.00, label $5.00 → $3.00). It counts once the order ships and is withdrawable unless the order has a dispute, chargeback or open cancellation.
- **Shortfall caused by the seller:** when the label bought for the package costs more than the buyer paid (seller-selected, free or discounted shipping, wrong weight or size, extra items), the difference is recorded as a **seller shipping shortfall**. Your example: $0.80 charged, $2.00 label → $1.20 seller. It is not a PullBid Live expense.
- **Never assigned automatically:** carrier adjustments, cancelled orders with a paid label, and refunded or charged-back buyer shipping go to **review**. The case stores the original label quote, the final carrier charge, adjustments, package details and tracking.
- **PullBid Live pays only a verified PullBid Live error** (shipping calculation, software, carrier connection). Only that part becomes a PullBid Live shipping expense. A reviewer can split a case.
- **No forgiveness allowance.** There is no automatic monthly waiver anywhere in this change.
- **Disputes:** a seller can dispute a charge. Nothing disputed or under review can be deducted.
- **Recording only:** this change deducts nothing from any seller. Settling a seller's share stays with the separately prepared seller-adjustment process, which is not switched on.
- **Five separate figures** in Owner Finance: shipping collected, label costs, seller shipping shortfalls, PullBid Live shipping expenses, PullBid Live shipping revenue (plus under review, settled, and label money still out).
- Label money that a seller owes or that is under review is **not withdrawable** by you until it is settled or decided.
- Sellers are told the amount and reason of every charge and see their own cases. They never see PullBid Live's surplus, private review notes, or another seller's case. Review rules and thresholds are not exposed.
- PB Store and PB Bazaar are not tracked. Test-mode labels stay separate and never count as real money.

## What changes in the shared database
| Item | Change |
|---|---|
| New table `shipping_label_costs` | One private row per label (cost, carrier adjustment, carrier refund). Owner and admins read; only the server writes. |
| New table `shipping_label_cost_events` | Append-only history of label events. Owner and admins read. |
| New table `shipping_shortfall_cases` | One case per order with a shortfall: amount, cause, status, PullBid Live share, seller explanation, private review notes, supporting details. Owner and admins read; sellers read only their own cases through a limited view. |
| New table `shipping_shortfall_events` | Append-only history of every case change. Owner and admins read. |
| `orders` | One rule: the two old, unused label-cost fields must stay empty. One trigger that re-checks the order when it ships, is refunded or cancelled. No order row is changed. |
| `shipment_events` | One trigger that removes carrier price data from tracking history. |
| `platform_revenue` (earnings ledger) | No structure change. New "Shipping margin" entries for surpluses and for verified PullBid Live expenses only. No existing entry is changed. |
| `compute_platform_available` | Same as today, minus shipping revenue on hold and minus label money owed by sellers or under review. |
| New functions | Record label purchase / refund / adjustment (server only); seller dispute; reviewer decision (owner or admin); record a settlement (server only, nothing calls it); seller's own cases; owner report; owner re-check. |

Existing data today: 0 labels, 0 ledger entries. Nothing existing needs correcting.

## Rollback
`release-candidates/shipping-margin-revenue/rollback.sql` removes the triggers, the order rule and all new functions, and restores today's withdrawable-balance function exactly. Ledger entries already written are kept. The four tables are removed only if empty; otherwise kept and still private. Tested (checks R1–R4).

## Things you should know before approving
1. **Sellers see the label charge on orders where they are charged.** A $1.20 charge cannot be explained without showing $0.80 paid and $2.00 charged. On every other order the label cost and your surplus stay hidden.
2. **PullBid Live now picks the label** (your answer): the seller gets one option, the cheapest suitable label, with no price. The server refuses any dearer label.
3. **Deductions are not active.** A seller's share is recorded and shown; taking it from earnings needs the seller-adjustment process approved separately.
4. **Carrier adjustments** are entered by you in Owner Finance; the carrier does not send them automatically.
5. **Not built yet:** the staff screen to review cases and the seller screen to view and dispute them. The database rules behind both are in this change and tested.
6. **Unchanged older problem:** label re-issue fees to sellers never record (the step fails silently).

## Test results on the throwaway database
136 of 136 checks passed (`scripts/shipping-margin-isolated/run.sh`). A deliberately wrong rule (charging amounts under review to the seller) was caught by check S13.

```text
PASS: B1 today nothing records a label cost: the function the app calls does not exist
PASS: B2 today a label cost written on the order row is readable by the seller and the buyer (the leak this change closes)
PASS: B3 withdrawable balance before: 1000
PASS: 0 applying the change wrote nothing to the earnings ledger
PASS: 1 your example: label bought (buyer paid $8.00, label $5.00) is recorded
PASS: 2 nothing is earned before the package ships
PASS: 3 once shipped, $3.00 is recorded as PullBid Live shipping revenue
PASS: 4 the entry is PullBid Live revenue tied to the order, division Marketplace
PASS: 5 Live order: buyer paid $4.00, label $6.50 is recorded
PASS: 6 the $2.50 shortfall is the seller's responsibility, not a PullBid Live expense (ledger 0), division Live
PASS: 7 the same label reported again is ignored
PASS: 8 the same label reported with a different price is refused
PASS: 9 later carrier scans and repeated delivery events add nothing
PASS: 10 running the re-check again adds nothing
PASS: 11 PB Store order is not tracked
PASS: 12 PB Bazaar order is not tracked
PASS: 13 PB Store / PB Bazaar: no label cost row, no ledger entry
PASS: 14 order with no app label (own stamp): nothing recorded
PASS: 15 label refund requested: cost still counts until the carrier confirms
PASS: 16a carrier confirms the refund
PASS: 16b label cost returns to 0
PASS: 17 the confirmation delivered twice is ignored
PASS: 18 replacement label ($4.50): margin is $8.00 - $4.50 = $3.50, the voided label is not counted
PASS: 19 carrier declines a refund: the label cost stays
PASS: 20 a late confirmed refund after shipping is counted once (margin 800)
PASS: 21 shipped: +300
PASS: 22 full refund after shipping: the $3.00 margin is taken back and the $5.00 label goes to review, not to anyone automatically
PASS: 23 the refund reported again adds nothing
PASS: 24 partial refund of $10 (inside the $20 merchandise): shipping margin unchanged
PASS: 25 partial refund of $24: $4 of shipping returned -> margin removed, $1.00 difference under review
PASS: 26 cancelled before shipping while still paid: no margin taken, no loss yet (shipping still held)
PASS: 27 cancelled and refunded with a label that was paid for: $5.00 goes to review (no automatic charge, no expense yet)
PASS: 28 the unused label is refunded by the carrier: the case is cleared
PASS: 29 carrier re-weigh adds $1.20: margin $3.00 -> $1.80
PASS: 30 the same adjustment reported again is ignored
PASS: 31 a carrier credit of $0.20 raises the margin to $2.00
PASS: 32 an adjustment larger than the label cost is refused
PASS: 33 a test-mode label never enters the earnings ledger
PASS: 34 shipping margin is withdrawable; label money owed by sellers or under review is not (2950 - 850 = 2100)
PASS: 35 dispute opened on an order: its $3.00 margin is held, withdrawable drops to 1800
PASS: 36 withdrawing 1 cent more than the unheld balance is refused
PASS: 37 dispute closed: margin released; open cancellation request holds another order ($2.00) -> 1900
PASS: 38 chargeback: buyer shipping is gone, the label was used -> margin removed and $5.00 under review (2100 - 300 - 500 = 1300)
PASS: 39 a shipping expense is never treated as a hold
PASS: 40 withdrawal within the balance works and the limit follows
PASS: 41 report Marketplace: net equals the ledger for Marketplace orders (800 - 250 live excluded => 550)
PASS: 42 report Live on its own line: collected 400, label cost 650, seller shortfall 250, no PullBid Live expense
PASS: 43 report shows the test-mode label separately (collected 800, cost 500) and it is not in the ledger
PASS: 44 report total for real money equals the shipping entries in the ledger exactly
PASS: 45 report: label refunds 1500 and adjustments 100 are listed
PASS: 46 a label bought but not yet shipped shows as pending ($3.00), not as earned
PASS: 47 owner re-check finds the one missed order and corrects it by $3.00
PASS: 48 running the re-check again corrects nothing
PASS: 49 if recording fails, the order update still succeeds and the owner gets an alert
PASS: 50 the re-check then repairs it ($8 - $6 shipping refunded = $2 collected, label $5 -> margin removed, $3.00 under review)
PASS: P1 buyer sees the shipping they paid on their order ($8.00)
PASS: P2 buyer sees no label cost rows
PASS: P3 buyer sees no label cost history
PASS: P4 buyer sees no earnings ledger entries
PASS: P5 buyer cannot open the shipping revenue report
PASS: P6 buyer cannot ask for an order's shipping position
PASS: P7 buyer's own order row carries no label cost or margin
PASS: P8 seller sees shipping status, carrier and tracking on their order
PASS: P9 seller sees no label cost rows
PASS: P10 seller sees no label cost history
PASS: P11 seller sees no earnings ledger entries (no shipping margin)
PASS: P12 seller cannot open the shipping revenue report
PASS: P13 seller cannot record or change a label cost
PASS: P14 seller cannot write a label cost table row directly
PASS: P15 seller cannot trigger the margin re-check
PASS: P16 nobody can put a label cost on the order row, which the seller and buyer can read
PASS: P17 not even the server can put a label cost or margin on the order row
PASS: P18 tracking history the seller can read keeps the tracking number but has the carrier price removed
PASS: P19 another member sees no label costs, history or ledger
PASS: P20 a signed-out visitor cannot read label costs at all
PASS: P21 a signed-out visitor cannot call any shipping margin function
PASS: P22 an admin can read actual label costs per order
PASS: P23 an admin cannot change a label cost
PASS: P24 an admin cannot see platform revenue totals or the withdrawable balance (owner only, as before)
PASS: P25 the owner sees label costs, collected shipping and margin
PASS: P26 even the owner cannot edit or delete label cost history
PASS: P27 label cost history is append-only even for the server
PASS: S1 your example: single card charged $0.80, label $2.00 -> nothing assigned before the package ships
PASS: S2 once shipped the $1.20 difference is the seller's responsibility
PASS: S3 it is not a PullBid Live expense and not PullBid Live revenue (no ledger entry)
PASS: S4 the seller is told once, with the amount
PASS: S5 duplicate label events, later scans and re-checks: still one case, one record, one notice
PASS: S6 supporting details are kept: original quote, final charge, shipping charged, tracking
PASS: S7 bulk card lot charged $4.50, label $7.25 (seller packed more) -> $2.75 seller
PASS: S8 free shipping chosen by the seller, label $4.50 -> $4.50 seller
PASS: S9 discounted shipping ($2.00 charged), label $5.20 -> $3.20 seller
PASS: S10 a surplus still belongs to PullBid Live ($8.00 - $5.00 = $3.00) and opens no case
PASS: S11 label $7.50 on $8.00 shipping: $0.50 PullBid Live revenue
PASS: S12 carrier re-weigh adds $3.00 (wrong package weight): recorded
PASS: S13 the $2.50 difference waits for review: revenue removed, nothing assigned to the seller or to PullBid Live
PASS: S14 an amount under review cannot be taken from the seller
PASS: S15 the same adjustment reported again is ignored
PASS: S16 a reviewer must give the seller a written explanation
PASS: S17 reviewer assigns it to the seller (inaccurate package weight)
PASS: S18 after the decision the seller's share is $2.50 and PullBid Live records no expense
PASS: S19 the seller disputes a $1.50 charge
PASS: S20 disputing twice changes nothing
PASS: S21 a disputed amount cannot be taken from the seller
PASS: S22 PullBid Live can only pay for a verified PullBid Live error
PASS: S23 PullBid Live cannot be assigned more than the shortfall
PASS: S24 verified calculation error: PullBid Live pays the $1.50
PASS: S25 that $1.50 is a PullBid Live shipping expense and the seller owes nothing
PASS: S26 a $2.00 shortfall can be split: $0.80 PullBid Live (carrier integration), $1.20 seller
PASS: S27 split recorded: expense -80, seller share 120
PASS: S28 partial settlement of $0.70 is recorded
PASS: S29 the same settlement reported again is ignored
PASS: S30 more than the remaining $0.50 is refused
PASS: S31 the remaining $0.50 settles the case exactly
PASS: S32 a later carrier adjustment on a decided case sends it back to review; nothing new is chargeable
PASS: S33 the carrier refunds the label: the seller's $1.20 case is cleared, once
PASS: S34 a test-mode label opens a test case only: no ledger entry, no notice, not counted against the balance
PASS: S35 withdrawable balance: revenue +150, minus 1635 of label money owed by sellers or under review
PASS: S36 Owner Finance keeps five separate figures and they agree with the cases
PASS: S37 the test-mode case is reported on the test line only
PASS: SP1 a seller sees the charges against their own account with the amounts that explain them
PASS: SP2 the seller sees the written explanation of a reviewed charge
PASS: SP3 the seller never sees private review notes or another seller's case
PASS: SP4 orders where PullBid Live kept a surplus are not listed (the margin stays private)
PASS: SP5 the seller cannot read the case or history tables directly
PASS: SP6 the seller cannot decide a case, record a settlement or re-open one
PASS: SP7 a settled or decided charge cannot be disputed through this path again
PASS: SP8 another seller cannot dispute or even detect this seller's case
PASS: SP9 the buyer sees no shortfall information
PASS: SP10 a signed-out visitor cannot use any of it
PASS: SP11 an admin reviewer sees the case, the supporting details and the private notes, but cannot edit rows directly
PASS: SP12 shortfall history is append-only even for the server
PASS: SP13 every seller notice states an amount and none mentions PullBid Live's margin
PASS: R1 rollback removed the added functions and triggers
PASS: R2 rollback kept the label cost records (still private) because they are not empty
PASS: R3 rollback kept every earnings ledger entry
PASS: R4 after rollback the withdrawable balance is computed exactly as today
```

## Exact change
```sql
-- Shipping Margin Revenue (Marketplace + Live). PREPARED, NOT APPLIED: needs owner approval.
-- Shipping margin = shipping the buyer paid - the final cost of the label(s) PullBid Live bought.
-- A surplus is PullBid Live shipping revenue, never seller earnings. A shortfall is the seller's responsibility
-- unless a reviewer verifies a PullBid Live error; only that verified part is a PullBid Live shipping expense.
-- PB Store and PB Bazaar orders are not tracked here; their shipping rules are unchanged.
-- No existing row is changed. Additive only: 4 tables, 1 constraint, 3 triggers, functions.
-- Recording only: nothing here deducts money from a seller.

-- 1. Private label costs: one row per label bought. Buyers and sellers have no access.
CREATE TABLE public.shipping_label_costs (
  transaction_id   text PRIMARY KEY,
  order_id         uuid NOT NULL REFERENCES public.orders(id),
  seller_id        uuid NOT NULL,
  division         text NOT NULL CHECK (division IN ('marketplace','live')),
  environment      text NOT NULL CHECK (environment IN ('production','test')),
  carrier          text,
  service          text,
  cost_cents       bigint NOT NULL CHECK (cost_cents >= 0),
  adjustment_cents bigint NOT NULL DEFAULT 0,
  refunded_cents   bigint NOT NULL DEFAULT 0 CHECK (refunded_cents >= 0),
  refund_status    text NOT NULL DEFAULT 'none' CHECK (refund_status IN ('none','requested','confirmed','denied')),
  refund_id        text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT shipping_label_costs_net_not_negative CHECK (cost_cents + adjustment_cents - refunded_cents >= 0)
);
CREATE INDEX shipping_label_costs_order_idx ON public.shipping_label_costs(order_id);
GRANT SELECT ON public.shipping_label_costs TO authenticated;
GRANT ALL ON public.shipping_label_costs TO service_role;
ALTER TABLE public.shipping_label_costs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner and admins read label costs" ON public.shipping_label_costs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

-- 2. Append-only audit trail; the event key makes every carrier event count once.
CREATE TABLE public.shipping_label_cost_events (
  event_key      text PRIMARY KEY,
  transaction_id text NOT NULL REFERENCES public.shipping_label_costs(transaction_id),
  order_id       uuid NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('purchased','refund_requested','refund_confirmed','refund_denied','adjusted')),
  amount_cents   bigint NOT NULL,
  actor_id       uuid,
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shipping_label_cost_events_order_idx ON public.shipping_label_cost_events(order_id);
GRANT SELECT ON public.shipping_label_cost_events TO authenticated;
GRANT SELECT, INSERT ON public.shipping_label_cost_events TO service_role;
ALTER TABLE public.shipping_label_cost_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner and admins read label cost events" ON public.shipping_label_cost_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE FUNCTION public.shipping_label_cost_events_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS
$$ BEGIN RAISE EXCEPTION 'Label cost history is append-only'; END $$;
CREATE TRIGGER shipping_label_cost_events_append_only BEFORE UPDATE OR DELETE ON public.shipping_label_cost_events
  FOR EACH ROW EXECUTE FUNCTION public.shipping_label_cost_events_append_only();

-- 3. Privacy: label cost can never be stored on the order row, which buyers and sellers can read.
COMMENT ON COLUMN public.orders.label_cost_cents IS 'DEPRECATED: must stay empty. Label cost lives in shipping_label_costs (owner/admin only).';
COMMENT ON COLUMN public.orders.shipping_margin_cents IS 'DEPRECATED: must stay empty. Shipping margin lives in platform_revenue (owner only).';
ALTER TABLE public.orders ADD CONSTRAINT orders_no_label_cost_on_order
  CHECK (label_cost_cents IS NULL AND shipping_margin_cents IS NULL);

-- 4. Privacy: tracking history is readable by the buyer and seller, so carrier price data is removed from it.
CREATE FUNCTION public.shipment_events_strip_label_cost() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.raw IS NOT NULL AND jsonb_typeof(NEW.raw) = 'object' THEN
    NEW.raw := NEW.raw - ARRAY['rate','rates','amount','amount_local','currency','currency_local','label_cost_cents','cost_cents'];
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER shipment_events_strip_label_cost BEFORE INSERT OR UPDATE OF raw ON public.shipment_events
  FOR EACH ROW EXECUTE FUNCTION public.shipment_events_strip_label_cost();

-- 5. Which division an order's shipping belongs to. NULL = not tracked (PB Store, PB Bazaar).
CREATE FUNCTION public.order_shipping_division(_order_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN o.stream_id IS NOT NULL THEN 'live'
              WHEN l.channel IN ('pb_store','bazaar') THEN NULL
              ELSE 'marketplace' END
  FROM public.orders o LEFT JOIN public.listings l ON l.id = o.listing_id
  WHERE o.id = _order_id
$$;
REVOKE ALL ON FUNCTION public.order_shipping_division(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_shipping_division(uuid) TO service_role;

-- 6. Shipping shortfalls: one case per order whose label(s) cost more than the buyer's shipping.
--    Responsibility policy:
--      * the seller is responsible when the shortfall comes from the label bought for the package as the seller
--        described and packed it (seller-selected, free or discounted shipping, wrong weight/size, extra items);
--      * carrier adjustments, cancelled orders with a paid label and refunded buyer shipping are NEVER assigned
--        automatically: they wait for a human review of the quote, the final charge, the package and tracking;
--      * PullBid Live pays only the part a reviewer verifies was caused by its own calculation, software or
--        carrier integration; that part alone becomes a PullBid Live shipping expense;
--      * a seller may dispute; nothing under review or disputed can be charged.
--    Recording only: no function here deducts money from a seller.
CREATE TABLE public.shipping_shortfall_cases (
  order_id                uuid NOT NULL REFERENCES public.orders(id),
  environment             text NOT NULL CHECK (environment IN ('production','test')),
  seller_id               uuid NOT NULL,
  division                text NOT NULL CHECK (division IN ('marketplace','live')),
  shortfall_cents         bigint NOT NULL CHECK (shortfall_cents >= 0),
  origin                  text NOT NULL CHECK (origin IN ('label_purchase','carrier_adjustment','order_refund','cancelled_order')),
  state                   text NOT NULL CHECK (state IN ('seller_responsible','under_review','disputed','decided','cleared')),
  platform_share_cents    bigint NOT NULL DEFAULT 0 CHECK (platform_share_cents >= 0),
  decided_shortfall_cents bigint,
  reason_code             text,
  seller_explanation      text,
  review_notes            text,
  evidence                jsonb NOT NULL DEFAULT '{}'::jsonb,
  dispute_note            text,
  disputed_at             timestamptz,
  decided_by              uuid,
  decided_at              timestamptz,
  recovered_cents         bigint NOT NULL DEFAULT 0 CHECK (recovered_cents >= 0),
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (order_id, environment)
);
CREATE INDEX shipping_shortfall_cases_seller_idx ON public.shipping_shortfall_cases(seller_id);
GRANT SELECT ON public.shipping_shortfall_cases TO authenticated;
GRANT ALL ON public.shipping_shortfall_cases TO service_role;
ALTER TABLE public.shipping_shortfall_cases ENABLE ROW LEVEL SECURITY;
-- Sellers never read this table (it holds private review notes); they read their own cases through my_shipping_shortfalls().
CREATE POLICY "Owner and admins read shortfall cases" ON public.shipping_shortfall_cases FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE TABLE public.shipping_shortfall_events (
  event_key    text PRIMARY KEY,
  order_id     uuid NOT NULL,
  environment  text NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('opened','amount_changed','disputed','decided','recovered','cleared')),
  amount_cents bigint NOT NULL,
  actor_id     uuid,
  details      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shipping_shortfall_events_order_idx ON public.shipping_shortfall_events(order_id);
GRANT SELECT ON public.shipping_shortfall_events TO authenticated;
GRANT SELECT, INSERT ON public.shipping_shortfall_events TO service_role;
ALTER TABLE public.shipping_shortfall_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owner and admins read shortfall events" ON public.shipping_shortfall_events FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'owner'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));
CREATE TRIGGER shipping_shortfall_events_append_only BEFORE UPDATE OR DELETE ON public.shipping_shortfall_events
  FOR EACH ROW EXECUTE FUNCTION public.shipping_label_cost_events_append_only();

-- 6b. One order's shipping position. The single place the money rules are written.
--    collected  = shipping the buyer paid and still has not been refunded (refunds reduce merchandise first)
--    label_cost = purchase cost + carrier adjustments - confirmed carrier refunds
--    surplus    -> PullBid Live shipping revenue, once the package ships
--    shortfall  -> split by the case: the verified PullBid Live share is a PullBid Live shipping expense,
--                  the seller's share is a seller shipping shortfall, the rest is under review
--    target     = what the earnings ledger should hold: surplus, or minus the PullBid Live share. Never the seller's share.
CREATE FUNCTION public.order_shipping_position(_order_id uuid, _environment text DEFAULT 'production')
RETURNS TABLE(division text, labels bigint, collected_cents bigint, label_cost_cents bigint, shipped boolean, closed boolean, on_hold boolean,
              target_cents bigint, shortfall_cents bigint, purchase_shortfall_cents bigint, adjustments_cents bigint,
              platform_expense_cents bigint, seller_shortfall_cents bigint, review_cents bigint, recovered_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders%ROWTYPE; c public.shipping_shortfall_cases%ROWTYPE; _ship bigint; _merch bigint; _refunded bigint; _base bigint; _raw bigint;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RETURN; END IF;
  division := public.order_shipping_division(_order_id);
  SELECT count(*), COALESCE(sum(l.cost_cents + l.adjustment_cents - l.refunded_cents), 0),
         COALESCE(sum(GREATEST(l.cost_cents - l.refunded_cents, 0)), 0), COALESCE(sum(GREATEST(l.adjustment_cents, 0)), 0)
    INTO labels, label_cost_cents, _base, adjustments_cents
    FROM public.shipping_label_costs l WHERE l.order_id = _order_id AND l.environment = _environment;
  _ship := round(COALESCE(o.shipping_amount, 0) * 100)::bigint;
  _merch := GREATEST(round(COALESCE(o.amount, 0) * 100)::bigint - _ship, 0);
  _refunded := round(COALESCE(o.refunded_amount, 0) * 100)::bigint;
  collected_cents := CASE
    WHEN o.payment_status = 'paid' THEN GREATEST(_ship - GREATEST(_refunded - _merch, 0), 0)
    ELSE 0 END;
  shipped := o.shipped_at IS NOT NULL OR o.shipping_status::text IN ('shipped','in_transit','delivered','delivery_failed','returned','lost_package');
  closed := o.status = 'cancelled' OR o.payment_status IN ('refunded','chargeback','cancelled','failed');
  on_hold := o.payment_status IN ('chargeback','disputed')
    OR EXISTS (SELECT 1 FROM public.disputes d WHERE d.order_id = o.id AND d.closed_at IS NULL AND d.resolved_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.order_cancellations x WHERE x.order_id = o.id AND x.resolved_at IS NULL);
  _raw := collected_cents - label_cost_cents;
  shortfall_cents := CASE WHEN labels > 0 AND division IS NOT NULL AND (shipped OR closed) THEN GREATEST(-_raw, 0) ELSE 0 END;
  -- the part explained by the label as bought against the shipping the buyer was charged
  purchase_shortfall_cents := LEAST(shortfall_cents, GREATEST(_base - _ship, 0));
  SELECT * INTO c FROM public.shipping_shortfall_cases s WHERE s.order_id = _order_id AND s.environment = _environment;
  platform_expense_cents := LEAST(COALESCE(c.platform_share_cents, 0), shortfall_cents);
  seller_shortfall_cents := CASE WHEN c.state IN ('seller_responsible','decided') THEN shortfall_cents - platform_expense_cents ELSE 0 END;
  review_cents := shortfall_cents - platform_expense_cents - seller_shortfall_cents;
  recovered_cents := COALESCE(c.recovered_cents, 0);
  target_cents := CASE
    WHEN labels = 0 OR division IS NULL THEN 0
    WHEN shipped THEN CASE WHEN _raw >= 0 THEN _raw ELSE -platform_expense_cents END
    WHEN closed THEN -platform_expense_cents
    ELSE 0 END;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.order_shipping_position(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_shipping_position(uuid, text) TO service_role;

-- 6c. Tell the seller, in plain words, about a charge or a review on their account. Never blocks the accounting.
CREATE FUNCTION public.shipping_shortfall_notify(_seller uuid, _order_id uuid, _body text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.notify_user(_user_id => _seller, _type => 'shipping_shortfall', _category => 'orders', _body => _body, _link => '/store');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
REVOKE ALL ON FUNCTION public.shipping_shortfall_notify(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- 6d. Open, update or clear the shortfall case for one order. Records the supporting details used for review:
--     original label quote, final carrier charge, adjustments, package details and tracking.
CREATE FUNCTION public.sync_shipping_shortfall_case(_order_id uuid, _environment text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record; c public.shipping_shortfall_cases%ROWTYPE; o public.orders%ROWTYPE; _found boolean; _origin text; _state text; _ev jsonb; _n bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || _order_id::text, 0));
  SELECT * INTO p FROM public.order_shipping_position(_order_id, _environment);
  IF NOT FOUND OR p.division IS NULL THEN RETURN; END IF;
  SELECT * INTO c FROM public.shipping_shortfall_cases s WHERE s.order_id = _order_id AND s.environment = _environment FOR UPDATE;
  _found := FOUND;
  IF NOT _found AND p.shortfall_cents = 0 THEN RETURN; END IF;
  IF _found AND c.shortfall_cents = p.shortfall_cents AND (p.shortfall_cents = 0 OR c.state <> 'cleared') THEN RETURN; END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  _origin := CASE WHEN p.shortfall_cents > p.purchase_shortfall_cents AND p.adjustments_cents > 0 THEN 'carrier_adjustment'
                  WHEN NOT p.shipped THEN 'cancelled_order'
                  WHEN p.shortfall_cents > p.purchase_shortfall_cents THEN 'order_refund'
                  ELSE 'label_purchase' END;
  _ev := jsonb_build_object(
    'shipping_charged_cents', round(COALESCE(o.shipping_amount, 0) * 100)::bigint,
    'shipping_collected_cents', p.collected_cents,
    'final_label_charge_cents', p.label_cost_cents,
    'carrier_adjustments_cents', p.adjustments_cents,
    'tracking_number', to_jsonb(o)->>'tracking_number',
    'carrier', to_jsonb(o)->>'carrier',
    'package', to_jsonb(o)->'parcel_dims',
    'delivery_choice', to_jsonb(o)->'delivery_choice',
    'labels', (SELECT COALESCE(jsonb_agg(jsonb_build_object('transaction_id', l.transaction_id, 'carrier', l.carrier, 'service', l.service,
                 'original_quote_cents', l.cost_cents, 'adjustment_cents', l.adjustment_cents, 'refunded_cents', l.refunded_cents,
                 'refund_status', l.refund_status) ORDER BY l.created_at), '[]'::jsonb)
               FROM public.shipping_label_costs l WHERE l.order_id = _order_id AND l.environment = _environment));
  SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_events e WHERE e.order_id = _order_id AND e.environment = _environment;
  IF NOT _found THEN
    _state := CASE WHEN _origin = 'label_purchase' THEN 'seller_responsible' ELSE 'under_review' END;
    INSERT INTO public.shipping_shortfall_cases(order_id, environment, seller_id, division, shortfall_cents, origin, state, evidence)
    VALUES (_order_id, _environment, o.seller_id, p.division, p.shortfall_cents, _origin, _state, _ev);
    INSERT INTO public.shipping_shortfall_events(event_key, order_id, environment, kind, amount_cents, details)
    VALUES (_order_id::text || ':' || _environment || ':' || _n, _order_id, _environment, 'opened', p.shortfall_cents, jsonb_build_object('origin', _origin, 'state', _state));
  ELSE
    _state := CASE
      WHEN p.shortfall_cents = 0 THEN 'cleared'
      WHEN c.state = 'cleared' THEN CASE WHEN _origin = 'label_purchase' THEN 'seller_responsible' ELSE 'under_review' END
      WHEN c.state = 'disputed' THEN 'disputed'
      WHEN c.state = 'decided' THEN CASE WHEN p.shortfall_cents > COALESCE(c.decided_shortfall_cents, 0) THEN 'under_review' ELSE 'decided' END
      WHEN c.state = 'seller_responsible' AND _origin <> 'label_purchase' THEN 'under_review'
      ELSE c.state END;
    UPDATE public.shipping_shortfall_cases s SET shortfall_cents = p.shortfall_cents, origin = CASE WHEN p.shortfall_cents = 0 THEN s.origin ELSE _origin END,
           state = _state, evidence = _ev, updated_at = now()
     WHERE s.order_id = _order_id AND s.environment = _environment;
    INSERT INTO public.shipping_shortfall_events(event_key, order_id, environment, kind, amount_cents, details)
    VALUES (_order_id::text || ':' || _environment || ':' || _n, _order_id, _environment,
            CASE WHEN p.shortfall_cents = 0 THEN 'cleared' ELSE 'amount_changed' END, p.shortfall_cents,
            jsonb_build_object('origin', _origin, 'state', _state, 'previous_cents', c.shortfall_cents, 'previous_state', c.state));
  END IF;
  IF _environment = 'production' AND p.shortfall_cents > 0 AND (NOT _found OR _state IS DISTINCT FROM c.state OR p.shortfall_cents > c.shortfall_cents) THEN
    PERFORM public.shipping_shortfall_notify(o.seller_id, _order_id, CASE WHEN _state = 'seller_responsible'
      THEN 'The shipping label for one of your orders cost $' || to_char(p.shortfall_cents / 100.0, 'FM999990.00') || ' more than the buyer paid for shipping. This difference is your responsibility. Open Seller Hub to see the details or to dispute it.'
      ELSE 'A shipping cost difference of $' || to_char(p.shortfall_cents / 100.0, 'FM999990.00') || ' on one of your orders is being reviewed. Nothing is charged while it is under review.' END);
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.sync_shipping_shortfall_case(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_shipping_shortfall_case(uuid, text) TO service_role;

-- 7. Bring the earnings ledger to the target with one signed correcting entry. Running it again adds nothing,
--    so duplicate carrier events, retries and repeated order updates can never count a margin twice.
CREATE FUNCTION public.reconcile_order_shipping_margin(_order_id uuid, _reason text DEFAULT 'reconcile')
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record; _posted bigint; _entries bigint; _delta bigint; _seller uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || _order_id::text, 0));
  PERFORM public.sync_shipping_shortfall_case(_order_id, 'production');
  SELECT * INTO p FROM public.order_shipping_position(_order_id, 'production');
  IF NOT FOUND THEN RETURN 0; END IF;
  SELECT COALESCE(sum(amount_cents), 0), count(*) INTO _posted, _entries
    FROM public.platform_revenue WHERE kind = 'shipping_margin' AND order_id = _order_id;
  _delta := p.target_cents - _posted;
  IF _delta = 0 THEN RETURN 0; END IF;
  SELECT seller_id INTO _seller FROM public.orders WHERE id = _order_id;
  INSERT INTO public.platform_revenue(kind, amount_cents, seller_id, order_id, stripe_event_id, notes, meta)
  VALUES ('shipping_margin', _delta, _seller, _order_id,
          'shipping-margin:' || _order_id::text || ':' || (_entries + 1)::text,
          CASE WHEN p.target_cents < 0 THEN 'PullBid Live shipping expense' ELSE 'Shipping margin' END || ' (' || COALESCE(_reason, 'reconcile') || ')',
          jsonb_build_object('division', p.division, 'collected_cents', p.collected_cents, 'label_cost_cents', p.label_cost_cents,
                             'target_cents', p.target_cents, 'previous_cents', _posted, 'reason', _reason,
                             'seller_shortfall_cents', p.seller_shortfall_cents, 'under_review_cents', p.review_cents,
                             'classification', CASE WHEN p.target_cents < 0 THEN 'expense' ELSE 'margin' END));
  RETURN _delta;
END $$;
REVOKE ALL ON FUNCTION public.reconcile_order_shipping_margin(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_order_shipping_margin(uuid, text) TO service_role;

-- 7b. Seller disputes a shortfall assigned to them. From that moment nothing can be charged until a reviewer decides.
CREATE FUNCTION public.dispute_shipping_shortfall(_order_id uuid, _note text, _environment text DEFAULT 'production')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.shipping_shortfall_cases%ROWTYPE; _uid uuid := auth.uid(); _n bigint;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
  IF length(trim(COALESCE(_note, ''))) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Please explain the dispute in 10 to 1000 characters'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || _order_id::text, 0));
  SELECT * INTO c FROM public.shipping_shortfall_cases s WHERE s.order_id = _order_id AND s.environment = _environment AND s.seller_id = _uid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shipping charge not found'; END IF;
  IF c.state = 'disputed' THEN RETURN 'duplicate'; END IF;
  IF c.state <> 'seller_responsible' THEN RAISE EXCEPTION 'This shipping charge cannot be disputed here'; END IF;
  IF c.recovered_cents > 0 THEN RAISE EXCEPTION 'This shipping charge was already settled; contact support'; END IF;
  UPDATE public.shipping_shortfall_cases s SET state = 'disputed', dispute_note = trim(_note), disputed_at = now(), updated_at = now()
   WHERE s.order_id = _order_id AND s.environment = _environment;
  SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_events e WHERE e.order_id = _order_id AND e.environment = _environment;
  INSERT INTO public.shipping_shortfall_events(event_key, order_id, environment, kind, amount_cents, actor_id)
  VALUES (_order_id::text || ':' || _environment || ':' || _n, _order_id, _environment, 'disputed', c.shortfall_cents, _uid);
  RETURN 'disputed';
END $$;
REVOKE ALL ON FUNCTION public.dispute_shipping_shortfall(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispute_shipping_shortfall(uuid, text, text) TO authenticated, service_role;

-- 7c. Reviewer decision (owner or admin). _platform_cents is the part verified as PullBid Live's own error;
--     the rest stays with the seller. The seller always receives a written explanation; review notes stay private.
CREATE FUNCTION public.admin_decide_shipping_shortfall(_order_id uuid, _platform_cents bigint, _reason_code text, _seller_explanation text,
                                                       _review_notes text DEFAULT NULL, _environment text DEFAULT 'production')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.shipping_shortfall_cases%ROWTYPE; _uid uuid := auth.uid(); _n bigint;
BEGIN
  IF _uid IS NULL OR NOT (public.has_role(_uid, 'owner'::public.app_role) OR public.has_role(_uid, 'admin'::public.app_role)) THEN
    RAISE EXCEPTION 'forbidden: owner or admin role required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || _order_id::text, 0));
  SELECT * INTO c FROM public.shipping_shortfall_cases s WHERE s.order_id = _order_id AND s.environment = _environment FOR UPDATE;
  IF NOT FOUND OR c.state = 'cleared' THEN RAISE EXCEPTION 'No open shipping shortfall for this order'; END IF;
  IF _platform_cents IS NULL OR _platform_cents < 0 OR _platform_cents > c.shortfall_cents THEN RAISE EXCEPTION 'PullBid Live share must be between 0 and the shortfall'; END IF;
  IF c.shortfall_cents - _platform_cents < c.recovered_cents THEN
    RAISE EXCEPTION 'The seller already paid more than their share; return the difference first';
  END IF;
  IF _platform_cents > 0 AND COALESCE(_reason_code, '') NOT IN ('platform_calculation_error','platform_software_error','carrier_integration_error') THEN
    RAISE EXCEPTION 'A verified PullBid Live error is required for PullBid Live to pay';
  END IF;
  IF _platform_cents = 0 AND COALESCE(_reason_code, '') NOT IN ('seller_selected_shipping','inaccurate_package_information','additional_merchandise','contents_differ_from_order','free_or_discounted_shipping') THEN
    RAISE EXCEPTION 'A seller responsibility reason is required';
  END IF;
  IF length(trim(COALESCE(_seller_explanation, ''))) < 10 THEN RAISE EXCEPTION 'An explanation for the seller is required'; END IF;
  UPDATE public.shipping_shortfall_cases s SET state = 'decided', platform_share_cents = _platform_cents, decided_shortfall_cents = c.shortfall_cents,
         reason_code = _reason_code, seller_explanation = trim(_seller_explanation), review_notes = _review_notes,
         decided_by = _uid, decided_at = now(), updated_at = now()
   WHERE s.order_id = _order_id AND s.environment = _environment;
  SELECT count(*) + 1 INTO _n FROM public.shipping_shortfall_events e WHERE e.order_id = _order_id AND e.environment = _environment;
  INSERT INTO public.shipping_shortfall_events(event_key, order_id, environment, kind, amount_cents, actor_id, details)
  VALUES (_order_id::text || ':' || _environment || ':' || _n, _order_id, _environment, 'decided', c.shortfall_cents, _uid,
          jsonb_build_object('platform_cents', _platform_cents, 'seller_cents', c.shortfall_cents - _platform_cents, 'reason_code', _reason_code));
  IF _environment = 'production' THEN
    PERFORM public.reconcile_order_shipping_margin(_order_id, 'shortfall_decided');
    PERFORM public.shipping_shortfall_notify(c.seller_id, _order_id, 'A shipping cost difference on one of your orders was reviewed. Your share: $'
      || to_char((c.shortfall_cents - _platform_cents) / 100.0, 'FM999990.00') || '. ' || trim(_seller_explanation));
  END IF;
  RETURN 'decided';
END $$;
REVOKE ALL ON FUNCTION public.admin_decide_shipping_shortfall(uuid, bigint, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_decide_shipping_shortfall(uuid, bigint, text, text, text, text) TO authenticated, service_role;

-- 7d. Record that part of a seller's share was settled through the authorized seller-adjustment process.
--     Server only, and nothing in the app calls it yet. It refuses anything under review, disputed or above the seller's share.
CREATE FUNCTION public.record_shipping_shortfall_recovery(_order_id uuid, _amount_cents bigint, _event_key text, _environment text DEFAULT 'production')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.shipping_shortfall_cases%ROWTYPE; p record;
BEGIN
  IF NULLIF(trim(_event_key), '') IS NULL OR _amount_cents IS NULL OR _amount_cents <= 0 THEN RAISE EXCEPTION 'Invalid recovery'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || _order_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.shipping_shortfall_events WHERE event_key = 'recovery:' || _event_key) THEN RETURN 'duplicate'; END IF;
  SELECT * INTO c FROM public.shipping_shortfall_cases s WHERE s.order_id = _order_id AND s.environment = _environment FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No shipping shortfall for this order'; END IF;
  SELECT * INTO p FROM public.order_shipping_position(_order_id, _environment);
  IF _amount_cents > p.seller_shortfall_cents - c.recovered_cents THEN RAISE EXCEPTION 'Nothing chargeable: amount exceeds the seller''s confirmed share'; END IF;
  UPDATE public.shipping_shortfall_cases s SET recovered_cents = s.recovered_cents + _amount_cents, updated_at = now()
   WHERE s.order_id = _order_id AND s.environment = _environment;
  INSERT INTO public.shipping_shortfall_events(event_key, order_id, environment, kind, amount_cents)
  VALUES ('recovery:' || _event_key, _order_id, _environment, 'recovered', _amount_cents);
  IF _environment = 'production' THEN
    PERFORM public.shipping_shortfall_notify(c.seller_id, _order_id, 'A shipping cost difference of $' || to_char(_amount_cents / 100.0, 'FM999990.00') || ' was settled from your earnings. Open Seller Hub for the details.');
  END IF;
  RETURN 'recorded';
END $$;
REVOKE ALL ON FUNCTION public.record_shipping_shortfall_recovery(uuid, bigint, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_shipping_shortfall_recovery(uuid, bigint, text, text) TO service_role;

-- 7e. What a seller may see about charges against their own account: the amounts that explain the charge,
--     the reason and the written explanation. Never the private review notes, and never PullBid Live's margin.
CREATE FUNCTION public.my_shipping_shortfalls()
RETURNS TABLE(order_id uuid, environment text, shortfall_cents bigint, your_share_cents bigint, under_review_cents bigint, settled_cents bigint,
              buyer_shipping_cents bigint, label_charge_cents bigint, origin text, state text, reason_code text, explanation text,
              can_dispute boolean, opened_at timestamptz, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.order_id, s.environment, s.shortfall_cents, p.seller_shortfall_cents, p.review_cents, s.recovered_cents,
         p.collected_cents, p.label_cost_cents, s.origin, s.state, s.reason_code, s.seller_explanation,
         s.state = 'seller_responsible' AND s.recovered_cents = 0, s.created_at, s.updated_at
  FROM public.shipping_shortfall_cases s CROSS JOIN LATERAL public.order_shipping_position(s.order_id, s.environment) p
  WHERE s.seller_id = auth.uid() AND auth.uid() IS NOT NULL
  ORDER BY s.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.my_shipping_shortfalls() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_shipping_shortfalls() TO authenticated, service_role;

-- 8. Label bought. Server only. The same carrier transaction replayed is ignored; a conflicting replay is refused.
CREATE FUNCTION public.record_label_purchase(_order_id uuid, _transaction_id text, _cost_cents bigint, _carrier text, _service text, _environment text, _currency text DEFAULT 'USD')
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders%ROWTYPE; _div text; old public.shipping_label_costs%ROWTYPE;
BEGIN
  IF NULLIF(trim(_transaction_id), '') IS NULL OR _cost_cents IS NULL OR _cost_cents < 0
     OR upper(COALESCE(_currency, '')) <> 'USD' OR _environment NOT IN ('production','test') THEN
    RAISE EXCEPTION 'Invalid purchased label';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order not found'; END IF;
  _div := public.order_shipping_division(_order_id);
  IF _div IS NULL THEN RETURN 'not_tracked'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || _order_id::text, 0));
  INSERT INTO public.shipping_label_costs(transaction_id, order_id, seller_id, division, environment, carrier, service, cost_cents)
  VALUES (_transaction_id, _order_id, o.seller_id, _div, _environment, _carrier, _service, _cost_cents)
  ON CONFLICT (transaction_id) DO NOTHING;
  IF NOT FOUND THEN
    SELECT * INTO old FROM public.shipping_label_costs WHERE transaction_id = _transaction_id;
    IF old.order_id <> _order_id OR old.cost_cents <> _cost_cents OR old.environment <> _environment THEN
      RAISE EXCEPTION 'Conflicting carrier transaction replay';
    END IF;
    RETURN 'duplicate';
  END IF;
  INSERT INTO public.shipping_label_cost_events(event_key, transaction_id, order_id, kind, amount_cents)
  VALUES ('purchase:' || _transaction_id, _transaction_id, _order_id, 'purchased', _cost_cents);
  PERFORM public.sync_shipping_shortfall_case(_order_id, _environment);
  PERFORM public.reconcile_order_shipping_margin(_order_id, 'label_purchased');
  RETURN 'recorded';
END $$;
REVOKE ALL ON FUNCTION public.record_label_purchase(uuid, text, bigint, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_label_purchase(uuid, text, bigint, text, text, text, text) TO service_role;

-- 9. Label refund / void. Cost comes back only when the carrier CONFIRMS the refund.
CREATE FUNCTION public.record_label_refund(_transaction_id text, _refund_id text, _status text, _refund_cents bigint DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.shipping_label_costs%ROWTYPE; _state text; _amount bigint; _key text;
BEGIN
  SELECT * INTO c FROM public.shipping_label_costs WHERE transaction_id = _transaction_id;
  IF NOT FOUND THEN RETURN 'not_tracked'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || c.order_id::text, 0));
  SELECT * INTO c FROM public.shipping_label_costs WHERE transaction_id = _transaction_id FOR UPDATE;
  _state := CASE upper(COALESCE(_status, ''))
              WHEN 'SUCCESS' THEN 'confirmed' WHEN 'ERROR' THEN 'denied'
              WHEN 'QUEUED' THEN 'requested' WHEN 'PENDING' THEN 'requested'
              ELSE NULL END;
  IF _state IS NULL THEN RAISE EXCEPTION 'Unknown carrier refund status'; END IF;
  IF c.refund_status = 'confirmed' THEN
    IF _state = 'confirmed' AND COALESCE(_refund_cents, c.refunded_cents) <> c.refunded_cents THEN
      RAISE EXCEPTION 'Conflicting refund replay';
    END IF;
    RETURN 'duplicate';
  END IF;
  IF c.refund_status = _state AND _state <> 'confirmed' THEN RETURN 'duplicate'; END IF;
  _amount := CASE WHEN _state = 'confirmed' THEN COALESCE(_refund_cents, c.cost_cents + c.adjustment_cents) ELSE 0 END;
  IF _amount < 0 OR _amount > c.cost_cents + c.adjustment_cents THEN RAISE EXCEPTION 'Invalid confirmed refund'; END IF;
  _key := 'refund:' || _transaction_id || ':' || _state;
  UPDATE public.shipping_label_costs
     SET refund_status = _state, refund_id = COALESCE(NULLIF(trim(_refund_id), ''), refund_id),
         refunded_cents = _amount, updated_at = now()
   WHERE transaction_id = _transaction_id;
  INSERT INTO public.shipping_label_cost_events(event_key, transaction_id, order_id, kind, amount_cents)
  VALUES (_key, _transaction_id, c.order_id, 'refund_' || _state, _amount)
  ON CONFLICT (event_key) DO NOTHING;
  PERFORM public.sync_shipping_shortfall_case(c.order_id, c.environment);
  PERFORM public.reconcile_order_shipping_margin(c.order_id, 'label_refund_' || _state);
  RETURN _state;
END $$;
REVOKE ALL ON FUNCTION public.record_label_refund(text, text, text, bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_label_refund(text, text, text, bigint) TO service_role;

-- 10. Carrier adjusted the charge after purchase (re-weigh, address correction). Signed; each event counts once.
CREATE FUNCTION public.record_label_adjustment(_transaction_id text, _delta_cents bigint, _event_key text, _actor uuid DEFAULT NULL, _notes text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.shipping_label_costs%ROWTYPE;
BEGIN
  IF NULLIF(trim(_event_key), '') IS NULL OR _delta_cents IS NULL OR _delta_cents = 0 THEN RAISE EXCEPTION 'Invalid label adjustment'; END IF;
  SELECT * INTO c FROM public.shipping_label_costs WHERE transaction_id = _transaction_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Label not found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || c.order_id::text, 0));
  SELECT * INTO c FROM public.shipping_label_costs WHERE transaction_id = _transaction_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.shipping_label_cost_events WHERE event_key = 'adjust:' || _event_key) THEN RETURN 'duplicate'; END IF;
  IF c.refund_status = 'confirmed' THEN RAISE EXCEPTION 'Label was refunded'; END IF;
  IF c.cost_cents + c.adjustment_cents + _delta_cents < 0 THEN RAISE EXCEPTION 'Adjustment exceeds label cost'; END IF;
  UPDATE public.shipping_label_costs SET adjustment_cents = adjustment_cents + _delta_cents, updated_at = now()
   WHERE transaction_id = _transaction_id;
  INSERT INTO public.shipping_label_cost_events(event_key, transaction_id, order_id, kind, amount_cents, actor_id, notes)
  VALUES ('adjust:' || _event_key, _transaction_id, c.order_id, 'adjusted', _delta_cents, _actor, _notes);
  PERFORM public.sync_shipping_shortfall_case(c.order_id, c.environment);
  PERFORM public.reconcile_order_shipping_margin(c.order_id, 'label_adjusted');
  RETURN 'recorded';
END $$;
REVOKE ALL ON FUNCTION public.record_label_adjustment(text, bigint, text, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_label_adjustment(text, bigint, text, uuid, text) TO service_role;

-- 11. Keep the ledger right whenever an order with a label ships, is refunded or is cancelled.
--     A failure here never blocks the order update: it is recorded for the owner and repaired by the re-check below.
CREATE FUNCTION public.orders_reconcile_shipping_margin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.shipping_label_costs c WHERE c.order_id = NEW.id) THEN RETURN NEW; END IF;
  BEGIN
    PERFORM public.reconcile_order_shipping_margin(NEW.id, 'order_updated');
    IF EXISTS (SELECT 1 FROM public.shipping_label_costs c WHERE c.order_id = NEW.id AND c.environment = 'test') THEN
      PERFORM public.sync_shipping_shortfall_case(NEW.id, 'test');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    INSERT INTO public.financial_integrity_alerts(severity, kind, order_id, details)
    VALUES ('high', 'shipping_margin_reconcile_failed', NEW.id, jsonb_build_object('error', SQLERRM));
  END;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.orders_reconcile_shipping_margin() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER orders_reconcile_shipping_margin
  AFTER UPDATE OF shipping_status, shipped_at, payment_status, status, refunded_amount, shipping_amount, amount ON public.orders
  FOR EACH ROW
  WHEN (OLD.shipping_status IS DISTINCT FROM NEW.shipping_status OR OLD.shipped_at IS DISTINCT FROM NEW.shipped_at
     OR OLD.payment_status IS DISTINCT FROM NEW.payment_status OR OLD.status IS DISTINCT FROM NEW.status
     OR OLD.refunded_amount IS DISTINCT FROM NEW.refunded_amount OR OLD.shipping_amount IS DISTINCT FROM NEW.shipping_amount
     OR OLD.amount IS DISTINCT FROM NEW.amount)
  EXECUTE FUNCTION public.orders_reconcile_shipping_margin();

-- 12. Shipping margin that is recorded but must not be withdrawn yet (dispute, chargeback or open cancellation).
CREATE FUNCTION public.shipping_margin_on_hold_cents() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(sum(GREATEST(m.posted, 0)), 0)::bigint
  FROM (SELECT order_id, sum(amount_cents) AS posted FROM public.platform_revenue
        WHERE kind = 'shipping_margin' AND order_id IS NOT NULL GROUP BY order_id) m
  WHERE m.posted > 0 AND (SELECT p.on_hold FROM public.order_shipping_position(m.order_id, 'production') p)
$$;
REVOKE ALL ON FUNCTION public.shipping_margin_on_hold_cents() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_margin_on_hold_cents() TO service_role;

-- 12b. Label money PullBid Live has paid out and not yet got back or written off: shortfalls that are the
--      seller's share or still under review. It is not an expense yet, but it is not money that can be withdrawn.
CREATE FUNCTION public.shipping_shortfall_outstanding_cents() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(sum(GREATEST(s.shortfall_cents - LEAST(s.platform_share_cents, s.shortfall_cents) - s.recovered_cents, 0)), 0)::bigint
  FROM public.shipping_shortfall_cases s WHERE s.environment = 'production' AND s.state <> 'cleared'
$$;
REVOKE ALL ON FUNCTION public.shipping_shortfall_outstanding_cents() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_shortfall_outstanding_cents() TO service_role;

-- 13. Withdrawable platform balance: identical to today, minus shipping margin that is on hold and
--     minus label money still owed by sellers or under review.
--     request_platform_payout() reads this function, so the withdrawal limit follows automatically.
CREATE OR REPLACE FUNCTION public.compute_platform_available()
 RETURNS TABLE(net_earnings_cents bigint, payouts_pending_cents bigint, payouts_completed_cents bigint, available_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _net bigint;
  _pending bigint;
  _done bigint;
  _held bigint;
BEGIN
  PERFORM _assert_owner();

  SELECT COALESCE(SUM(amount_cents), 0) INTO _net
    FROM platform_revenue
    WHERE NOT public.platform_revenue_kind_is_tax(kind);
  SELECT COALESCE(SUM(amount_cents), 0) INTO _pending
    FROM platform_payouts WHERE status IN ('requested','processing');
  SELECT COALESCE(SUM(amount_cents), 0) INTO _done
    FROM platform_payouts WHERE status = 'completed';
  _held := public.shipping_margin_on_hold_cents() + public.shipping_shortfall_outstanding_cents();

  net_earnings_cents := _net;
  payouts_pending_cents := _pending;
  payouts_completed_cents := _done;
  available_cents := GREATEST(_net - _held - _pending - _done, 0);
  RETURN NEXT;
END;
$function$;

-- 14. Owner Finance report, kept as separate figures: shipping collected, label cost, PullBid Live shipping revenue,
--     PullBid Live shipping expense, seller shipping shortfalls, under review, settled, pending, on hold, available.
--     One line per division and environment. Test-mode labels are reported but never enter the earnings ledger.
CREATE FUNCTION public.admin_shipping_revenue_summary(_since timestamptz DEFAULT NULL, _until timestamptz DEFAULT NULL)
RETURNS TABLE(division text, environment text, label_count bigint, order_count bigint, shipping_collected_cents bigint,
              label_cost_cents bigint, margin_cents bigint, expense_cents bigint, net_cents bigint, pending_cents bigint,
              on_hold_cents bigint, available_cents bigint, label_refunds_cents bigint, adjustments_cents bigint,
              seller_shortfall_cents bigint, under_review_cents bigint, shortfall_settled_cents bigint, shortfall_outstanding_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public._assert_owner();
  RETURN QUERY
    WITH lab AS (
      SELECT c.order_id, c.division AS d, c.environment AS e, count(*) AS n,
             sum(c.refunded_cents) AS refunds, sum(c.adjustment_cents) AS adjustments
      FROM public.shipping_label_costs c
      WHERE (_since IS NULL OR c.created_at >= _since) AND (_until IS NULL OR c.created_at < _until)
      GROUP BY c.order_id, c.division, c.environment
    ), pos AS (
      SELECT lab.*, p.collected_cents AS collected, p.label_cost_cents AS cost, p.shipped, p.closed, p.on_hold, p.target_cents AS target,
             p.seller_shortfall_cents AS seller_short, p.review_cents AS review, p.recovered_cents AS settled,
             GREATEST(p.shortfall_cents - p.platform_expense_cents - p.recovered_cents, 0) AS outstanding
      FROM lab CROSS JOIN LATERAL public.order_shipping_position(lab.order_id, lab.e) p
    )
    SELECT pos.d, pos.e, sum(pos.n)::bigint, count(*)::bigint,
           COALESCE(sum(pos.collected), 0)::bigint,
           COALESCE(sum(pos.cost), 0)::bigint,
           COALESCE(sum(GREATEST(pos.target, 0)), 0)::bigint,
           COALESCE(sum(GREATEST(-pos.target, 0)), 0)::bigint,
           COALESCE(sum(pos.target), 0)::bigint,
           COALESCE(sum(GREATEST(pos.collected - pos.cost, 0)) FILTER (WHERE NOT pos.shipped AND NOT pos.closed), 0)::bigint,
           COALESCE(sum(GREATEST(pos.target, 0)) FILTER (WHERE pos.on_hold), 0)::bigint,
           (COALESCE(sum(pos.target), 0) - COALESCE(sum(GREATEST(pos.target, 0)) FILTER (WHERE pos.on_hold), 0) - COALESCE(sum(pos.outstanding), 0))::bigint,
           COALESCE(sum(pos.refunds), 0)::bigint,
           COALESCE(sum(pos.adjustments), 0)::bigint,
           COALESCE(sum(pos.seller_short), 0)::bigint,
           COALESCE(sum(pos.review), 0)::bigint,
           COALESCE(sum(pos.settled), 0)::bigint,
           COALESCE(sum(pos.outstanding), 0)::bigint
    FROM pos GROUP BY pos.d, pos.e ORDER BY 1, 2;
END $$;
REVOKE ALL ON FUNCTION public.admin_shipping_revenue_summary(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_shipping_revenue_summary(timestamptz, timestamptz) TO authenticated, service_role;

-- 15. Owner re-check: finds orders whose ledger entry differs from the rules and corrects them. Safe to run any time.
CREATE FUNCTION public.admin_reconcile_shipping_margins() RETURNS TABLE(orders_checked bigint, orders_corrected bigint, corrected_cents bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; _d bigint;
BEGIN
  PERFORM public._assert_owner();
  orders_checked := 0; orders_corrected := 0; corrected_cents := 0;
  FOR r IN SELECT DISTINCT order_id FROM public.shipping_label_costs WHERE environment = 'production' LOOP
    orders_checked := orders_checked + 1;
    _d := public.reconcile_order_shipping_margin(r.order_id, 'owner_recheck');
    IF _d <> 0 THEN orders_corrected := orders_corrected + 1; corrected_cents := corrected_cents + _d; END IF;
  END LOOP;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.admin_reconcile_shipping_margins() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reconcile_shipping_margins() TO authenticated, service_role;

```

## Exact rollback
```sql
-- Undo for the Shipping Margin Revenue change. Restores today's withdrawable-balance function exactly.
-- Earnings-ledger entries already written are kept (the ledger is append-only); label cost tables are
-- dropped only when empty, otherwise kept and still private.
DROP TRIGGER IF EXISTS orders_reconcile_shipping_margin ON public.orders;
DROP TRIGGER IF EXISTS shipment_events_strip_label_cost ON public.shipment_events;
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_no_label_cost_on_order;

CREATE OR REPLACE FUNCTION public.compute_platform_available()
 RETURNS TABLE(net_earnings_cents bigint, payouts_pending_cents bigint, payouts_completed_cents bigint, available_cents bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _net bigint;
  _pending bigint;
  _done bigint;
BEGIN
  PERFORM _assert_owner();

  SELECT COALESCE(SUM(amount_cents), 0) INTO _net
    FROM platform_revenue
    WHERE NOT public.platform_revenue_kind_is_tax(kind);
  SELECT COALESCE(SUM(amount_cents), 0) INTO _pending
    FROM platform_payouts WHERE status IN ('requested','processing');
  SELECT COALESCE(SUM(amount_cents), 0) INTO _done
    FROM platform_payouts WHERE status = 'completed';

  net_earnings_cents := _net;
  payouts_pending_cents := _pending;
  payouts_completed_cents := _done;
  available_cents := GREATEST(_net - _pending - _done, 0);
  RETURN NEXT;
END;
$function$;

DROP FUNCTION IF EXISTS public.admin_reconcile_shipping_margins();
DROP FUNCTION IF EXISTS public.my_shipping_shortfalls();
DROP FUNCTION IF EXISTS public.record_shipping_shortfall_recovery(uuid, bigint, text, text);
DROP FUNCTION IF EXISTS public.admin_decide_shipping_shortfall(uuid, bigint, text, text, text, text);
DROP FUNCTION IF EXISTS public.dispute_shipping_shortfall(uuid, text, text);
DROP FUNCTION IF EXISTS public.shipping_shortfall_outstanding_cents();
DROP FUNCTION IF EXISTS public.admin_shipping_revenue_summary(timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.shipping_margin_on_hold_cents();
DROP FUNCTION IF EXISTS public.orders_reconcile_shipping_margin();
DROP FUNCTION IF EXISTS public.record_label_adjustment(text, bigint, text, uuid, text);
DROP FUNCTION IF EXISTS public.record_label_refund(text, text, text, bigint);
DROP FUNCTION IF EXISTS public.record_label_purchase(uuid, text, bigint, text, text, text, text);
DROP FUNCTION IF EXISTS public.reconcile_order_shipping_margin(uuid, text);
DROP FUNCTION IF EXISTS public.sync_shipping_shortfall_case(uuid, text);
DROP FUNCTION IF EXISTS public.shipping_shortfall_notify(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.order_shipping_position(uuid, text);
DROP FUNCTION IF EXISTS public.order_shipping_division(uuid);
DROP FUNCTION IF EXISTS public.shipment_events_strip_label_cost();
DO $$
DECLARE _has boolean;
BEGIN
  IF to_regclass('public.shipping_label_costs') IS NULL THEN RETURN; END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.shipping_label_costs)' INTO _has;
  IF NOT _has THEN
    EXECUTE 'DROP TABLE IF EXISTS public.shipping_shortfall_events';
    EXECUTE 'DROP TABLE IF EXISTS public.shipping_shortfall_cases';
    EXECUTE 'DROP TABLE public.shipping_label_cost_events';
    EXECUTE 'DROP FUNCTION public.shipping_label_cost_events_append_only()';
    EXECUTE 'DROP TABLE public.shipping_label_costs';
  ELSE
    RAISE NOTICE 'label cost tables hold records and were kept (still owner/admin only)';
  END IF;
END $$;
COMMENT ON COLUMN public.orders.label_cost_cents IS NULL;
COMMENT ON COLUMN public.orders.shipping_margin_cents IS NULL;

```
