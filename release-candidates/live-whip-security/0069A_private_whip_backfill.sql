-- UNAPPLIED REVIEW CANDIDATE A. No migration journal registration or execution authorized.
-- Run only with separate production approval, a reviewed backup and paused provisioning.
-- Known historical inventory: exactly 61 public WHIP rows; no value is returned/logged.
-- Preserve the public source until app cutover and separately approved phase B.
BEGIN;
LOCK TABLE public.live_streams, public.live_stream_credentials, public.obs_profiles,
  public.profiles IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.live_streams'::regclass
      AND attname='cf_whip_url' AND NOT attisdropped AND atttypid='text'::regtype)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.live_stream_credentials'::regclass
      AND contype='p' AND conkey=ARRAY[(SELECT attnum FROM pg_attribute
        WHERE attrelid='public.live_stream_credentials'::regclass AND attname='stream_id')]::smallint[])
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.live_stream_credentials'::regclass
      AND confrelid='public.live_streams'::regclass AND contype='f'
      AND conkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.live_stream_credentials'::regclass
        AND attname='stream_id')]::smallint[]
      AND confkey=ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.live_streams'::regclass
        AND attname='id')]::smallint[]) THEN
    RAISE EXCEPTION 'Phase A schema ownership contract requires review';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid='public.live_stream_credentials'::regclass
      AND a.attnum>0 AND NOT a.attisdropped AND a.attnotnull AND a.attname<>'stream_id'
      AND NOT a.atthasdef) THEN
    RAISE EXCEPTION 'Phase A cannot safely create a missing credential row with this schema';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.live_stream_credentials'::regclass
      AND contype NOT IN ('p','f'))
     OR EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.live_stream_credentials'::regclass
      AND contype='f' AND confrelid<>'public.live_streams'::regclass)
     OR EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='public.live_stream_credentials'::regclass
      AND NOT tgisinternal AND (tgname<>'live_stream_credentials_set_updated_at'
        OR tgfoid<>'public.set_updated_at()'::regprocedure)) THEN
    RAISE EXCEPTION 'Phase A unreviewed credential constraint or trigger; review before secret writes';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication WHERE puballtables)
     OR EXISTS (SELECT 1 FROM pg_publication_rel WHERE prrelid IN
        ('public.live_stream_credentials'::regclass,'public.obs_profiles'::regclass)) THEN
    RAISE EXCEPTION 'Private credential realtime publication requires separate review';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.prosecdef
      AND (p.prosrc ILIKE '%obs_profiles%' OR p.prosrc ILIKE '%live_stream_credentials%'))
     OR EXISTS (SELECT 1 FROM pg_depend d JOIN pg_rewrite r ON r.oid=d.objid
      JOIN pg_class v ON v.oid=r.ev_class
      WHERE d.classid='pg_rewrite'::regclass AND d.refclassid='pg_class'::regclass
      AND d.refobjid IN ('public.obs_profiles'::regclass,'public.live_stream_credentials'::regclass)
      AND v.relkind IN ('v','m')) THEN
    RAISE EXCEPTION 'Private credential view or privileged RPC path requires separate review';
  END IF;
  IF (SELECT count(*) FROM public.live_streams WHERE cf_whip_url IS NOT NULL) <> 61 THEN
    RAISE EXCEPTION 'Phase A historical source count changed; reapprove inventory';
  END IF;
  IF EXISTS (SELECT 1 FROM public.live_streams s WHERE s.cf_whip_url IS NOT NULL
      AND (s.seller_id IS NULL OR (SELECT count(*) FROM public.profiles p WHERE p.id=s.seller_id)<>1)) THEN
    RAISE EXCEPTION 'Phase A ownership is missing or ambiguous';
  END IF;
END $$;

ALTER TABLE public.live_stream_credentials ADD COLUMN IF NOT EXISTS cf_whip_url text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='public.live_stream_credentials'::regclass
      AND attname='cf_whip_url' AND NOT attisdropped AND atttypid='text'::regtype) THEN
    RAISE EXCEPTION 'Phase A private WHIP type conflict';
  END IF;
  IF EXISTS (SELECT 1 FROM public.live_streams a JOIN public.live_streams b
      ON a.cf_whip_url=b.cf_whip_url AND a.seller_id IS DISTINCT FROM b.seller_id
      WHERE a.cf_whip_url IS NOT NULL)
     OR EXISTS (SELECT 1 FROM public.live_streams s JOIN public.obs_profiles o ON o.cf_whip_url=s.cf_whip_url
      WHERE s.cf_whip_url IS NOT NULL AND o.user_id IS DISTINCT FROM s.seller_id)
     OR EXISTS (SELECT 1 FROM public.live_streams s JOIN public.live_stream_credentials c ON c.cf_whip_url=s.cf_whip_url
      JOIN public.live_streams owner_stream ON owner_stream.id=c.stream_id
      WHERE s.cf_whip_url IS NOT NULL AND owner_stream.seller_id IS DISTINCT FROM s.seller_id) THEN
    RAISE EXCEPTION 'Phase A publishing credential has conflicting owners';
  END IF;
  IF EXISTS (SELECT 1 FROM public.live_streams s JOIN public.live_stream_credentials c ON c.stream_id=s.id
      WHERE s.cf_whip_url IS NOT NULL AND c.cf_whip_url IS NOT NULL
      AND c.cf_whip_url IS DISTINCT FROM s.cf_whip_url) THEN
    RAISE EXCEPTION 'Phase A conflicting private credential; no overwrite allowed';
  END IF;
END $$;

-- The credential PK/FK ties its owner to live_streams.seller_id; never infer from role/name/provider.
-- Missing historical row is recreated with only stream_id + WHIP; unknown RTMPS/key stay NULL.
INSERT INTO public.live_stream_credentials(stream_id,cf_whip_url)
SELECT s.id,s.cf_whip_url FROM public.live_streams s
WHERE s.cf_whip_url IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM public.live_stream_credentials c WHERE c.stream_id=s.id);
UPDATE public.live_stream_credentials c SET cf_whip_url=s.cf_whip_url
FROM public.live_streams s WHERE s.id=c.stream_id AND s.cf_whip_url IS NOT NULL AND c.cf_whip_url IS NULL;

DO $$ BEGIN
  IF (SELECT count(*) FROM public.live_streams s JOIN public.live_stream_credentials c ON c.stream_id=s.id
      WHERE s.cf_whip_url IS NOT NULL AND c.cf_whip_url IS NOT DISTINCT FROM s.cf_whip_url) <> 61
     OR EXISTS (SELECT 1 FROM public.live_streams s LEFT JOIN public.live_stream_credentials c ON c.stream_id=s.id
      WHERE s.cf_whip_url IS NOT NULL AND (c.stream_id IS NULL OR c.cf_whip_url IS DISTINCT FROM s.cf_whip_url)) THEN
    RAISE EXCEPTION 'Phase A exact historical reconciliation failed';
  END IF;
END $$;

ALTER TABLE public.live_stream_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.obs_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.live_stream_credentials, public.obs_profiles FROM anon, PUBLIC;
-- REVOKE table privileges does not revoke old column grants; remove those explicitly as well.
DO $$ DECLARE t text; cols text; BEGIN
  FOREACH t IN ARRAY ARRAY['live_stream_credentials','obs_profiles'] LOOP
    SELECT string_agg(quote_ident(attname),',') INTO cols FROM pg_attribute
      WHERE attrelid=format('public.%I',t)::regclass AND attnum>0 AND NOT attisdropped;
    EXECUTE format('REVOKE SELECT (%s), INSERT (%s), UPDATE (%s), REFERENCES (%s) ON public.%I FROM anon, PUBLIC',
      cols,cols,cols,cols,t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.live_stream_credentials TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.obs_profiles TO authenticated;
GRANT ALL ON public.live_stream_credentials, public.obs_profiles TO service_role;

-- Restrictive policies intersect ALL permissive policies, including any staff policy.
DROP POLICY IF EXISTS whip_owner_boundary ON public.live_stream_credentials;
CREATE POLICY whip_owner_boundary ON public.live_stream_credentials AS RESTRICTIVE FOR ALL TO PUBLIC
USING (EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=stream_id AND s.seller_id=auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=stream_id AND s.seller_id=auth.uid()));
DROP POLICY IF EXISTS whip_owner_access ON public.live_stream_credentials;
CREATE POLICY whip_owner_access ON public.live_stream_credentials FOR ALL TO authenticated
USING (EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=stream_id AND s.seller_id=auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.live_streams s WHERE s.id=stream_id AND s.seller_id=auth.uid()));
DROP POLICY IF EXISTS "Admins read obs profiles" ON public.obs_profiles;
DROP POLICY IF EXISTS whip_obs_owner_boundary ON public.obs_profiles;
CREATE POLICY whip_obs_owner_boundary ON public.obs_profiles AS RESTRICTIVE FOR ALL TO PUBLIC
USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
DROP POLICY IF EXISTS whip_obs_owner_access ON public.obs_profiles;
CREATE POLICY whip_obs_owner_access ON public.obs_profiles FOR ALL TO authenticated
USING (user_id=auth.uid()) WITH CHECK (user_id=auth.uid());
COMMENT ON COLUMN public.live_stream_credentials.cf_whip_url IS
  'WHIP_PHASE_A_RECONCILED_61_V1: owner-only publishing secret; historical source retained for ordered app cutover.';
COMMIT;
