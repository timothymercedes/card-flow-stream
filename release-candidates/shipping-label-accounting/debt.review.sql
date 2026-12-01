-- Owner-approved shipping debt, tested in isolation before shared installation.
-- Functions are service-only; application activation is separately gated.
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS shipping_debt_recovered_cents bigint NOT NULL DEFAULT 0;
CREATE TABLE public.seller_shipping_debts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), seller_id uuid NOT NULL, shipment_key text UNIQUE NOT NULL,
 origin_order_id uuid NOT NULL REFERENCES orders(id), liability_cents bigint NOT NULL DEFAULT 0 CHECK(liability_cents>=0),
 recovered_cents bigint NOT NULL DEFAULT 0 CHECK(recovered_cents>=0 AND recovered_cents<=liability_cents),
 outstanding_cents bigint NOT NULL DEFAULT 0 CHECK(outstanding_cents=liability_cents-recovered_cents),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.seller_shipping_debts TO authenticated;
GRANT ALL ON public.seller_shipping_debts TO service_role;
ALTER TABLE public.seller_shipping_debts ENABLE ROW LEVEL SECURITY;
CREATE POLICY shipping_debt_owner_read ON public.seller_shipping_debts FOR SELECT TO authenticated USING(seller_id=auth.uid());
CREATE TABLE public.seller_shipping_recovery_allocations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), debt_id uuid NOT NULL REFERENCES seller_shipping_debts(id),
 seller_id uuid NOT NULL, order_id uuid NOT NULL REFERENCES orders(id),
 amount_cents bigint NOT NULL CHECK(amount_cents>0), reversed_cents bigint NOT NULL DEFAULT 0 CHECK(reversed_cents>=0 AND reversed_cents<=amount_cents),
 event_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.seller_shipping_recovery_allocations TO authenticated;
GRANT ALL ON public.seller_shipping_recovery_allocations TO service_role;
ALTER TABLE public.seller_shipping_recovery_allocations ENABLE ROW LEVEL SECURITY;
CREATE POLICY shipping_recovery_owner_read ON public.seller_shipping_recovery_allocations FOR SELECT TO authenticated USING(seller_id=auth.uid());
CREATE TABLE public.seller_shipping_debt_events (
 event_key text PRIMARY KEY, seller_id uuid NOT NULL, debt_id uuid REFERENCES seller_shipping_debts(id),
 kind text NOT NULL, amount_cents bigint NOT NULL CHECK(amount_cents>=0), remaining_cents bigint NOT NULL CHECK(remaining_cents>=0),
 order_id uuid REFERENCES orders(id), created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.seller_shipping_debt_events TO authenticated;
GRANT SELECT,INSERT ON public.seller_shipping_debt_events TO service_role;
ALTER TABLE public.seller_shipping_debt_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY shipping_event_owner_read ON public.seller_shipping_debt_events FOR SELECT TO authenticated USING(seller_id=auth.uid());
CREATE INDEX shipping_debt_open_idx ON seller_shipping_debts(seller_id,created_at) WHERE outstanding_cents>0;
CREATE INDEX shipping_allocation_debt_idx ON seller_shipping_recovery_allocations(debt_id);
CREATE FUNCTION public.shipping_debt_audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Shipping debt audit is append-only'; END $$;
CREATE TRIGGER shipping_debt_audit_append_only BEFORE UPDATE OR DELETE ON seller_shipping_debt_events FOR EACH ROW EXECUTE FUNCTION shipping_debt_audit_immutable();
CREATE FUNCTION public.shipping_debt_order_guard() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF current_user NOT IN('postgres','supabase_admin','service_role') AND ((TG_OP='INSERT' AND NEW.shipping_debt_recovered_cents<>0) OR (TG_OP='UPDATE' AND NEW.shipping_debt_recovered_cents IS DISTINCT FROM OLD.shipping_debt_recovered_cents)) THEN RAISE EXCEPTION 'Shipping recovery is service-only'; END IF;
 IF NEW.shipping_debt_recovered_cents<0 THEN RAISE EXCEPTION 'Invalid shipping recovery'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER shipping_debt_order_guard BEFORE INSERT OR UPDATE OF shipping_debt_recovered_cents ON orders FOR EACH ROW EXECUTE FUNCTION shipping_debt_order_guard();

CREATE FUNCTION public.shipping_debt_audit(_key text,_seller uuid,_debt uuid,_kind text,_amount bigint,_remaining bigint,_order uuid DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 INSERT INTO seller_shipping_debt_events(event_key,seller_id,debt_id,kind,amount_cents,remaining_cents,order_id)
 VALUES(_key,_seller,_debt,_kind,_amount,_remaining,_order) ON CONFLICT(event_key) DO NOTHING;
 IF FOUND AND _kind<>'recovery_batch' THEN
  INSERT INTO notifications(id,user_id,type,body,link)
  VALUES(md5('shipping-debt-notice:'||_key)::uuid,_seller,'shipping_adjustment',
   format('Shipping %s: $%s. Shipping balance owed: $%s.',replace(_kind,'_',' '),to_char(_amount::numeric/100,'FM999999990.00'),to_char(_remaining::numeric/100,'FM999999990.00')),'/payouts')
  ON CONFLICT(id) DO NOTHING;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.shipping_debt_audit(text,uuid,uuid,text,bigint,bigint,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.shipping_debt_audit(text,uuid,uuid,text,bigint,bigint,uuid) TO service_role;

CREATE FUNCTION public.refresh_shipping_debt(_order uuid,_event_key text,_kind text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o orders; d seller_shipping_debts; liability bigint; release bigint; part bigint; a seller_shipping_recovery_allocations;
BEGIN
 SELECT * INTO STRICT o FROM orders WHERE id=_order;
 -- A single lock order for label/refund/recovery/payout operations prevents races.
 PERFORM id FROM profiles WHERE id=o.seller_id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended(shipping_label_review_key(o),0));
 liability:=shipping_label_review_liability(_order);
 INSERT INTO seller_shipping_debts(seller_id,shipment_key,origin_order_id) VALUES(o.seller_id,shipping_label_review_key(o),o.id)
 ON CONFLICT(shipment_key) DO NOTHING;
 SELECT * INTO STRICT d FROM seller_shipping_debts WHERE shipment_key=shipping_label_review_key(o) FOR UPDATE;
 IF EXISTS(SELECT 1 FROM seller_shipping_debt_events WHERE event_key=_event_key) THEN RETURN d.outstanding_cents; END IF;
 release:=GREATEST(0,d.recovered_cents-liability);
 IF release>0 THEN
  FOR a IN SELECT * FROM seller_shipping_recovery_allocations WHERE debt_id=d.id AND amount_cents>reversed_cents ORDER BY created_at DESC,id FOR UPDATE LOOP
   EXIT WHEN release<=0; part:=LEAST(release,a.amount_cents-a.reversed_cents);
   UPDATE orders SET shipping_debt_recovered_cents=shipping_debt_recovered_cents-part WHERE id=a.order_id;
   UPDATE seller_shipping_recovery_allocations SET reversed_cents=reversed_cents+part WHERE id=a.id;
   d.recovered_cents:=d.recovered_cents-part; release:=release-part;
  END LOOP;
  IF release<>0 THEN RAISE EXCEPTION 'Shipping refund allocations do not reconcile'; END IF;
 END IF;
 UPDATE seller_shipping_debts SET liability_cents=liability,recovered_cents=d.recovered_cents,
  outstanding_cents=liability-d.recovered_cents,updated_at=now() WHERE id=d.id;
 PERFORM shipping_debt_audit(_event_key,o.seller_id,d.id,_kind,abs(liability-d.liability_cents),liability-d.recovered_cents,o.id);
 RETURN liability-d.recovered_cents;
END $$;
REVOKE ALL ON FUNCTION public.refresh_shipping_debt(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_shipping_debt(uuid,text,text) TO service_role;

-- Replace review recording with an atomic obligation update; never alter gross commission/payout values.
CREATE OR REPLACE FUNCTION public.record_label_purchase(_order_id uuid,_label_cost_cents bigint,_carrier text,_transaction_id text,_currency text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o orders; old shipping_label_cost_events; key text;
BEGIN
 IF _currency IS DISTINCT FROM 'USD' OR _label_cost_cents IS NULL OR _label_cost_cents<=0 OR NULLIF(trim(_transaction_id),'') IS NULL THEN RAISE EXCEPTION 'Invalid purchased label'; END IF;
 SELECT * INTO STRICT o FROM orders WHERE id=_order_id;
 IF o.payment_status IS DISTINCT FROM 'paid' OR COALESCE(o.is_giveaway,false) THEN RAISE EXCEPTION 'Not a paid commerce shipment'; END IF;
 PERFORM id FROM profiles WHERE id=o.seller_id FOR UPDATE;
 key:=shipping_label_review_key(o);
 IF EXISTS(SELECT 1 FROM shipping_label_cost_events WHERE order_id=o.id AND shipment_key<>key) THEN RAISE EXCEPTION 'Paid checkout group changed; shipping reconciliation required'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(key,0));
 INSERT INTO shipping_label_cost_events(transaction_id,order_id,seller_id,shipment_key,cost_cents,currency,carrier)
 VALUES(_transaction_id,o.id,o.seller_id,key,_label_cost_cents,_currency,_carrier) ON CONFLICT(transaction_id) DO NOTHING;
 SELECT * INTO STRICT old FROM shipping_label_cost_events WHERE transaction_id=_transaction_id;
 IF old.order_id<>o.id OR old.cost_cents<>_label_cost_cents OR old.currency<>_currency OR old.shipment_key<>key THEN RAISE EXCEPTION 'Conflicting carrier transaction replay'; END IF;
 RETURN refresh_shipping_debt(o.id,'label:'||_transaction_id,'shortfall_recorded');
END $$;
CREATE OR REPLACE FUNCTION public.record_label_refund(_transaction_id text,_refund_id text,_refund_cents bigint,_status text)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE old shipping_label_cost_events;
BEGIN
 SELECT * INTO STRICT old FROM shipping_label_cost_events WHERE transaction_id=_transaction_id;
 PERFORM id FROM profiles WHERE id=old.seller_id FOR UPDATE;
 PERFORM pg_advisory_xact_lock(hashtextextended(old.shipment_key,0));
 SELECT * INTO STRICT old FROM shipping_label_cost_events WHERE transaction_id=_transaction_id FOR UPDATE;
 IF _status IS DISTINCT FROM 'SUCCESS' THEN
  IF _status IN('QUEUED','PENDING') AND NULLIF(trim(_refund_id),'') IS NOT NULL THEN UPDATE shipping_label_cost_events SET requested_refund_id=_refund_id WHERE transaction_id=_transaction_id; END IF;
  RETURN (SELECT outstanding_cents FROM seller_shipping_debts WHERE shipment_key=old.shipment_key);
 END IF;
 IF NULLIF(trim(_refund_id),'') IS NULL OR _refund_cents IS NULL OR _refund_cents<0 OR _refund_cents>old.cost_cents THEN RAISE EXCEPTION 'Invalid confirmed refund'; END IF;
 IF old.refund_id IS NOT NULL AND (old.refund_id<>_refund_id OR old.confirmed_refund_cents<>_refund_cents) THEN RAISE EXCEPTION 'Conflicting refund replay'; END IF;
 UPDATE shipping_label_cost_events SET refund_id=_refund_id,confirmed_refund_cents=_refund_cents WHERE transaction_id=_transaction_id;
 RETURN refresh_shipping_debt(old.order_id,'refund:'||_refund_id,'confirmed_label_refund');
END $$;

CREATE FUNCTION public.recover_seller_shipping_debt(_seller uuid,_event_key text) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE d seller_shipping_debts; o orders; available bigint; part bigint; total bigint:=0;
BEGIN
 IF NULLIF(trim(_event_key),'') IS NULL THEN RAISE EXCEPTION 'Recovery event required'; END IF;
 PERFORM id FROM profiles WHERE id=_seller FOR UPDATE;
 IF EXISTS(SELECT 1 FROM seller_shipping_debt_events WHERE event_key=_event_key) THEN
  IF NOT EXISTS(SELECT 1 FROM seller_shipping_debt_events WHERE event_key=_event_key AND seller_id=_seller AND kind='recovery_batch') THEN RAISE EXCEPTION 'Recovery event belongs to another operation'; END IF;
  RETURN 0;
 END IF;
 -- Conservative: no recovery while ANY active hold, lock or in-flight withdrawal exists.
 IF EXISTS(SELECT 1 FROM account_holds WHERE user_id=_seller AND status='active') OR
    EXISTS(SELECT 1 FROM payout_locks WHERE user_id=_seller AND released_at IS NULL) OR
    EXISTS(SELECT 1 FROM payout_requests WHERE user_id=_seller AND status IN('requested','processing')) OR
    EXISTS(SELECT 1 FROM seller_trust WHERE user_id=_seller AND frozen) THEN
   PERFORM shipping_debt_audit(_event_key,_seller,NULL,'recovery_batch',0,0); RETURN 0;
 END IF;
 FOR d IN SELECT * FROM seller_shipping_debts WHERE seller_id=_seller AND outstanding_cents>0 ORDER BY created_at,id FOR UPDATE LOOP
  FOR o IN SELECT * FROM orders WHERE seller_id=_seller AND payment_status='paid' AND COALESCE(refunded_amount,0)=0
    AND carrier_delivered_at IS NOT NULL AND payout_eligible_at<=now() AND payout_paid_at IS NULL AND order_payout_block_reason(id) IS NULL
    ORDER BY payout_eligible_at,id FOR UPDATE LOOP
   EXIT WHEN d.outstanding_cents<=0;
   available:=GREATEST(0,floor(COALESCE(o.seller_payout_amount,0)*seller_release_pct(_seller))-COALESCE(o.payout_paid_amount_cents,0)-o.shipping_debt_recovered_cents)::bigint;
   part:=LEAST(available,d.outstanding_cents); CONTINUE WHEN part<=0;
   UPDATE orders SET shipping_debt_recovered_cents=shipping_debt_recovered_cents+part WHERE id=o.id;
   INSERT INTO seller_shipping_recovery_allocations(debt_id,seller_id,order_id,amount_cents,event_key) VALUES(d.id,_seller,o.id,part,_event_key);
   d.outstanding_cents:=d.outstanding_cents-part; d.recovered_cents:=d.recovered_cents+part; total:=total+part;
   UPDATE seller_shipping_debts SET recovered_cents=d.recovered_cents,outstanding_cents=d.outstanding_cents,updated_at=now() WHERE id=d.id;
   PERFORM shipping_debt_audit(_event_key||':'||d.id||':'||o.id,_seller,d.id,'earnings_recovered',part,d.outstanding_cents,o.id);
  END LOOP;
 END LOOP;
 PERFORM shipping_debt_audit(_event_key,_seller,NULL,'recovery_batch',total,0); RETURN total;
END $$;
REVOKE ALL ON FUNCTION public.recover_seller_shipping_debt(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.recover_seller_shipping_debt(uuid,text) TO service_role;

-- Lock payout requests on the same seller row, so newly reserved funds cannot race a recovery.
CREATE FUNCTION public.shipping_debt_payout_lock() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 PERFORM id FROM profiles WHERE id=NEW.user_id FOR UPDATE; RETURN NEW; END $$;
CREATE TRIGGER shipping_debt_payout_lock BEFORE INSERT OR UPDATE OF status ON payout_requests FOR EACH ROW EXECUTE FUNCTION shipping_debt_payout_lock();
