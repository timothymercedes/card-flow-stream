"""Existing-app compatibility probe with expected allow/deny per caller.
Every case runs in its own rolled-back transaction under the API session model
(session_user = authenticator, SET ROLE anon/authenticated/service_role)."""
import os, subprocess, json, sys
OUT=os.environ['OUT']
def uid(i): return f'00000000-0000-0000-0000-{i:012d}'
D1='20000000-0000-0000-0000-000000000001'; D2='20000000-0000-0000-0000-000000000002'; O1='10000000-0000-0000-0000-000000000001'
O3='10000000-0000-0000-0000-000000000003'
OWNER="RESET ROLE; RESET SESSION AUTHORIZATION;"
def who(i=None, role='authenticated'):
  sub = uid(i) if i else ''
  return f"{OWNER} SET SESSION AUTHORIZATION authenticator; SET LOCAL ROLE {role}; SELECT set_config('request.jwt.claim.sub','{sub}',true), set_config('request.jwt.claim.role','{role}',true); DO $session$ BEGIN IF session_user <> 'authenticator' OR current_user <> '{role}' THEN RAISE EXCEPTION 'API session model missing: session_user=% current_user=%', session_user, current_user; END IF; END $session$;"
def ok(expr,msg): return f"{OWNER} DO $a$ BEGIN IF ({expr}) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'ASSERT: {msg}'; END IF; END $a$;"
def see(expr,msg): return f"DO $a$ BEGIN IF ({expr}) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'ASSERT: {msg}'; END IF; END $a$;"
def deny(sql): return f"DO $d$ BEGIN BEGIN {sql}; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'denied: % %', SQLSTATE, SQLERRM; RETURN; END; RAISE EXCEPTION 'EXPECTED DENIAL but allowed'; END $d$;"
setup=f"""INSERT INTO public.profiles VALUES ('{uid(11)}','outsider'),('{uid(12)}','mod-user');
INSERT INTO public.user_roles(user_id,role) VALUES ('{uid(12)}','moderator');
INSERT INTO public.orders(id,buyer_id,seller_id,title,amount,ship_name,ship_address,ship_city,ship_zip,payment_status) VALUES ('{O3}','{uid(11)}','{uid(2)}','Other order',30,'F','1','T','0','paid');
INSERT INTO storage.objects(bucket_id,name,owner,owner_id) VALUES
 ('dispute-evidence','{uid(1)}/{D1}/a.jpg','{uid(1)}','{uid(1)}'),('dispute-evidence','{uid(2)}/{D1}/b.jpg','{uid(2)}','{uid(2)}'),
 ('dispute-evidence','{uid(1)}/{D2}/c.jpg','{uid(1)}','{uid(1)}'),('avatars','{uid(1)}/{D1}/d.jpg','{uid(1)}','{uid(1)}'),
 ('dispute-evidence','{uid(11)}/{D1}/e.jpg','{uid(11)}','{uid(11)}');"""
closeD1=f"{OWNER} SELECT set_config('pullbid.internal_dispute_rpc','active',true); UPDATE public.disputes SET status='closed', closed_at=now() WHERE id='{D1}'; SELECT set_config('pullbid.internal_dispute_rpc','inactive',true);"
decide=who(3)+f"SELECT public.record_initial_dispute_decision('{D1}','buyer_favored','Buyer evidence shows the item never arrived.');"
msg=lambda b="hello there": f"PERFORM public.append_dispute_message('{D1}','{b}','admin')"
att=lambda p,d=D1: f"PERFORM public.attach_dispute_evidence('{d}','{p}')"
stage=lambda s,d=D1: f"PERFORM public.set_dispute_review_stage('{d}','{s}','probe note')"
sync=lambda ev,ts,st,order=O1,dp='dp_probe': f"PERFORM public.sync_stripe_dispute('{dp}','{ev}','{ts}','{st}','ch_1',1500,'{order}','fraudulent')"
PRIVATE_NOTE='STAFF_ONLY_SENTINEL_7F3C9A'
private_note_setup=(
  f"{OWNER} UPDATE public.disputes SET reconciliation_notes='participant-safe existing value' WHERE id='{D1}';"
  +who(3)+f"SELECT public.set_dispute_review_stage('{D1}','under_review','{PRIVATE_NOTE}');"
)
private_note_absent=f"(SELECT position('{PRIVATE_NOTE}' in to_jsonb(d)::text)=0 FROM public.disputes d WHERE d.id='{D1}')"
private_note_internal="(SELECT count(*)=0 FROM public.dispute_internal_notes)"
C=[]
def case(area,path,caller,expect,sql): C.append((area,path,caller,expect,sql))
# 1 chat
case('Chat','append_dispute_message','buyer (participant)','ALLOW',who(1)+msg().replace("PERFORM","SELECT",1)+";"+ok(f"(SELECT messages->-1->>'username'='fixture-1' AND messages->-1->>'role'='reporter' AND messages->0->>'body'='hi' FROM public.disputes WHERE id='{D1}')",'identity not derived / history lost'))
case('Chat','append_dispute_message','seller (participant)','ALLOW',who(2)+msg().replace("PERFORM","SELECT",1)+";"+ok(f"(SELECT messages->-1->>'role'='reported' FROM public.disputes WHERE id='{D1}')",'seller role'))
case('Chat','append_dispute_message','admin staff','ALLOW',who(3)+msg().replace("PERFORM","SELECT",1)+";"+ok(f"(SELECT messages->-1->>'role'='admin' FROM public.disputes WHERE id='{D1}')",'admin role'))
case('Chat','append_dispute_message','non-participant','DENY',who(11)+deny(msg()))
case('Chat','append_dispute_message','anon','DENY',who(None,'anon')+deny(msg()))
case('Chat','append_dispute_message','service role (no user)','DENY',who(None,'service_role')+deny(msg()))
case('Chat','empty / 2001-char message','buyer','DENY',who(1)+deny(msg("   "))+deny(msg("x"*2001)))
case('Chat','message on closed dispute','buyer','DENY',closeD1+who(1)+deny(msg()))
case('Chat','direct UPDATE of messages','buyer','DENY',who(1)+deny(f"UPDATE public.disputes SET messages='[]' WHERE id='{D1}'"))
case('Chat','rewrite history even with server key','service role','DENY',who(None,'service_role')+deny(f"UPDATE public.disputes SET messages='[]' WHERE id='{D1}'"))
# 2 evidence
case('Evidence','attach own uploaded object','buyer','ALLOW',who(1)+att(f"{uid(1)}/{D1}/a.jpg").replace("PERFORM","SELECT",1)+";"+att(f"{uid(1)}/{D1}/a.jpg").replace("PERFORM","SELECT",1)+";"+ok(f"(SELECT evidence_urls=ARRAY['{uid(1)}/x.jpg','{uid(1)}/{D1}/a.jpg'] FROM public.disputes WHERE id='{D1}')",'append/dedupe failed')+ok(f"EXISTS(SELECT 1 FROM public._stub_account_events WHERE event_type='evidence_uploaded' AND dispute_id='{D1}')",'evidence not audited'))
case('Evidence','attach own object','seller','ALLOW',who(2)+att(f"{uid(2)}/{D1}/b.jpg").replace('PERFORM','SELECT',1)+';')
case('Evidence',"attach another user's object",'buyer','DENY',who(1)+deny(att(f"{uid(2)}/{D1}/b.jpg")))
case('Evidence','object scoped to another dispute','buyer','DENY',who(1)+deny(att(f"{uid(1)}/{D2}/c.jpg")))
case('Evidence','path with no uploaded object','buyer','DENY',who(1)+deny(att(f"{uid(1)}/{D1}/missing.jpg")))
case('Evidence','object in a different bucket','buyer','DENY',who(1)+deny(att(f"{uid(1)}/{D1}/d.jpg")))
case('Evidence','path traversal','buyer','DENY',who(1)+deny(att(f"{uid(1)}/{D1}/../x.jpg")))
case('Evidence','own object, not a participant','non-participant','DENY',who(11)+deny(att(f"{uid(11)}/{D1}/e.jpg")))
case('Evidence','attach','anon','DENY',who(None,'anon')+deny(att(f"{uid(1)}/{D1}/a.jpg")))
case('Evidence','direct UPDATE evidence_urls','buyer','DENY',who(1)+deny(f"UPDATE public.disputes SET evidence_urls=ARRAY['x'] WHERE id='{D1}'"))
case('Evidence','attach on closed dispute','buyer','DENY',closeD1+who(1)+deny(att(f"{uid(1)}/{D1}/a.jpg")))
# 3 admin UI
case('Admin UI','legacy direct status/resolution update','admin','DENY',who(3)+deny(f"UPDATE public.disputes SET status='resolved',resolution_note='n' WHERE id='{D1}'"))
case('Admin UI','"Investigating" -> stage under_review','admin','ALLOW',who(3)+stage('under_review').replace('PERFORM','SELECT',1)+";"+ok(f"(SELECT lifecycle_status='under_review' AND status='investigating' FROM public.disputes WHERE id='{D1}')",'stage changed workflow status')+ok(f"(SELECT count(*)=1 FROM public.dispute_internal_notes WHERE dispute_id='{D1}')",'stage not audited')+who(1)+see(f"(SELECT count(*)=0 FROM public.dispute_internal_notes)",'buyer sees staff note'))
case('Admin UI','stage under_review','moderator','ALLOW',who(12)+stage('escalated').replace('PERFORM','SELECT',1)+';')
case('Admin UI','resolution label','moderator','DENY',decide+who(12)+deny(stage('resolved_refund')))
case('Admin UI','stage change','buyer','DENY',who(1)+deny(stage('under_review')))
case('Admin UI','resolution label before initial decision','admin','DENY',who(3)+deny(stage('resolved_refund')))
case('Admin UI','"Resolve" -> initial decision + matching label','admin','ALLOW',decide+who(3)+stage('resolved_refund').replace('PERFORM','SELECT',1)+";"+ok(f"(SELECT initial_decision_recorded AND status='under_review' AND closed_at IS NULL FROM public.disputes WHERE id='{D1}')",'decision bypassed workflow'))
case('Admin UI','label contradicting decision','admin','DENY',decide+who(3)+deny(stage('rejected')))
case('Admin UI','one-click close right after decision (appeal rights open)','admin','DENY',decide+who(3)+deny(f"PERFORM public.close_dispute_formal('{D1}','Attempted single-click closure')"))
case('Admin UI','initial decision','moderator','DENY',who(12)+deny(f"PERFORM public.record_initial_dispute_decision('{D1}','buyer_favored','Moderator should not decide this')"))
case('Admin UI','closed dispute stage change (must reopen)','admin','DENY',closeD1+who(3)+deny(stage('under_review')))
case('Staff privacy','p_note stays internal; reconciliation_notes unchanged','admin staff','ALLOW',private_note_setup+ok(f"(SELECT reconciliation_notes='participant-safe existing value' FROM public.disputes WHERE id='{D1}')",'participant reconciliation note changed')+ok(f"EXISTS(SELECT 1 FROM public.dispute_internal_notes WHERE dispute_id='{D1}' AND note LIKE '%{PRIVATE_NOTE}%')",'staff note not retained internally')+ok(private_note_absent,'staff note copied into a dispute column'))
case('Staff privacy','party row readable; all columns exclude p_note; notes hidden','buyer (participant)','ALLOW',private_note_setup+who(1)+see(f"(SELECT count(*)=1 FROM public.disputes WHERE id='{D1}')",'buyer cannot read own dispute')+see(private_note_absent,'buyer can read staff note in a dispute column')+see(private_note_internal,'buyer can read internal notes'))
case('Staff privacy','party row readable; all columns exclude p_note; notes hidden','seller (participant)','ALLOW',private_note_setup+who(2)+see(f"(SELECT count(*)=1 FROM public.disputes WHERE id='{D1}')",'seller cannot read own dispute')+see(private_note_absent,'seller can read staff note in a dispute column')+see(private_note_internal,'seller can read internal notes'))
# 4 server moderation (server function now uses the caller's verified session)
case('Server moderation','stage RPC with server key and no user','service role','DENY',who(None,'service_role')+deny(stage('under_review')))
case('Server moderation','lifecycle change now audits (C1 fix)','admin','ALLOW',who(3)+stage('escalated').replace('PERFORM','SELECT',1)+";"+ok(f"EXISTS(SELECT 1 FROM public._stub_account_events WHERE event_type='dispute_escalated' AND dispute_id='{D1}')",'lifecycle not audited'))
case('Server moderation','server-key direct status write','service role','DENY',who(None,'service_role')+deny(f"UPDATE public.disputes SET status='resolved' WHERE id='{D1}'"))
# 5 stripe
case('Stripe','new external dispute','service role','ALLOW',who(None,'service_role')+sync('evt_1','2026-11-01T00:00:00Z','needs_response').replace('PERFORM','SELECT',1)+";"+ok("(SELECT status='open' AND buyer_id='"+uid(1)+"' AND seller_id='"+uid(2)+"' AND stripe_status='needs_response' AND payout_held FROM public.disputes WHERE stripe_dispute_id='dp_probe')",'new dispute not represented'))
case('Stripe','replayed + out-of-order events','service role','ALLOW',who(None,'service_role')+sync('evt_2','2026-11-02T00:00:00Z','under_review').replace('PERFORM','SELECT',1)+";"+sync('evt_2','2026-11-02T00:00:00Z','under_review').replace('PERFORM','SELECT',1)+";"+sync('evt_0','2026-10-01T00:00:00Z','warning_closed').replace('PERFORM','SELECT',1)+";"+ok("(SELECT stripe_status='under_review' AND stripe_last_event_id='evt_2' FROM public.disputes WHERE stripe_dispute_id='dp_probe')",'replay/out-of-order changed state')+ok("(SELECT count(*)=1 FROM public.disputes WHERE stripe_dispute_id='dp_probe')",'duplicate dispute'))
case('Stripe','"lost"/"won" never overrides decision, closure or holds','service role','ALLOW',decide+closeD1+f"{OWNER} SELECT set_config('t.hold',(SELECT payout_held::text FROM public.orders WHERE id='{O1}'),true);"+who(None,'service_role')+f"SELECT public.sync_stripe_dispute('dp_fixture','evt_9','2026-11-05T00:00:00Z','won','ch_9',1500,NULL,'x');"+ok(f"(SELECT status='closed' AND initial_decision_recorded AND closed_at IS NOT NULL FROM public.disputes WHERE id='{D1}')",'D1 internal state changed')+ok(f"(SELECT status='open' AND stripe_status='won' AND stripe_last_event_id='evt_9' FROM public.disputes WHERE id='{D2}')",'stripe changed status or metadata not synced')+ok(f"(SELECT payout_held::text FROM public.orders WHERE id='{O1}')=current_setting('t.hold')",'stripe sync changed payout hold'))
case('Stripe','sync','authenticated user','DENY',who(1)+deny(sync('evt_3','2026-11-03T00:00:00Z','lost')))
case('Stripe','sync','anon','DENY',who(None,'anon')+deny(sync('evt_3','2026-11-03T00:00:00Z','lost')))
case('Stripe','malformed ids','service role','DENY',who(None,'service_role')+deny(sync('bad','2026-11-03T00:00:00Z','lost',dp='x')))
# filing / reads
case('Filing','buyer files on own order, both parties can read','buyer','ALLOW',who(1)+f"INSERT INTO public.disputes(reporter_id,reporter_username,reported_user_id,order_id,reason,description,status) VALUES ('{uid(1)}','spoofed','{uid(11)}','{O1}','not_received','Compat probe filing','open');"+ok(f"(SELECT buyer_id='{uid(1)}' AND seller_id='{uid(2)}' AND reported_user_id='{uid(2)}' FROM public.disputes WHERE description='Compat probe filing')",'participants not derived from order')+who(1)+see("(SELECT count(*)=1 FROM public.disputes WHERE description='Compat probe filing')",'filer cannot read')+who(2)+see("(SELECT count(*)=1 FROM public.disputes WHERE description='Compat probe filing')",'seller cannot read'))
case('Filing',"file on someone else's order",'buyer','DENY',who(1)+deny(f"INSERT INTO public.disputes(reporter_id,reporter_username,order_id,reason,description,status) VALUES ('{uid(1)}','x','{O3}','r','not mine','open')"))
case('Filing','file as another reporter','buyer','DENY',who(1)+deny(f"INSERT INTO public.disputes(reporter_id,reporter_username,reason,description,status) VALUES ('{uid(2)}','x','r','spoof','open')"))
case('Reads',"read another party's dispute",'non-participant','ALLOW',who(11)+see(f"(SELECT count(*)=0 FROM public.disputes)",'outsider sees disputes'))
case('Reads','read disputes','anon','DENY',who(None,'anon')+deny("PERFORM count(*) FROM public.disputes"))
rows=[]; fails=0
for i,(area,path,caller,expect,sql) in enumerate(C,1):
  script="BEGIN; SET LOCAL statement_timeout='10s';"+who(None)+OWNER+setup+who(None)+sql+" ROLLBACK;"
  r=subprocess.run(['psql','-X','-q','-v','ON_ERROR_STOP=1'],input=script,text=True,capture_output=True)
  open(os.path.join(OUT,f'compat-{i:02d}.log'),'w').write(r.stderr)
  st='PASS' if r.returncode==0 else 'FAIL'; fails+=st=='FAIL'
  rows.append({'area':area,'operation':path,'caller':caller,'expected':expect,'result':st,'detail':' | '.join(l for l in r.stderr.splitlines() if 'ERROR' in l or 'denied:' in l)[:300]})
  print(f"{st} {area:18} {expect:5} {caller:28} {path}" + ('' if st=='PASS' else '  -> '+rows[-1]['detail']))
json.dump(rows,open(os.path.join(OUT,'compat.json'),'w'),indent=1)
print('COMPAT TOTAL',len(C)-fails,'/',len(C)); sys.exit(1 if fails else 0)
