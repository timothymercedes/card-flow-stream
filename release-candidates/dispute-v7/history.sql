INSERT INTO public.profiles SELECT ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,'fixture-'||i FROM generate_series(1,10) i;
INSERT INTO public.user_roles SELECT ('00000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,CASE WHEN i=10 THEN 'owner'::public.app_role ELSE 'admin'::public.app_role END FROM generate_series(3,10) i;
INSERT INTO public.orders(id,buyer_id,seller_id) VALUES ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
INSERT INTO public.disputes(id,order_id,reporter_id,reporter_username,reported_user_id,reason,description,initial_decision,initial_decision_by,buyer_appeal_count) VALUES ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','fixture-buyer','00000000-0000-0000-0000-000000000002','not_received','Historical fixture, not a customer record','buyer_favored','00000000-0000-0000-0000-000000000003',1);
UPDATE public.disputes SET buyer_id='00000000-0000-0000-0000-000000000001',seller_id='00000000-0000-0000-0000-000000000002';
INSERT INTO public.dispute_initial_decisions(id,dispute_id,decision,decided_by,public_explanation) VALUES ('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','buyer_favored','00000000-0000-0000-0000-000000000003','Original historical explanation retained');
INSERT INTO public.dispute_appeals(id,dispute_id,appellant_id,party,appeal_level,submission_reason,evidence_urls,status,assigned_reviewer_id) VALUES ('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','buyer',1,'Original historical reason retained',ARRAY['historical/private/object'],'decided','00000000-0000-0000-0000-000000000004');
INSERT INTO public.dispute_reviewer_assignments(dispute_id,appeal_id,reviewer_id,assigned_by,assignment_level,action) VALUES ('20000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003',1,'assigned');
INSERT INTO public.dispute_appeal_decisions(id,appeal_id,dispute_id,reviewer_id,reviewer_role,appeal_level,outcome,public_explanation) VALUES ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000004','admin',1,'remanded','Original historical remanded finding retained');
INSERT INTO public.dispute_appeal_waivers(dispute_id,waived_by,party,remaining_appeals_forfeited) VALUES ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','seller',3);
INSERT INTO public.dispute_reopening_events(id,dispute_id,reopened_by,reopen_reason,investigation_scope) VALUES ('60000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','Historical reopening reason','Historical investigation scope');
INSERT INTO public.dispute_investigation_findings(dispute_id,reopening_id,investigator_id,findings_summary,corrective_action) VALUES ('20000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','Historical findings retained','Historical correction retained');
INSERT INTO public.dispute_closure_events(dispute_id,closed_by,closure_summary) VALUES ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','Historical closure retained');
INSERT INTO public.dispute_internal_notes(dispute_id,author_id,author_role,note_text) VALUES ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','admin','Private historical staff note');
-- Emulate inherited/default grants and policies the V7 patch must neutralize.
DO $legacy$ DECLARE t record; BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='public'
    AND (tablename='disputes' OR tablename LIKE 'dispute\_%' ESCAPE '\')
  LOOP EXECUTE format('GRANT ALL ON public.%I TO authenticated',t.tablename); END LOOP;
END $legacy$;
GRANT UPDATE(outcome) ON public.dispute_appeal_decisions TO authenticated;
CREATE POLICY legacy_audit_writes ON public.dispute_appeal_decisions FOR ALL TO authenticated USING(true) WITH CHECK(true);
