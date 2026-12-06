CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TYPE public.app_role AS ENUM('owner','admin','moderator','support','user');
CREATE TABLE public.user_roles(user_id uuid,role public.app_role);
INSERT INTO public.user_roles VALUES('11111111-1111-4111-8111-111111111111','owner'),('22222222-2222-4222-8222-222222222222','admin');
CREATE FUNCTION public.has_role(_user_id uuid,_role public.app_role) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=_user_id AND role=_role)$$;
REVOKE ALL ON public.user_roles FROM PUBLIC,authenticated,anon;
GRANT SELECT ON public.user_roles TO authenticated;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid,public.app_role) TO authenticated;
\ir schema.sql
INSERT INTO public.staff_monitoring_events(staff_id,staff_label,staff_role,session_id,tab_id,sequence,event_type) VALUES('22222222-2222-4222-8222-222222222222','Test staff','admin','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444',1,'heartbeat');
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
DO $$BEGIN IF (SELECT count(*) FROM public.staff_monitoring_events)<>1 THEN RAISE EXCEPTION 'owner denied'; END IF; END$$;
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
DO $$BEGIN IF (SELECT count(*) FROM public.staff_monitoring_events)<>0 THEN RAISE EXCEPTION 'admin leaked'; END IF; END$$;
DO $$BEGIN
 BEGIN UPDATE public.user_roles SET role='owner' WHERE user_id=auth.uid(); RAISE EXCEPTION 'self promotion succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.staff_monitoring_events; RAISE EXCEPTION 'delete succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN INSERT INTO public.staff_monitoring_events(staff_id,staff_label,staff_role,session_id,tab_id,sequence,event_type) VALUES(auth.uid(),'forged','owner',gen_random_uuid(),gen_random_uuid(),0,'login'); RAISE EXCEPTION 'forge succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
SELECT set_config('request.jwt.claim.sub','55555555-5555-4555-8555-555555555555',false);
DO $$BEGIN IF (SELECT count(*) FROM public.staff_monitoring_events)<>0 THEN RAISE EXCEPTION 'nonowner leaked'; END IF; END$$;
RESET ROLE;
SET ROLE service_role;
DO $$BEGIN
 BEGIN UPDATE public.staff_monitoring_events SET staff_label='tampered'; RAISE EXCEPTION 'service update succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN DELETE FROM public.staff_monitoring_events; RAISE EXCEPTION 'service delete succeeded'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END$$;
RESET ROLE;
DO $$BEGIN
 BEGIN UPDATE public.staff_monitoring_events SET staff_label='tampered'; RAISE EXCEPTION 'table owner update succeeded'; EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Staff monitoring history is append-only' THEN RAISE; END IF; END;
END$$;
SELECT 'PASS: owner read, admin/nonowner denial, role escalation denial, client forge/delete denial, service mutation denial, append-only trigger';
