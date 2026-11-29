-- UNAPPLIED REVIEW CANDIDATE. Never register/apply without separate owner approval.
-- One transactional, repeatable batch. No rows, files, keys or buckets are deleted.
BEGIN;

DO $preflight$
DECLARE t text; c text; required record;
BEGIN
  FOREACH t IN ARRAY ARRAY['user_roles','user_suspensions','beta_access_requests','insurance_claims','insurance_claim_evidence','orders','stories','bazaar_stores','bazaar_store_members','bazaar_products','bazaar_supplier_product_links','bazaar_suppliers','user_blocks','admin_action_log'] LOOP
    IF to_regclass('public.' || t) IS NULL THEN RAISE EXCEPTION 'Missing security prerequisite table'; END IF;
  END LOOP;
  IF to_regprocedure('public.has_role(uuid,public.app_role)') IS NULL
    OR to_regprocedure('public.is_user_suspended(uuid)') IS NULL
    OR to_regprocedure('public.purge_old_perf_data()') IS NULL
    OR to_regprocedure('public.admin_assign_role(uuid,public.app_role)') IS NULL
    OR to_regprocedure('public.admin_remove_role(uuid,public.app_role)') IS NULL
    OR to_regprocedure('public.story_is_highlighted(uuid)') IS NULL
    OR to_regprocedure('public.can_view_story(uuid,text,uuid)') IS NULL
    OR to_regprocedure('public.bazaar_store_role_in(uuid,uuid,text[])') IS NULL THEN
    RAISE EXCEPTION 'Missing security prerequisite function';
  END IF;
  FOREACH c IN ARRAY ARRAY['id','banned_until','deleted_at'] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='auth' AND table_name='users' AND column_name=c) THEN
      RAISE EXCEPTION 'Account status schema needs separate review';
    END IF;
  END LOOP;
  FOR required IN SELECT * FROM (VALUES
    ('user_roles','user_id'),('user_roles','role'),('user_suspensions','user_id'),('user_suspensions','active'),('user_suspensions','expires_at'),
    ('insurance_claims','id'),('insurance_claims','order_id'),('insurance_claims','claimant_user_id'),('insurance_claim_evidence','id'),('insurance_claim_evidence','claim_id'),
    ('insurance_claim_evidence','file_path'),('insurance_claim_evidence','uploaded_by'),('orders','id'),('orders','buyer_id'),('orders','seller_id'),
    ('stories','id'),('stories','user_id'),('stories','visibility'),('stories','moderation_status'),('stories','deleted_at'),('stories','retain_until'),('stories','expires_at'),('stories','image_url'),
    ('bazaar_stores','id'),('bazaar_stores','owner_id'),('bazaar_stores','status'),('bazaar_stores','logo_url'),('bazaar_stores','cover_url'),('bazaar_store_members','store_id'),('bazaar_store_members','user_id'),('bazaar_store_members','role'),
    ('bazaar_products','id'),('bazaar_products','store_id'),('bazaar_products','status'),('bazaar_products','images'),
    ('bazaar_supplier_product_links','product_id'),('bazaar_supplier_product_links','supplier_id'),('bazaar_suppliers','id'),('bazaar_suppliers','kind'),('bazaar_suppliers','is_demo'),
    ('user_blocks','blocker_id'),('user_blocks','blocked_id'),('admin_action_log','admin_id'),('admin_action_log','action'),('admin_action_log','target_table'),('admin_action_log','target_id'),('admin_action_log','reason'),
    ('beta_access_requests','email'),('beta_access_requests','ip_hash')) AS prerequisites(tbl,col)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=required.tbl AND column_name=required.col) THEN
      RAISE EXCEPTION 'Missing security prerequisite column';
    END IF;
  END LOOP;
  -- Bucket settings are managed by the Storage API, not SQL. Abort if a separate
  -- approved bucket correction is necessary. Current metadata confirmed all three private.
  IF (SELECT count(*) FROM storage.buckets WHERE id IN ('bazaar-media','stories','insurance-evidence') AND NOT public) <> 3 THEN
    RAISE EXCEPTION 'Protected media buckets must already be private';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.user_roles'::regclass AND tgname='trg_protect_owner_role' AND NOT tgisinternal AND tgenabled <> 'D') THEN
    RAISE EXCEPTION 'Owner protection trigger needs review';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid='storage.objects'::regclass AND relrowsecurity) THEN
    RAISE EXCEPTION 'Storage RLS prerequisite missing';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.user_roles'::regclass AND contype='u'
    AND pg_get_constraintdef(oid)='UNIQUE (user_id, role)') THEN
    RAISE EXCEPTION 'Role uniqueness prerequisite missing';
  END IF;
  -- Preserve the existing permissive INSERT/DELETE policies: restrictive policies
  -- alone never authorize operations. Storage API deletion may also require SELECT;
  -- validate that contract in isolation before rollout, never reopen proxy reads.
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND policyname='Bazaar staff upload own media' AND cmd='INSERT' AND permissive='PERMISSIVE')
    OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND policyname='Bazaar uploader deletes own media' AND cmd='DELETE' AND permissive='PERMISSIVE') THEN
    RAISE EXCEPTION 'Bazaar upload/delete policies need separate review';
  END IF;
END;
$preflight$;

-- Caller-derived, authoritative status. JWT role claims are not authorization.
CREATE OR REPLACE FUNCTION public.security_actor_active()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (SELECT 1 FROM auth.users u WHERE u.id=auth.uid() AND u.deleted_at IS NULL
      AND (u.banned_until IS NULL OR u.banned_until <= now()))
    AND NOT public.is_user_suspended(auth.uid());
$$;
REVOKE ALL ON FUNCTION public.security_actor_active() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.security_actor_active() TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.security_current_staff(_roles public.app_role[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT public.security_actor_active() AND EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id=auth.uid() AND role=ANY(_roles));
$$;
REVOKE ALL ON FUNCTION public.security_current_staff(public.app_role[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.security_current_staff(public.app_role[]) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION public.admin_assign_role(_target_user uuid,_role public.app_role)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE _caller uuid := auth.uid();
BEGIN
  -- Serialize role changes and suspension changes before checking authority.
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' THEN RAISE EXCEPTION 'Owner cannot be assigned'; END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role='admin' OR public.has_role(_target_user,'admin') THEN RAISE EXCEPTION 'Only the owner can modify administrators'; END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  IF public.has_role(_target_user,'owner') THEN RAISE EXCEPTION 'Cannot modify owner roles'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES (_target_user,_role) ON CONFLICT(user_id,role) DO NOTHING;
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_remove_role(_target_user uuid,_role public.app_role)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE _caller uuid := auth.uid();
BEGIN
  LOCK TABLE public.user_roles IN SHARE ROW EXCLUSIVE MODE;
  LOCK TABLE public.user_suspensions IN SHARE MODE;
  PERFORM 1 FROM auth.users WHERE id=_caller FOR SHARE;
  IF NOT public.security_actor_active() THEN RAISE EXCEPTION 'Caller is not active'; END IF;
  IF _role='owner' OR public.has_role(_target_user,'owner') THEN RAISE EXCEPTION 'Cannot modify owner roles'; END IF;
  IF public.has_role(_caller,'owner') THEN NULL;
  ELSIF public.has_role(_caller,'admin') THEN
    IF _role='admin' OR public.has_role(_target_user,'admin') THEN RAISE EXCEPTION 'Only the owner can modify administrators'; END IF;
  ELSE RAISE EXCEPTION 'Insufficient permissions'; END IF;
  DELETE FROM public.user_roles WHERE user_id=_target_user AND role=_role;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_assign_role(uuid,public.app_role),public.admin_remove_role(uuid,public.app_role) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_role(uuid,public.app_role),public.admin_remove_role(uuid,public.app_role) TO authenticated,service_role;

-- Browser-side hiding is not a destructive-RPC boundary.
REVOKE EXECUTE ON FUNCTION public.purge_old_perf_data() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.purge_old_perf_data() TO service_role;

-- An AND gate defeats every existing permissive storage SELECT, including
-- historical uploader-folder access and future accidental permissive policies.
-- Service bypass stays internal: browsers must use the freshly authorized byte route.
DROP POLICY IF EXISTS "Protected media must use authorization proxy" ON storage.objects;
CREATE POLICY "Protected media must use authorization proxy" ON storage.objects
AS RESTRICTIVE FOR SELECT TO PUBLIC
USING (bucket_id NOT IN ('bazaar-media','insurance-evidence','stories'));

-- No permanent removal of retained story evidence through the owner's old folder policy.
DROP POLICY IF EXISTS "Retained stories cannot be physically removed" ON storage.objects;
CREATE POLICY "Retained stories cannot be physically removed" ON storage.objects
AS RESTRICTIVE FOR DELETE TO authenticated
USING (bucket_id <> 'stories');

-- Former members lose uploads/deletes too; suspended stores cannot serve or mutate media.
DROP POLICY IF EXISTS "Bazaar mutations require current team" ON storage.objects;
CREATE POLICY "Bazaar mutations require current team" ON storage.objects
AS RESTRICTIVE FOR ALL TO authenticated
USING (bucket_id <> 'bazaar-media' OR (
  public.security_actor_active() AND EXISTS (
    SELECT 1 FROM public.bazaar_stores s WHERE s.id::text=(storage.foldername(name))[1] AND s.status <> 'suspended'
      AND public.bazaar_store_role_in(s.id,auth.uid(),ARRAY['owner','admin','catalog']))))
WITH CHECK (bucket_id <> 'bazaar-media' OR (
  public.security_actor_active() AND EXISTS (
    SELECT 1 FROM public.bazaar_stores s WHERE s.id::text=(storage.foldername(name))[1] AND s.status <> 'suspended'
      AND public.bazaar_store_role_in(s.id,auth.uid(),ARRAY['owner','admin','catalog']))));

-- Bind evidence metadata to actual claim/order parties; uploader identity alone is not access.
CREATE OR REPLACE FUNCTION public.security_claim_participant(_claim_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT public.security_actor_active() AND EXISTS (
    SELECT 1 FROM public.insurance_claims c JOIN public.orders o ON o.id=c.order_id
    WHERE c.id=_claim_id AND (auth.uid() IN (c.claimant_user_id,o.buyer_id,o.seller_id)
      OR public.security_current_staff(ARRAY['owner','admin']::public.app_role[])));
$$;
REVOKE ALL ON FUNCTION public.security_claim_participant(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.security_claim_participant(uuid) TO authenticated,service_role;
ALTER TABLE public.insurance_claim_evidence ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "evidence_select" ON public.insurance_claim_evidence;
CREATE POLICY "evidence_select" ON public.insurance_claim_evidence FOR SELECT TO authenticated
USING (public.security_claim_participant(claim_id));
DROP POLICY IF EXISTS "Evidence requires current authorization" ON public.insurance_claim_evidence;
CREATE POLICY "Evidence requires current authorization" ON public.insurance_claim_evidence AS RESTRICTIVE FOR SELECT TO PUBLIC
USING (auth.uid() IS NOT NULL AND public.security_claim_participant(claim_id));
GRANT SELECT ON public.insurance_claim_evidence TO authenticated;
REVOKE SELECT ON public.insurance_claim_evidence FROM PUBLIC,anon;
GRANT ALL ON public.insurance_claim_evidence TO service_role;

-- Public submissions exclusively use the existing Turnstile-protected server endpoint.
ALTER TABLE public.beta_access_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.beta_access_requests FROM PUBLIC,anon;
REVOKE INSERT ON public.beta_access_requests FROM authenticated;
-- Also neutralize individual-column privileges; table REVOKEs alone do not remove them.
DO $columns$
DECLARE cols text;
BEGIN
  SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
    WHERE attrelid='public.beta_access_requests'::regclass AND attnum > 0 AND NOT attisdropped;
  EXECUTE format('REVOKE SELECT (%s), INSERT (%s), UPDATE (%s), REFERENCES (%s) ON public.beta_access_requests FROM PUBLIC,anon',cols,cols,cols,cols);
  EXECUTE format('REVOKE INSERT (%s) ON public.beta_access_requests FROM authenticated',cols);
END;
$columns$;
GRANT SELECT,UPDATE,DELETE ON public.beta_access_requests TO authenticated;
GRANT ALL ON public.beta_access_requests TO service_role;
DROP POLICY IF EXISTS "Beta review requires current staff" ON public.beta_access_requests;
CREATE POLICY "Beta review requires current staff" ON public.beta_access_requests AS RESTRICTIVE FOR ALL TO authenticated
USING (public.security_current_staff(ARRAY['owner','admin']::public.app_role[]))
WITH CHECK (public.security_current_staff(ARRAY['owner','admin']::public.app_role[]));

DO $verify$
BEGIN
  IF has_function_privilege('anon','public.purge_old_perf_data()','EXECUTE')
    OR has_function_privilege('authenticated','public.purge_old_perf_data()','EXECUTE')
    OR NOT has_function_privilege('service_role','public.purge_old_perf_data()','EXECUTE') THEN
    RAISE EXCEPTION 'Purge privilege reconciliation failed';
  END IF;
  IF has_table_privilege('anon','public.beta_access_requests','SELECT')
    OR has_table_privilege('anon','public.beta_access_requests','INSERT')
    OR has_any_column_privilege('anon','public.beta_access_requests','SELECT') THEN
    RAISE EXCEPTION 'Beta privileges did not reconcile';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='storage' AND tablename='objects'
    AND policyname='Protected media must use authorization proxy' AND permissive='RESTRICTIVE') THEN
    RAISE EXCEPTION 'Storage proxy enforcement missing';
  END IF;
END;
$verify$;
COMMIT;