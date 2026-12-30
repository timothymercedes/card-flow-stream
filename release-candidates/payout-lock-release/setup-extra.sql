-- The live lock table, its read rules and practice locks. Throwaway database only.
CREATE TABLE public.payout_locks (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL, user_id uuid NOT NULL, amount_cents bigint NOT NULL DEFAULT 0,
  reason text NOT NULL CHECK (reason = ANY (ARRAY['dispute','refund_pending','fraud_review','delivery_unconfirmed','chargeback','admin_hold'])), created_at timestamptz NOT NULL DEFAULT now(), released_at timestamptz, notes text);
ALTER TABLE public.payout_locks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "staff view all locks" ON public.payout_locks FOR SELECT TO authenticated USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'owner') OR has_role(auth.uid(),'moderator') OR has_role(auth.uid(),'support'));
CREATE POLICY "users view own locks" ON public.payout_locks FOR SELECT TO authenticated USING (auth.uid() = user_id);
GRANT SELECT ON public.payout_locks TO authenticated;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS refunded_amount numeric;
-- 31 refunded in full (seller 2), 32 still paid and unrefunded (seller 2), 33 refunded, sold by administrator 3,
-- 34 refunded, bought by administrator 3, 35 charged back, 36 refunded and already released, 37 refunded, sold by the owner;
-- and one lock whose order is gone.
SELECT mk(31,1,2,'refunded','cancelled',NULL); SELECT mk(32,1,2,'paid','pending',now()+interval '2 days'); SELECT mk(33,1,3,'refunded','cancelled',NULL);
SELECT mk(34,3,2,'refunded','cancelled',NULL); SELECT mk(35,1,2,'chargeback','delivered',NULL); SELECT mk(36,1,2,'refunded','cancelled',NULL); SELECT mk(37,1,10,'refunded','cancelled',NULL);
UPDATE orders SET refunded_amount = 10 WHERE order_number IN ('TEST-31','TEST-33','TEST-34','TEST-36','TEST-37');
CREATE FUNCTION public.lk(_n int, _seller int, _reason text DEFAULT 'refund_pending') RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO payout_locks(id, order_id, user_id, amount_cents, reason, notes)
  VALUES (('00000000-0000-4000-8000-0000000009'||lpad(_n::text,2,'0'))::uuid, ('00000000-0000-4000-8000-0000000001'||lpad(_n::text,2,'0'))::uuid,
          ('00000000-0000-4000-8000-0000000000'||lpad(to_hex(_seller),2,'0'))::uuid, 3134, _reason, 'refund issued') RETURNING id $$;
SELECT lk(31,2); SELECT lk(32,2,'dispute'); SELECT lk(33,3); SELECT lk(34,2); SELECT lk(35,2,'chargeback'); SELECT lk(36,2); SELECT lk(37,10); SELECT lk(99,2);
UPDATE payout_locks SET released_at = now() - interval '1 day' WHERE order_id = '00000000-0000-4000-8000-000000000136';
CREATE FUNCTION public.lockopen(_n int) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$ SELECT released_at IS NULL FROM payout_locks WHERE id = ('00000000-0000-4000-8000-0000000009'||lpad(_n::text,2,'0'))::uuid $$;
