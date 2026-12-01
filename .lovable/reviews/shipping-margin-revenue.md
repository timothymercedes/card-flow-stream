# Shipping Margin Revenue — database change for your approval

**Status: prepared and tested on a throwaway database. NOT applied to the shared database. Nothing published.**

## What it does
- Records the real cost of every shipping label PullBid Live buys for a Marketplace or Live order.
- Shipping margin = shipping the buyer paid − final label cost. Example: buyer pays $8.00, label $5.00 → $3.00 PullBid Live shipping revenue.
- If the label costs more than the buyer paid, the difference is a PullBid Live shipping expense.
- The margin counts only once the order ships. It then becomes part of your withdrawable balance, except while the order has a dispute, chargeback or open cancellation request.
- Label refunds, voided labels, carrier adjustments, partial refunds and cancellations each correct the amount once. Repeated events add nothing.
- PB Store and PB Bazaar orders are not tracked. Test-mode labels are shown separately and never count as real money.
- Buyers and sellers cannot read label costs, margins or label history, in the database itself and not only on screen.

## What changes in the shared database
| Item | Change |
|---|---|
| New table `shipping_label_costs` | One private row per label (cost, carrier adjustment, carrier refund). Owner and admins can read; nobody can write except the server. |
| New table `shipping_label_cost_events` | Append-only history of label events. Owner and admins can read. |
| `orders` | One new rule: the two old, unused label-cost fields must stay empty (buyers and sellers can read order rows). One new trigger that re-checks the margin when an order ships, is refunded or cancelled. No order row is changed. |
| `shipment_events` | One new trigger that removes carrier price data from tracking history, which buyers and sellers can read. |
| `platform_revenue` (earnings ledger) | No structure change. New entries of the existing type "Shipping margin" are added as orders ship. No existing entry is changed. |
| `compute_platform_available` | Same as today, minus shipping margin that is on hold. Your withdrawal limit follows it. |
| New functions | Record label purchase / refund / adjustment (server only), owner report, owner re-check. |

Existing data today: 0 labels, 0 ledger entries, 0 tracking events, 0 orders with a label cost. Nothing existing needs correcting.

## Rollback
`release-candidates/shipping-margin-revenue/rollback.sql` removes the triggers, the order rule and all new functions, and restores today's withdrawable-balance function exactly (verified identical to the shared database: `compute_platform_available b97016cf…`). Ledger entries already written are kept. The two tables are removed only if empty; otherwise kept and still private. Tested (checks R1–R4).

## Things you should know before approving
1. **Money location.** This records shipping margin as PullBid Live earnings in your books. It does not move money. Real seller sales are still locked.
2. **Every order update re-checks the margin** for orders that have a label. If that check ever fails, the order update still goes through, you get an alert, and "Re-check shipping margins" repairs it (tested).
3. **Giveaway labels** are billed to the host's own card, so they are not part of shipping margin.
4. **Carrier adjustments** are entered by you in Owner Finance; the carrier does not send them automatically.
5. **Partial refunds** are assumed to return merchandise first and shipping last.
6. **Two older problems found, not changed here:** label re-issue fees to sellers never record (the step fails silently), and the Seller Agreement still says the seller covers a label shortfall.

## Test results on the throwaway database

**86 of 86 checks passed.** Two deliberately broken copies of the change were both caught by the tests (checks 3 and 35 failed as they should).

```text
B1 today nothing records a label cost: the function the app calls does not exist
B2 today a label cost written on the order row is readable by the seller and the buyer (the leak this change closes)
B3 withdrawable balance before: 1000
0 applying the change wrote nothing to the earnings ledger
1 your example: label bought (buyer paid $8.00, label $5.00) is recorded
2 nothing is earned before the package ships
3 once shipped, $3.00 is recorded as PullBid Live shipping revenue
4 the entry is PullBid Live revenue tied to the order, division Marketplace
5 Live order: buyer paid $4.00, label $6.50 -> $2.50 shipping expense
6 the shortfall is a PullBid Live expense (-250), division Live
7 the same label reported again is ignored
8 the same label reported with a different price is refused
9 later carrier scans and repeated delivery events add nothing
10 running the re-check again adds nothing
11 PB Store order is not tracked
12 PB Bazaar order is not tracked
13 PB Store / PB Bazaar: no label cost row, no ledger entry
14 order with no app label (own stamp): nothing recorded
15 label refund requested: cost still counts until the carrier confirms
16a carrier confirms the refund
16b label cost returns to 0
17 the confirmation delivered twice is ignored
18 replacement label ($4.50): margin is $8.00 - $4.50 = $3.50, the voided label is not counted
19 carrier declines a refund: the label cost stays
20 a late confirmed refund after shipping is counted once (margin 800)
21 shipped: +300
22 full refund after shipping: buyer shipping returned, label already used -> -$5.00 expense
23 the refund reported again adds nothing
24 partial refund of $10 (inside the $20 merchandise): shipping margin unchanged
25 partial refund of $24: $4 of shipping returned -> $4.00 - $5.00 = -$1.00
26 cancelled before shipping while still paid: no margin taken, no loss yet (shipping still held)
27 cancelled and refunded with a label that was paid for: -$5.00 expense
28 the unused label is refunded by the carrier: the expense is cleared (0)
29 carrier re-weigh adds $1.20: margin $3.00 -> $1.80
30 the same adjustment reported again is ignored
31 a carrier credit of $0.20 raises the margin to $2.00
32 an adjustment larger than the label cost is refused
33 a test-mode label never enters the earnings ledger
34 shipping margin is part of the withdrawable balance (1000 + 1100 = 2100)
35 dispute opened on an order: its $3.00 margin is held, withdrawable drops to 1800
36 withdrawing 1 cent more than the unheld balance is refused
37 dispute closed: margin released; open cancellation request holds another order ($2.00) -> 1900
38 chargeback: buyer shipping is gone, the label was used -> margin becomes a -$5.00 expense (2100 - 800 = 1300)
39 a shipping expense is never treated as a hold
40 withdrawal within the balance works and the limit follows
41 report Marketplace: net equals the ledger for Marketplace orders (800 - 250 live excluded => 550)
42 report Live on its own line: collected 400, label cost 650, expense 250
43 report shows the test-mode label separately (collected 800, cost 500) and it is not in the ledger
44 report total for real money equals the shipping entries in the ledger exactly
45 report: label refunds 1500 and adjustments 100 are listed
46 a label bought but not yet shipped shows as pending ($3.00), not as earned
47 owner re-check finds the one missed order and corrects it by $3.00
48 running the re-check again corrects nothing
49 if recording fails, the order update still succeeds and the owner gets an alert
50 the re-check then repairs it ($8 - $6 shipping refunded = $2 collected, label $5 -> -$3.00)
P1 buyer sees the shipping they paid on their order ($8.00)
P2 buyer sees no label cost rows
P3 buyer sees no label cost history
P4 buyer sees no earnings ledger entries
P5 buyer cannot open the shipping revenue report
P6 buyer cannot ask for an order's shipping position
P7 buyer's own order row carries no label cost or margin
P8 seller sees shipping status, carrier and tracking on their order
P9 seller sees no label cost rows
P10 seller sees no label cost history
P11 seller sees no earnings ledger entries (no shipping margin)
P12 seller cannot open the shipping revenue report
P13 seller cannot record or change a label cost
P14 seller cannot write a label cost table row directly
P15 seller cannot trigger the margin re-check
P16 nobody can put a label cost on the order row, which the seller and buyer can read
P17 not even the server can put a label cost or margin on the order row
P18 tracking history the seller can read keeps the tracking number but has the carrier price removed
P19 another member sees no label costs, history or ledger
P20 a signed-out visitor cannot read label costs at all
P21 a signed-out visitor cannot call any shipping margin function
P22 an admin can read actual label costs per order
P23 an admin cannot change a label cost
P24 an admin cannot see platform revenue totals or the withdrawable balance (owner only, as before)
P25 the owner sees label costs, collected shipping and margin
P26 even the owner cannot edit or delete label cost history
P27 label cost history is append-only even for the server
R1 rollback removed the added functions and triggers
R2 rollback kept the label cost records (still private) because they are not empty
R3 rollback kept every earnings ledger entry
R4 after rollback the withdrawable balance is computed exactly as today
```

App tests: 1,289 passed, 9 skipped (26 new for shipping margin, seller price privacy and the owner report).

Not tested: a real test-mode label bought through the seller screen, and the Owner Finance screen with your sign-in. Both need this change applied first. No Stripe call is part of this system, so there was nothing to run in Stripe Test Mode.

## Exact change

```sql
-- Shipping Margin Revenue (Marketplace + Live). PREPARED, NOT APPLIED: needs owner approval.
-- Shipping margin = shipping the buyer paid - the final cost of the label(s) PullBid Live bought.
-- It is PullBid Live revenue (or a PullBid Live expense when negative), never seller earnings.
-- PB Store and PB Bazaar orders are not tracked here; their shipping rules are unchanged.
-- No existing row is changed. Additive only: 2 tables, 1 constraint, 2 triggers, functions.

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

-- 6. One order's shipping position. The single place the margin rules are written.
--    collected  = shipping the buyer paid and still has not been refunded (refunds reduce merchandise first)
--    label_cost = purchase cost + carrier adjustments - confirmed carrier refunds
--    target     = what the earnings ledger should hold for this order right now:
--                 shipped                         -> collected - label_cost (margin, or expense when negative)
--                 not shipped, order still open   -> 0 (nothing is earned until the package ships)
--                 not shipped, cancelled/refunded -> only a loss, if a label was paid for and not refunded
CREATE FUNCTION public.order_shipping_position(_order_id uuid, _environment text DEFAULT 'production')
RETURNS TABLE(division text, labels bigint, collected_cents bigint, label_cost_cents bigint, shipped boolean, closed boolean, on_hold boolean, target_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.orders%ROWTYPE; _ship bigint; _merch bigint; _refunded bigint;
BEGIN
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RETURN; END IF;
  division := public.order_shipping_division(_order_id);
  SELECT count(*), COALESCE(sum(c.cost_cents + c.adjustment_cents - c.refunded_cents), 0)
    INTO labels, label_cost_cents
    FROM public.shipping_label_costs c WHERE c.order_id = _order_id AND c.environment = _environment;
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
  target_cents := CASE
    WHEN labels = 0 OR division IS NULL THEN 0
    WHEN shipped THEN collected_cents - label_cost_cents
    WHEN closed THEN LEAST(collected_cents - label_cost_cents, 0)
    ELSE 0 END;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.order_shipping_position(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.order_shipping_position(uuid, text) TO service_role;

-- 7. Bring the earnings ledger to the target with one signed correcting entry. Running it again adds nothing,
--    so duplicate carrier events, retries and repeated order updates can never count a margin twice.
CREATE FUNCTION public.reconcile_order_shipping_margin(_order_id uuid, _reason text DEFAULT 'reconcile')
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p record; _posted bigint; _entries bigint; _delta bigint; _seller uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('shipping-margin:' || _order_id::text, 0));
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
          CASE WHEN p.target_cents < 0 THEN 'Shipping expense' ELSE 'Shipping margin' END || ' (' || COALESCE(_reason, 'reconcile') || ')',
          jsonb_build_object('division', p.division, 'collected_cents', p.collected_cents, 'label_cost_cents', p.label_cost_cents,
                             'target_cents', p.target_cents, 'previous_cents', _posted, 'reason', _reason,
                             'classification', CASE WHEN p.target_cents < 0 THEN 'expense' ELSE 'margin' END));
  RETURN _delta;
END $$;
REVOKE ALL ON FUNCTION public.reconcile_order_shipping_margin(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_order_shipping_margin(uuid, text) TO service_role;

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

-- 13. Withdrawable platform balance: identical to today, minus shipping margin that is on hold.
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
  _held := public.shipping_margin_on_hold_cents();

  net_earnings_cents := _net;
  payouts_pending_cents := _pending;
  payouts_completed_cents := _done;
  available_cents := GREATEST(_net - _held - _pending - _done, 0);
  RETURN NEXT;
END;
$function$;

-- 14. Owner Finance report: shipping collected, label cost, margin, expense, pending, on hold, available.
--     One line per division and environment. Test-mode labels are reported but never enter the earnings ledger.
CREATE FUNCTION public.admin_shipping_revenue_summary(_since timestamptz DEFAULT NULL, _until timestamptz DEFAULT NULL)
RETURNS TABLE(division text, environment text, label_count bigint, order_count bigint, shipping_collected_cents bigint,
              label_cost_cents bigint, margin_cents bigint, expense_cents bigint, net_cents bigint, pending_cents bigint,
              on_hold_cents bigint, available_cents bigint, label_refunds_cents bigint, adjustments_cents bigint)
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
      SELECT lab.*, p.collected_cents AS collected, p.label_cost_cents AS cost, p.shipped, p.closed, p.on_hold, p.target_cents AS target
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
           (COALESCE(sum(pos.target), 0) - COALESCE(sum(GREATEST(pos.target, 0)) FILTER (WHERE pos.on_hold), 0))::bigint,
           COALESCE(sum(pos.refunds), 0)::bigint,
           COALESCE(sum(pos.adjustments), 0)::bigint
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
DROP FUNCTION IF EXISTS public.admin_shipping_revenue_summary(timestamptz, timestamptz);
DROP FUNCTION IF EXISTS public.shipping_margin_on_hold_cents();
DROP FUNCTION IF EXISTS public.orders_reconcile_shipping_margin();
DROP FUNCTION IF EXISTS public.record_label_adjustment(text, bigint, text, uuid, text);
DROP FUNCTION IF EXISTS public.record_label_refund(text, text, text, bigint);
DROP FUNCTION IF EXISTS public.record_label_purchase(uuid, text, bigint, text, text, text, text);
DROP FUNCTION IF EXISTS public.reconcile_order_shipping_margin(uuid, text);
DROP FUNCTION IF EXISTS public.order_shipping_position(uuid, text);
DROP FUNCTION IF EXISTS public.order_shipping_division(uuid);
DROP FUNCTION IF EXISTS public.shipment_events_strip_label_cost();
DO $$
DECLARE _has boolean;
BEGIN
  IF to_regclass('public.shipping_label_costs') IS NULL THEN RETURN; END IF;
  EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.shipping_label_costs)' INTO _has;
  IF NOT _has THEN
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
