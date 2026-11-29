-- Faithful structural model of the ACTUAL Main schema surfaces touched by the
-- dispute migration. Generated from read-only catalog queries on 2026-11-29.
-- Contains NO customer data. Objects outside the dispute surface are stubbed and
-- listed in README-main-fresh.md.
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
-- Supabase API context: PostgREST logs in as authenticator (NOINHERIT) and switches role per request
CREATE ROLE authenticator LOGIN NOINHERIT; GRANT anon, authenticated, service_role TO authenticator;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.role',true),'') $$;
CREATE TYPE public.app_role AS ENUM ('admin','moderator','user','owner','support');
CREATE TYPE public.dispute_lifecycle AS ENUM ('opened','evidence_pending','under_review','escalated','resolved_refund','resolved_rebook','resolved_partial','rejected','closed');
CREATE TYPE public.shipping_status AS ENUM ('pending_shipment','label_created','shipped','in_transit','delivered','delivery_failed','returned','lost_package');
CREATE TYPE public.card_condition AS ENUM ('NM','LP','MP','Damaged');
CREATE TYPE public.insurance_status AS ENUM ('none','requested','active','claim_pending','claim_approved','claim_denied','reimbursed');
CREATE TYPE public.insurance_payer AS ENUM ('buyer','seller');
CREATE TYPE public.audit_event_type AS ENUM ('payment_failed','payment_declined','chargeback','refund_requested','refund_issued','order_cancelled','not_delivered_claim','report_filed','suspicious_activity','bidding_abuse','warning_issued','restriction_applied','restriction_cleared','ban_applied','shipping_issue','policy_violation','store_name_changed','username_changed','verification_status_changed','payout_issue','admin_note','admin_action','dispute_opened','dispute_status_changed','dispute_escalated','dispute_resolved','evidence_uploaded','evidence_reviewed');
CREATE TYPE public.audit_severity AS ENUM ('info','low','medium','high','critical');
CREATE TABLE public.profiles(id uuid PRIMARY KEY, username text); -- real table has 87 columns; only id is referenced
CREATE TABLE public.user_roles(id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid NOT NULL, role public.app_role NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(user_id,role));
-- stub: captures calls to the real log_account_event (same signature)
CREATE TABLE public._stub_account_events(id bigserial PRIMARY KEY, event_type public.audit_event_type, dispute_id uuid);
CREATE FUNCTION public.log_account_event(_subject_user_id uuid, _event_type public.audit_event_type, _summary text, _severity public.audit_severity DEFAULT 'info', _details jsonb DEFAULT '{}', _actor_user_id uuid DEFAULT NULL, _order_id uuid DEFAULT NULL, _stream_id uuid DEFAULT NULL, _payment_intent_id text DEFAULT NULL, _dispute_id uuid DEFAULT NULL, _payout_id uuid DEFAULT NULL, _report_id uuid DEFAULT NULL, _evidence_id uuid DEFAULT NULL) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN INSERT INTO public._stub_account_events(event_type,dispute_id) VALUES (_event_type,_dispute_id); RETURN gen_random_uuid(); END $$;
CREATE FUNCTION public.lock_order_funds(uuid,text,text) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.release_order_funds(uuid,text DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION public.recalc_seller_trust(uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE TABLE storage.buckets(id text PRIMARY KEY, name text, public boolean DEFAULT false);
INSERT INTO storage.buckets VALUES ('dispute-evidence','dispute-evidence',false);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text, owner uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), last_accessed_at timestamptz, metadata jsonb, path_tokens text[], version text, owner_id text, user_metadata jsonb, archived_at timestamptz, is_delete_marker boolean, is_versioned boolean);
CREATE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT (string_to_array(name,'/'))[1:array_length(string_to_array(name,'/'),1)-1] $$;
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.orders(
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  listing_id uuid,
  buyer_id uuid NOT NULL,
  seller_id uuid NOT NULL,
  title text NOT NULL,
  amount numeric NOT NULL,
  ship_name text NOT NULL,
  ship_address text NOT NULL,
  ship_city text NOT NULL,
  ship_state text,
  ship_zip text NOT NULL,
  ship_country text NOT NULL DEFAULT 'US'::text,
  status text NOT NULL DEFAULT 'pending'::text,
  tracking_number text,
  carrier text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  shipped_at timestamp with time zone,
  delivered_at timestamp with time zone,
  item_image_url text,
  stream_id uuid,
  description text,
  commission_rate numeric NOT NULL DEFAULT 0.05,
  condition card_condition,
  order_group_id uuid,
  payment_status text NOT NULL DEFAULT 'awaiting_payment'::text,
  tracking_url text,
  paid_at timestamp with time zone,
  seller_stripe_account_id text,
  commission_amount numeric,
  seller_payout_amount numeric,
  quantity integer NOT NULL DEFAULT 1,
  payment_failure_count integer NOT NULL DEFAULT 0,
  payment_failed_at timestamp with time zone,
  payment_retry_deadline timestamp with time zone,
  stripe_payment_intent_id text,
  stripe_charge_id text,
  refunded_amount numeric,
  refunded_at timestamp with time zone,
  idempotency_key text,
  auction_number integer,
  shipment_verified_at timestamp with time zone,
  shipment_verification_code text,
  shipping_due_at timestamp with time zone,
  is_late_shipment boolean NOT NULL DEFAULT false,
  last_ship_reminder_at timestamp with time zone,
  ship_reminder_count integer NOT NULL DEFAULT 0,
  payout_held boolean NOT NULL DEFAULT false,
  label_url text,
  is_giveaway boolean NOT NULL DEFAULT false,
  prep_status text NOT NULL DEFAULT 'label_pending'::text,
  packed_at timestamp with time zone,
  ready_at timestamp with time zone,
  dropoff_scanned_at timestamp with time zone,
  shipping_amount numeric NOT NULL DEFAULT 0,
  fee_index integer,
  fee_absorbed_by text,
  platform_fee_cents integer,
  processing_fee_cents integer,
  buyer_processing_fee_cents integer,
  seller_processing_fee_cents integer,
  fee_split_mode text,
  tax_cents integer NOT NULL DEFAULT 0,
  taxable_subtotal_cents integer NOT NULL DEFAULT 0,
  tax_rate_bps integer NOT NULL DEFAULT 0,
  tax_jurisdiction text,
  tax_provider text,
  tax_country text,
  tax_state text,
  final_charged_total_cents integer NOT NULL DEFAULT 0,
  refunded_tax_cents integer NOT NULL DEFAULT 0,
  tax_reconciliation_status text NOT NULL DEFAULT 'pending'::text,
  tax_reconciliation_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  order_number text,
  label_cost_cents bigint,
  shipping_margin_cents bigint,
  shipping_status shipping_status NOT NULL DEFAULT 'pending_shipment'::shipping_status,
  label_purchased_at timestamp with time zone,
  first_scan_at timestamp with time zone,
  payout_eligible_at timestamp with time zone,
  lost_marked_at timestamp with time zone,
  payout_paid_at timestamp with time zone,
  payout_paid_amount_cents integer,
  insurance_status insurance_status NOT NULL DEFAULT 'none'::insurance_status,
  insurance_provider text,
  insurance_coverage_cents integer NOT NULL DEFAULT 0,
  insurance_fee_cents integer NOT NULL DEFAULT 0,
  insurance_paid_by insurance_payer,
  insurance_purchased_at timestamp with time zone,
  insurance_provider_ref text,
  insurance_added_post_purchase boolean NOT NULL DEFAULT false,
  PRIMARY KEY(id));
CREATE TABLE public.disputes(
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  order_id uuid,
  stream_id uuid,
  reporter_id uuid NOT NULL,
  reporter_username text NOT NULL,
  reported_user_id uuid,
  reason text NOT NULL,
  description text NOT NULL,
  evidence_urls text[],
  status text NOT NULL DEFAULT 'open'::text,
  resolution_note text,
  resolved_by uuid,
  resolved_at timestamp with time zone,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  messages jsonb NOT NULL DEFAULT '[]'::jsonb,
  stripe_dispute_id text,
  stripe_charge_id text,
  amount_cents integer,
  lifecycle_status dispute_lifecycle NOT NULL DEFAULT 'opened'::dispute_lifecycle,
  rebook_order_id uuid,
  original_payout_id uuid,
  refund_payment_intent_id text,
  reconciled_at timestamp with time zone,
  reconciliation_notes text,
  escalated_at timestamp with time zone,
  escalated_by uuid,
  PRIMARY KEY(id),
  CONSTRAINT disputes_rebook_order_id_fkey FOREIGN KEY (rebook_order_id) REFERENCES public.orders(id) ON DELETE SET NULL);
CREATE INDEX idx_disputes_status ON public.disputes USING btree (status, created_at DESC);
CREATE UNIQUE INDEX uq_disputes_stripe_dispute_id ON public.disputes USING btree (stripe_dispute_id) WHERE (stripe_dispute_id IS NOT NULL);
CREATE INDEX idx_disputes_lifecycle ON public.disputes USING btree (lifecycle_status, created_at DESC);
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$function$

;
CREATE OR REPLACE FUNCTION public.track_dispute_audit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.log_account_event(
      COALESCE(NEW.reported_user_id, NEW.reporter_id),
      'dispute_opened',
      'Dispute opened: ' || NEW.reason,
      'high',
      jsonb_build_object('reason', NEW.reason, 'status', NEW.status),
      NEW.reporter_id,
      NEW.order_id, NEW.stream_id, NULL, NEW.id
    );
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.lifecycle_status IS DISTINCT FROM OLD.lifecycle_status THEN
      PERFORM public.log_account_event(
        COALESCE(NEW.reported_user_id, NEW.reporter_id),
        CASE
          WHEN NEW.lifecycle_status IN ('resolved_refund','resolved_rebook','resolved_partial') THEN 'dispute_resolved'
          WHEN NEW.lifecycle_status = 'escalated' THEN 'dispute_escalated'
          ELSE 'dispute_status_changed'
        END,
        'Dispute lifecycle: ' || OLD.lifecycle_status || ' → ' || NEW.lifecycle_status,
        CASE WHEN NEW.lifecycle_status = 'escalated' THEN 'high' ELSE 'medium' END,
        jsonb_build_object('old', OLD.lifecycle_status, 'new', NEW.lifecycle_status),
        auth.uid(), NEW.order_id, NEW.stream_id, NULL, NEW.id
      );
    END IF;
  END IF;
  RETURN NEW;
END $function$

;
CREATE OR REPLACE FUNCTION public.append_dispute_message(_dispute_id uuid, _body text, _username text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  d record;
  is_admin boolean;
  role_label text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF _body IS NULL OR length(btrim(_body)) = 0 THEN
    RAISE EXCEPTION 'Message body required';
  END IF;
  IF length(_body) > 2000 THEN
    RAISE EXCEPTION 'Message too long';
  END IF;

  SELECT * INTO d FROM public.disputes WHERE id = _dispute_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dispute not found'; END IF;

  is_admin := public.has_role(auth.uid(), 'admin'::app_role)
           OR public.has_role(auth.uid(), 'owner'::app_role);

  IF NOT (is_admin OR auth.uid() = d.reporter_id OR auth.uid() = d.reported_user_id) THEN
    RAISE EXCEPTION 'Not allowed';
  END IF;

  IF is_admin THEN role_label := 'admin';
  ELSIF auth.uid() = d.reporter_id THEN role_label := 'reporter';
  ELSE role_label := 'reported';
  END IF;

  UPDATE public.disputes
  SET messages = COALESCE(messages, '[]'::jsonb) || jsonb_build_array(
        jsonb_build_object(
          'user_id', auth.uid(),
          'username', COALESCE(_username, 'user'),
          'role', role_label,
          'body', btrim(_body),
          'at', now()
        )
      ),
      updated_at = now()
  WHERE id = _dispute_id;
END;
$function$

;
CREATE OR REPLACE FUNCTION public.orders_restrict_client_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _role text := auth.role();
  _is_admin boolean;
BEGIN
  -- Trusted backend check: service_role key or direct database connection
  IF (_role = 'service_role' AND _uid IS NULL)
     OR session_user IN ('postgres', 'supabase_admin')
  THEN
    RETURN NEW;
  END IF;

  -- Block unauthenticated callers
  IF _uid IS NULL OR _role = 'anon' OR _role IS NULL THEN
    RAISE EXCEPTION 'Authentication required to update orders';
  END IF;

  -- Identity, financial totals, and Stripe accounting fields are immutable for ALL client sessions (including admin/owner)
  IF NEW.id <> OLD.id
     OR NEW.buyer_id <> OLD.buyer_id
     OR NEW.seller_id <> OLD.seller_id
     OR NEW.listing_id IS DISTINCT FROM OLD.listing_id
     OR NEW.amount <> OLD.amount
     OR NEW.shipping_amount <> OLD.shipping_amount
     OR NEW.quantity <> OLD.quantity
     OR NEW.commission_rate <> OLD.commission_rate
     OR NEW.commission_amount IS DISTINCT FROM OLD.commission_amount
     OR NEW.seller_payout_amount IS DISTINCT FROM OLD.seller_payout_amount
     OR NEW.seller_stripe_account_id IS DISTINCT FROM OLD.seller_stripe_account_id
     OR NEW.stripe_payment_intent_id IS DISTINCT FROM OLD.stripe_payment_intent_id
     OR NEW.stripe_charge_id IS DISTINCT FROM OLD.stripe_charge_id
     OR NEW.tax_cents IS DISTINCT FROM OLD.tax_cents
     OR NEW.final_charged_total_cents IS DISTINCT FROM OLD.final_charged_total_cents
     OR NEW.order_group_id IS DISTINCT FROM OLD.order_group_id
     OR NEW.created_at <> OLD.created_at
  THEN
    RAISE EXCEPTION 'Financial and identity fields cannot be modified';
  END IF;

  _is_admin := public.has_role(_uid, 'admin') OR public.has_role(_uid, 'owner');
  IF _is_admin THEN
    -- Admin clients cannot mark an unpaid order as paid or fabricate payment timestamps
    IF NEW.payment_status = 'paid' AND OLD.payment_status <> 'paid' THEN
      RAISE EXCEPTION 'Admin client cannot mark order paid directly; payment must be confirmed by Stripe';
    END IF;
    IF NEW.paid_at IS DISTINCT FROM OLD.paid_at AND OLD.paid_at IS NULL THEN
      RAISE EXCEPTION 'paid_at timestamp cannot be set by client';
    END IF;
    -- Legitimate administrative workflows (refunds, cancellations, fulfillment notes, stream detachment) are permitted
    RETURN NEW;
  END IF;

  -- Additional immutable fields for non-admin clients (buyers and sellers)
  IF NEW.stream_id IS DISTINCT FROM OLD.stream_id
     OR NEW.payment_status <> OLD.payment_status
     OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
     OR NEW.title <> OLD.title
  THEN
    RAISE EXCEPTION 'This field cannot be modified';
  END IF;

  IF _uid = OLD.buyer_id THEN
    -- Buyers may only edit shipping address fields, and only before payment
    IF OLD.payment_status <> 'awaiting_payment' THEN
      IF NEW.ship_name IS DISTINCT FROM OLD.ship_name
         OR NEW.ship_address IS DISTINCT FROM OLD.ship_address
         OR NEW.ship_city IS DISTINCT FROM OLD.ship_city
         OR NEW.ship_state IS DISTINCT FROM OLD.ship_state
         OR NEW.ship_zip IS DISTINCT FROM OLD.ship_zip
         OR NEW.ship_country IS DISTINCT FROM OLD.ship_country
      THEN
        RAISE EXCEPTION 'Shipping address is locked once the order is paid';
      END IF;
    END IF;

    -- Buyers cannot touch fulfillment fields
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.tracking_number IS DISTINCT FROM OLD.tracking_number
       OR NEW.tracking_url IS DISTINCT FROM OLD.tracking_url
       OR NEW.carrier IS DISTINCT FROM OLD.carrier
       OR NEW.shipped_at IS DISTINCT FROM OLD.shipped_at
       OR NEW.delivered_at IS DISTINCT FROM OLD.delivered_at
       OR NEW.condition IS DISTINCT FROM OLD.condition
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.item_image_url IS DISTINCT FROM OLD.item_image_url
    THEN
      RAISE EXCEPTION 'Buyers cannot modify fulfillment fields';
    END IF;
  ELSIF _uid = OLD.seller_id THEN
    -- Sellers may only edit fulfillment-related fields
    IF NEW.ship_name IS DISTINCT FROM OLD.ship_name
       OR NEW.ship_address IS DISTINCT FROM OLD.ship_address
       OR NEW.ship_city IS DISTINCT FROM OLD.ship_city
       OR NEW.ship_state IS DISTINCT FROM OLD.ship_state
       OR NEW.ship_zip IS DISTINCT FROM OLD.ship_zip
       OR NEW.ship_country IS DISTINCT FROM OLD.ship_country
    THEN
      RAISE EXCEPTION 'Sellers cannot modify the buyer''s shipping address';
    END IF;

    IF NEW.status NOT IN ('pending', 'shipped', 'delivered', 'cancelled', 'refunded', 'disputed') THEN
      RAISE EXCEPTION 'Invalid order status';
    END IF;
  ELSE
    RAISE EXCEPTION 'Not authorized to update this order';
  END IF;

  RETURN NEW;
END;
$function$

;
CREATE OR REPLACE FUNCTION public.orders_protect_payouts()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Lock if delivery still unconfirmed past shipping_due_at
  IF NEW.payment_status = 'paid' AND NEW.status = 'pending' AND NEW.shipping_due_at IS NOT NULL
     AND NEW.shipping_due_at < now() THEN
    PERFORM public.lock_order_funds(NEW.id, 'delivery_unconfirmed', 'past shipping due');
  END IF;

  -- Refund => lock until reconciled, recalc trust
  IF (TG_OP = 'UPDATE') AND COALESCE(OLD.refunded_amount,0) = 0 AND COALESCE(NEW.refunded_amount,0) > 0 THEN
    PERFORM public.lock_order_funds(NEW.id, 'refund_pending', 'refund issued');
    PERFORM public.recalc_seller_trust(NEW.seller_id);
  END IF;

  -- Delivered => release any delivery_unconfirmed locks + recalc
  IF (TG_OP = 'UPDATE') AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'delivered' THEN
    PERFORM public.release_order_funds(NEW.id, 'delivery_unconfirmed');
    PERFORM public.recalc_seller_trust(NEW.seller_id);
  END IF;

  -- Cancelled => release locks + recalc
  IF (TG_OP = 'UPDATE') AND OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'cancelled' THEN
    PERFORM public.release_order_funds(NEW.id);
    PERFORM public.recalc_seller_trust(NEW.seller_id);
  END IF;

  RETURN NEW;
END $function$

;
CREATE TRIGGER trg_disputes_audit AFTER INSERT OR UPDATE ON public.disputes FOR EACH ROW EXECUTE FUNCTION public.track_dispute_audit();
CREATE TRIGGER trg_orders_restrict_client_update BEFORE UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_restrict_client_update();
CREATE TRIGGER trg_orders_protect_payouts AFTER UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_protect_payouts();
ALTER TABLE public.disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY orders_participants_select ON public.orders FOR SELECT TO authenticated USING (auth.uid() IN (buyer_id,seller_id)); -- simplified stand-in
CREATE POLICY "Dispute evidence read participants" ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated USING (((bucket_id = 'dispute-evidence'::text) AND (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'moderator'::app_role) OR ((auth.uid())::text = (storage.foldername(name))[1]) OR (EXISTS ( SELECT 1
   FROM disputes d
  WHERE (((d.id)::text = (storage.foldername(objects.name))[2]) AND ((d.reporter_id = auth.uid()) OR (d.reported_user_id = auth.uid()))))))));
CREATE POLICY "Dispute evidence upload own" ON storage.objects AS PERMISSIVE FOR INSERT TO public WITH CHECK (((bucket_id = 'dispute-evidence'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])));
CREATE POLICY "Admins update disputes" ON public.disputes AS PERMISSIVE FOR UPDATE TO public USING (has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Auth users file disputes" ON public.disputes AS PERMISSIVE FOR INSERT TO public WITH CHECK ((auth.uid() = reporter_id));
CREATE POLICY "Reporter views own disputes" ON public.disputes AS PERMISSIVE FOR SELECT TO public USING (((auth.uid() = reporter_id) OR (auth.uid() = reported_user_id) OR has_role(auth.uid(), 'admin'::app_role)));
GRANT USAGE ON SCHEMA public, auth, storage TO anon, authenticated, service_role;
-- Actual Main privileges: anon/authenticated/service_role hold full table privileges on disputes and orders
GRANT ALL ON public.disputes, public.orders TO anon, authenticated, service_role;
GRANT SELECT ON public.profiles, public.user_roles TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT SELECT, INSERT ON storage.objects TO authenticated;
