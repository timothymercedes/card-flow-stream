ALTER TABLE public.trades
  ADD COLUMN IF NOT EXISTS from_carrier_status text,
  ADD COLUMN IF NOT EXISTS from_carrier_delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS from_label_url text,
  ADD COLUMN IF NOT EXISTS from_label_transaction_id text,
  ADD COLUMN IF NOT EXISTS to_carrier_status text,
  ADD COLUMN IF NOT EXISTS to_carrier_delivered_at timestamptz,
  ADD COLUMN IF NOT EXISTS to_label_url text,
  ADD COLUMN IF NOT EXISTS to_label_transaction_id text;

CREATE OR REPLACE FUNCTION public.record_trade_shipment_status(_trade_id uuid, _side text, _tracking text, _status text, _raw jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.trades%ROWTYPE;
BEGIN
  SELECT * INTO t FROM public.trades WHERE id = _trade_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF _side = 'from' THEN
    IF _tracking IS NOT NULL AND t.from_tracking IS DISTINCT FROM _tracking THEN RETURN; END IF;
    IF t.from_carrier_delivered_at IS NOT NULL THEN RETURN; END IF;
    UPDATE public.trades SET from_carrier_status = _status,
      from_carrier_delivered_at = CASE WHEN _status = 'DELIVERED' THEN now() ELSE NULL END
    WHERE id = _trade_id;
  ELSIF _side = 'to' THEN
    IF _tracking IS NOT NULL AND t.to_tracking IS DISTINCT FROM _tracking THEN RETURN; END IF;
    IF t.to_carrier_delivered_at IS NOT NULL THEN RETURN; END IF;
    UPDATE public.trades SET to_carrier_status = _status,
      to_carrier_delivered_at = CASE WHEN _status = 'DELIVERED' THEN now() ELSE NULL END
    WHERE id = _trade_id;
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.record_trade_shipment_status(uuid,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_trade_shipment_status(uuid,text,text,text,jsonb) TO service_role;