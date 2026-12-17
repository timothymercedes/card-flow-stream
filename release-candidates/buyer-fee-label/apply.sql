-- Owner-only name for the buyer's card processing line (Owner, Dec 17 2026). PREPARED, NOT APPLIED.
-- Adds one settings line, its history and two functions. Changes no fee, rate, order or existing table.
CREATE TABLE public.buyer_fee_label_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  label text NOT NULL DEFAULT 'card_processing' CHECK (label IN ('card_processing','buyer_platform_fee')),
  -- The preferred name can be switched on only with the Owner's record that Stripe and legal counsel approved it.
  compliance_confirmed_at timestamptz,
  compliance_note text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT buyer_fee_label_needs_compliance CHECK (label = 'card_processing' OR (compliance_confirmed_at IS NOT NULL AND length(btrim(coalesce(compliance_note,''))) >= 20))
);
CREATE TABLE public.buyer_fee_label_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  changed_by uuid NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  before jsonb NOT NULL,
  after jsonb NOT NULL
);
INSERT INTO public.buyer_fee_label_settings DEFAULT VALUES;

ALTER TABLE public.buyer_fee_label_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.buyer_fee_label_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.buyer_fee_label_settings, public.buyer_fee_label_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.buyer_fee_label_settings, public.buyer_fee_label_history TO authenticated;
GRANT ALL ON public.buyer_fee_label_settings, public.buyer_fee_label_history TO service_role;
CREATE POLICY buyer_fee_label_settings_owner_read ON public.buyer_fee_label_settings FOR SELECT TO authenticated USING ((select public.has_role((select auth.uid()), 'owner'::public.app_role)));
CREATE POLICY buyer_fee_label_history_owner_read ON public.buyer_fee_label_history FOR SELECT TO authenticated USING ((select public.has_role((select auth.uid()), 'owner'::public.app_role)));

-- Everyone may know which name to show; nothing else about the setting is exposed.
CREATE FUNCTION public.buyer_fee_label() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT label FROM public.buyer_fee_label_settings WHERE id), 'card_processing')
$$;
REVOKE ALL ON FUNCTION public.buyer_fee_label() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buyer_fee_label() TO anon, authenticated, service_role;

CREATE FUNCTION public.owner_set_buyer_fee_label(_label text, _compliance_note text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE old public.buyer_fee_label_settings; new public.buyer_fee_label_settings;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'owner'::public.app_role) THEN RAISE EXCEPTION 'Only the Owner can change the fee name'; END IF;
  IF _label NOT IN ('card_processing','buyer_platform_fee') THEN RAISE EXCEPTION 'Unknown fee name'; END IF;
  IF _label = 'buyer_platform_fee' AND length(btrim(coalesce(_compliance_note,''))) < 20 THEN RAISE EXCEPTION 'Record who confirmed compliance (Stripe and legal counsel) before using this name'; END IF;
  SELECT * INTO old FROM public.buyer_fee_label_settings WHERE id FOR UPDATE;
  UPDATE public.buyer_fee_label_settings SET label = _label,
    compliance_confirmed_at = CASE WHEN _label = 'buyer_platform_fee' THEN now() ELSE compliance_confirmed_at END,
    compliance_note = CASE WHEN _label = 'buyer_platform_fee' THEN btrim(_compliance_note) ELSE compliance_note END,
    updated_by = auth.uid(), updated_at = now() WHERE id RETURNING * INTO new;
  INSERT INTO public.buyer_fee_label_history(changed_by, before, after) VALUES (auth.uid(), to_jsonb(old), to_jsonb(new));
  RETURN new.label;
END $$;
REVOKE ALL ON FUNCTION public.owner_set_buyer_fee_label(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_buyer_fee_label(text, text) TO authenticated;
