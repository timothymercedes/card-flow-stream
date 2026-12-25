-- Seller return addresses and permanent shipment address records. Additive only: two new tables, no existing
-- table, function, policy or record is changed. Safe to run twice.

-- 1. A seller's saved return addresses. Browsers may only read their own; every write goes through the
--    server after the carrier has validated the address, so "validated" can never be claimed by a browser.
CREATE TABLE IF NOT EXISTS public.seller_return_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Return address' CHECK (char_length(label) BETWEEN 1 AND 60),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  street1 text NOT NULL CHECK (char_length(street1) BETWEEN 1 AND 200),
  street2 text CHECK (street2 IS NULL OR char_length(street2) <= 200),
  city text NOT NULL CHECK (char_length(city) BETWEEN 1 AND 100),
  state text NOT NULL CHECK (char_length(state) BETWEEN 1 AND 60),
  zip text NOT NULL CHECK (char_length(zip) BETWEEN 1 AND 20),
  country text NOT NULL DEFAULT 'US' CHECK (char_length(country) = 2),
  phone text CHECK (phone IS NULL OR char_length(phone) <= 30),
  is_default boolean NOT NULL DEFAULT false,
  validated_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS seller_return_addresses_one_default
  ON public.seller_return_addresses (user_id) WHERE is_default AND archived_at IS NULL;
CREATE INDEX IF NOT EXISTS seller_return_addresses_user ON public.seller_return_addresses (user_id) WHERE archived_at IS NULL;
ALTER TABLE public.seller_return_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.seller_return_addresses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.seller_return_addresses TO authenticated;
GRANT ALL ON public.seller_return_addresses TO service_role;
DROP POLICY IF EXISTS "Sellers read their own return addresses" ON public.seller_return_addresses;
CREATE POLICY "Sellers read their own return addresses" ON public.seller_return_addresses
  FOR SELECT TO authenticated USING (user_id = auth.uid());

-- 2. The FROM / return and TO / delivery address exactly as used for each generated label. Written once by the
--    server when postage is bought; never updated or deleted, so later profile changes cannot alter it.
CREATE TABLE IF NOT EXISTS public.shipment_address_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid REFERENCES public.orders(id),
  trade_id uuid,
  trade_side text CHECK (trade_side IS NULL OR trade_side IN ('from','to')),
  sender_id uuid NOT NULL,
  return_address_id uuid,
  kind text NOT NULL CHECK (kind IN ('package','envelope','trade')),
  provider text NOT NULL,
  provider_shipment_id text,
  from_address jsonb NOT NULL,
  to_address jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((order_id IS NOT NULL) <> (trade_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS shipment_address_records_order ON public.shipment_address_records (order_id, created_at DESC);
CREATE INDEX IF NOT EXISTS shipment_address_records_trade ON public.shipment_address_records (trade_id, trade_side, created_at DESC);
ALTER TABLE public.shipment_address_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shipment_address_records FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.shipment_address_records TO authenticated;
GRANT SELECT, INSERT ON public.shipment_address_records TO service_role;
DROP POLICY IF EXISTS "Senders read their own shipment addresses" ON public.shipment_address_records;
CREATE POLICY "Senders read their own shipment addresses" ON public.shipment_address_records
  FOR SELECT TO authenticated USING (sender_id = auth.uid());
DROP POLICY IF EXISTS "Owner and admins read shipment addresses" ON public.shipment_address_records;
CREATE POLICY "Owner and admins read shipment addresses" ON public.shipment_address_records
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'owner') OR public.has_role(auth.uid(), 'admin'));

CREATE OR REPLACE FUNCTION public.shipment_address_records_permanent() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $fn$
BEGIN
  RAISE EXCEPTION 'Shipment address records are permanent and cannot be changed or removed';
END $fn$;
DROP TRIGGER IF EXISTS shipment_address_records_permanent ON public.shipment_address_records;
CREATE TRIGGER shipment_address_records_permanent BEFORE UPDATE OR DELETE ON public.shipment_address_records
  FOR EACH ROW EXECUTE FUNCTION public.shipment_address_records_permanent();
