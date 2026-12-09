-- NOT APPLIED. Private draft metadata only; selected files remain device-local until
-- the separately reviewed private draft-media flow is prepared and authorized.
-- No published content, inventory, audience, existing table or function is changed.
BEGIN;
CREATE TABLE public.member_drafts (
  user_id uuid NOT NULL,
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('post','reel','listing','vault')),
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object' AND octet_length(fields::text) <= 65536),
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  last_request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  PRIMARY KEY (user_id,id)
);
GRANT SELECT ON public.member_drafts TO authenticated;
GRANT ALL ON public.member_drafts TO service_role;
ALTER TABLE public.member_drafts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read only their own active drafts" ON public.member_drafts
  FOR SELECT TO authenticated USING (user_id = auth.uid() AND removed_at IS NULL);
CREATE INDEX member_drafts_recent ON public.member_drafts(user_id,updated_at DESC) WHERE removed_at IS NULL;

CREATE FUNCTION public.read_member_drafts(_kind text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); answer jsonb;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to read drafts' USING ERRCODE='42501'; END IF;
  IF _kind IS NOT NULL AND _kind NOT IN ('post','reel','listing','vault') THEN RAISE EXCEPTION 'Unknown draft kind' USING ERRCODE='22023'; END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',d.id,'kind',d.kind,'fields',d.fields,'version',d.version,'created_at',d.created_at,'updated_at',d.updated_at) ORDER BY d.updated_at DESC,d.id),'[]'::jsonb)
  INTO answer FROM public.member_drafts d WHERE d.user_id=actor AND d.removed_at IS NULL AND (_kind IS NULL OR d.kind=_kind);
  RETURN answer;
END $$;

CREATE FUNCTION public.save_member_draft(_id uuid,_kind text,_fields jsonb,_version bigint,_request_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); d public.member_drafts%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to save drafts' USING ERRCODE='42501'; END IF;
  IF _id IS NULL OR _request_id IS NULL OR _version IS NULL OR _version<0 OR _kind IS NULL OR _kind NOT IN ('post','reel','listing','vault') OR _fields IS NULL OR jsonb_typeof(_fields)<>'object' OR octet_length(_fields::text)>65536 THEN
    RAISE EXCEPTION 'Invalid draft details' USING ERRCODE='22023';
  END IF;
  -- Serializes an account's create/update/remove operations, including first inserts.
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,716));
  SELECT * INTO d FROM public.member_drafts WHERE user_id=actor AND id=_id FOR UPDATE;
  IF FOUND THEN
    IF d.removed_at IS NOT NULL THEN RAISE EXCEPTION 'Draft was removed' USING ERRCODE='P0001'; END IF;
    IF d.last_request_id=_request_id THEN
      IF d.kind<>_kind OR d.fields<>_fields THEN RAISE EXCEPTION 'Draft retry details changed' USING ERRCODE='22023'; END IF;
    ELSE
      IF d.version<>_version OR d.kind<>_kind THEN RAISE EXCEPTION 'Draft changed on another device' USING ERRCODE='P0001'; END IF;
      UPDATE public.member_drafts SET fields=_fields,version=version+1,last_request_id=_request_id,updated_at=clock_timestamp() WHERE user_id=actor AND id=_id RETURNING * INTO d;
    END IF;
  ELSE
    IF _version<>0 THEN RAISE EXCEPTION 'Draft changed on another device' USING ERRCODE='P0001'; END IF;
    INSERT INTO public.member_drafts(user_id,id,kind,fields,last_request_id) VALUES(actor,_id,_kind,_fields,_request_id) RETURNING * INTO d;
  END IF;
  RETURN jsonb_build_object('id',d.id,'kind',d.kind,'fields',d.fields,'version',d.version,'created_at',d.created_at,'updated_at',d.updated_at);
END $$;

CREATE FUNCTION public.remove_member_draft(_id uuid,_version bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid := auth.uid(); d public.member_drafts%ROWTYPE;
BEGIN
  IF actor IS NULL THEN RAISE EXCEPTION 'Sign in to remove drafts' USING ERRCODE='42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(actor::text,716));
  SELECT * INTO d FROM public.member_drafts WHERE user_id=actor AND id=_id FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF d.removed_at IS NOT NULL THEN RETURN true; END IF;
  IF _version IS NULL OR d.version<>_version THEN RAISE EXCEPTION 'Draft changed on another device' USING ERRCODE='P0001'; END IF;
  UPDATE public.member_drafts SET removed_at=clock_timestamp(),updated_at=clock_timestamp(),version=version+1 WHERE user_id=actor AND id=_id;
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.read_member_drafts(text), public.save_member_draft(uuid,text,jsonb,bigint,uuid), public.remove_member_draft(uuid,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.read_member_drafts(text), public.save_member_draft(uuid,text,jsonb,bigint,uuid), public.remove_member_draft(uuid,bigint) TO authenticated;
COMMIT;