-- Additive PB Store write restriction. Existing Marketplace/Bazaar read and write policies stay unchanged.
CREATE POLICY "PB Store admin owner inserts"
ON public.listings AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (
  channel IS DISTINCT FROM 'pb_store'
  OR public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'owner'::public.app_role)
);

CREATE POLICY "PB Store admin owner updates"
ON public.listings AS RESTRICTIVE FOR UPDATE TO authenticated
USING (
  channel IS DISTINCT FROM 'pb_store'
  OR public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'owner'::public.app_role)
)
WITH CHECK (
  channel IS DISTINCT FROM 'pb_store'
  OR public.has_role(auth.uid(), 'admin'::public.app_role)
  OR public.has_role(auth.uid(), 'owner'::public.app_role)
);

-- Also protects inserts made through definer functions and channel/seller reassignment.
-- Ordinary service settlement updates do not change channel or seller and remain untouched.
CREATE FUNCTION public.guard_pb_store_posting() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $function$
DECLARE requires_staff boolean := NEW.channel = 'pb_store';
BEGIN
  IF TG_OP = 'UPDATE' THEN
    requires_staff := requires_staff OR OLD.channel = 'pb_store';
  END IF;
  IF requires_staff AND NOT (
    COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false)
    OR COALESCE(public.has_role(auth.uid(), 'owner'::public.app_role), false)
  ) THEN
    RAISE EXCEPTION 'Only active admins and owners can post PB Store products.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.guard_pb_store_posting() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.guard_pb_store_posting() TO authenticated, service_role;
CREATE TRIGGER guard_pb_store_posting
BEFORE INSERT OR UPDATE OF channel, seller_id ON public.listings
FOR EACH ROW EXECUTE FUNCTION public.guard_pb_store_posting();