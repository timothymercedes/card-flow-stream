-- Observes (does not assert) how existing app write paths behave after 0068. Rolled back.
\set QUIET on
\pset tuples_only on
BEGIN;
CREATE TEMP TABLE _r(path text, outcome text) ON COMMIT DROP; GRANT ALL ON _r TO PUBLIC;
CREATE FUNCTION pg_temp.t(p text, q text, r text, uid text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('SET LOCAL ROLE %I', r);
  PERFORM set_config('request.jwt.claim.sub', coalesce(uid,''), true);
  PERFORM set_config('request.jwt.claim.role', r, true);
  BEGIN EXECUTE q; INSERT INTO _r VALUES (p,'ALLOWED');
  EXCEPTION WHEN OTHERS THEN INSERT INTO _r VALUES (p,'BLOCKED: '||SQLSTATE||' '||left(SQLERRM,110)); END;
  RESET ROLE;
END $$;
SELECT pg_temp.t('disputes.tsx buyer filing (client insert)',$q$INSERT INTO public.disputes(reporter_id,reporter_username,reported_user_id,order_id,reason,description,status) VALUES ('00000000-0000-0000-0000-000000000001','fixture-1','00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','not_received','Compat probe filing','open')$q$,'authenticated','00000000-0000-0000-0000-000000000001');
SELECT pg_temp.t('disputes.tsx filing spoofing another reporter',$q$INSERT INTO public.disputes(reporter_id,reporter_username,reason,description,status) VALUES ('00000000-0000-0000-0000-000000000002','x','r','spoof attempt','open')$q$,'authenticated','00000000-0000-0000-0000-000000000001');
SELECT pg_temp.t('DisputeThread append_dispute_message (reporter)',$q$SELECT public.append_dispute_message('20000000-0000-0000-0000-000000000001','compat probe message','fixture-1')$q$,'authenticated','00000000-0000-0000-0000-000000000001');
SELECT pg_temp.t('DisputeThread evidence_urls client update',$q$UPDATE public.disputes SET evidence_urls=ARRAY['a/b.jpg'] WHERE id='20000000-0000-0000-0000-000000000001'$q$,'authenticated','00000000-0000-0000-0000-000000000001');
SELECT pg_temp.t('admin.tsx resolveDispute client status update (admin)',$q$UPDATE public.disputes SET status='resolved',resolution_note='n',resolved_by='00000000-0000-0000-0000-000000000003',resolved_at=now() WHERE id='20000000-0000-0000-0000-000000000001'$q$,'authenticated','00000000-0000-0000-0000-000000000003');
SELECT pg_temp.t('moderation updateDisputeLifecycle (server key) lifecycle only',$q$UPDATE public.disputes SET lifecycle_status='escalated',escalated_at=now() WHERE id='20000000-0000-0000-0000-000000000001'$q$,'service_role',NULL);
SELECT pg_temp.t('moderation updateDisputeLifecycle (server key) resolved + status',$q$UPDATE public.disputes SET lifecycle_status='resolved_refund',status='resolved',resolved_at=now() WHERE id='20000000-0000-0000-0000-000000000001'$q$,'service_role',NULL);
SELECT pg_temp.t('stripe webhook upsert: new chargeback (server key)',$q$INSERT INTO public.disputes(stripe_dispute_id,reporter_id,reporter_username,reason,description,status) VALUES ('dp_new','00000000-0000-0000-0000-000000000001','b','stripe_chargeback:x','d','open') ON CONFLICT (stripe_dispute_id) WHERE stripe_dispute_id IS NOT NULL DO UPDATE SET status=EXCLUDED.status$q$,'service_role',NULL);
SELECT pg_temp.t('stripe webhook upsert: status change on existing (server key)',$q$INSERT INTO public.disputes(stripe_dispute_id,reporter_id,reporter_username,reason,description,status) VALUES ('dp_fixture','00000000-0000-0000-0000-000000000001','b','stripe_chargeback:x','d','resolved') ON CONFLICT (stripe_dispute_id) WHERE stripe_dispute_id IS NOT NULL DO UPDATE SET status=EXCLUDED.status$q$,'service_role',NULL);
SELECT pg_temp.t('anon read disputes',$q$SELECT count(*) FROM public.disputes$q$,'anon',NULL);
\pset format aligned
\set QUIET off
SELECT * FROM _r;
ROLLBACK;
