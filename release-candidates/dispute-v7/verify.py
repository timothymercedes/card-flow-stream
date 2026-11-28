from pathlib import Path
import subprocess, json, hashlib, os
ROOT=Path(__file__).resolve().parent
OUT=Path(os.environ.get('V7_TEST_OUTPUT','/tmp/v7-final')); OUT.mkdir(parents=True,exist_ok=True)
ENV={**os.environ,'PGHOST':str(OUT/'socket'),'PGPORT':'55478','PGUSER':'postgres','PGDATABASE':'postgres','PGSSLMODE':'disable'}
def uid(i): return f'00000000-0000-0000-0000-{i:012d}'
D='20000000-0000-0000-0000-000000000099'
O='10000000-0000-0000-0000-000000000099'
def as_user(i,role='authenticated'):
 return f"RESET ROLE; SET LOCAL ROLE {role}; SELECT set_config('request.jwt.claim.sub','{uid(i)}',true);"
def assertion(expr,msg):
 return f"DO $assert$ BEGIN IF ({expr}) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'ASSERT: {msg}'; END IF; END $assert$;"
def denied(sql,message=None,code=None):
 check= "" if message is None else f"IF position('{message}' in SQLERRM)=0 THEN RAISE; END IF;"
 if code: check += f"IF SQLSTATE <> '{code}' THEN RAISE; END IF;"
 return f"DO $deny$ BEGIN BEGIN {sql}; EXCEPTION WHEN OTHERS THEN {check} RETURN; END; RAISE EXCEPTION 'Expected rejection, but operation succeeded'; END $deny$;"
seed=f"""INSERT INTO public.orders(id,buyer_id,seller_id) VALUES ('{O}','{uid(1)}','{uid(2)}');
INSERT INTO public.disputes(id,order_id,reporter_id,reporter_username,reported_user_id,reason,description,buyer_id,seller_id)
VALUES ('{D}','{O}','{uid(1)}','synthetic-buyer','{uid(2)}','not_received','Isolated synthetic evidence only','{uid(1)}','{uid(2)}');"""
initial=as_user(3)+f"SELECT public.record_initial_dispute_decision('{D}','buyer_favored','Initial finding from isolated test');"
submit=lambda who: as_user(who)+f"SELECT public.submit_dispute_appeal('{D}','Evidence supports reconsideration of this order',ARRAY[]::text[]);"
find_appeal=lambda who: f"(SELECT id FROM public.dispute_appeals WHERE dispute_id='{D}' AND appellant_id='{uid(who)}' ORDER BY appeal_level DESC LIMIT 1)"
assign=lambda who,reviewer: as_user(3)+f"SELECT public.assign_appeal_reviewer({find_appeal(who)},'{uid(reviewer)}','Assigned independently in test');"
decide=lambda who,reviewer,outcome='upheld': as_user(reviewer)+f"SELECT public.record_appeal_decision({find_appeal(who)},'{outcome}','Independent findings confirm this appeal outcome');"
waive=lambda who: as_user(who)+f"SELECT public.submit_appeal_waiver('{D}','I explicitly waive my remaining appeal rights');"
close=as_user(3)+f"SELECT public.close_dispute_formal('{D}','Formal closure after both tracks conclude');"
cases=[]
def add(name,sql,fixture=True): cases.append((name,sql,fixture))
add('01 historical records and counts preserved',"RESET ROLE;"+''.join(assertion(f"(SELECT count(*) FROM public.{t})=1",t+' count changed') for t in ['disputes','dispute_initial_decisions','dispute_appeals','dispute_appeal_decisions','dispute_reviewer_assignments','dispute_appeal_waivers','dispute_reopening_events','dispute_investigation_findings','dispute_closure_events','dispute_internal_notes','dispute_appeal_assignments'])+assertion("(SELECT reason='Original historical reason retained' AND evidence_keys=ARRAY['historical/private/object'] FROM public.dispute_appeals LIMIT 1)",'appeal history changed'),False)
add('02 historical remanded normalization and new outcome constraint',assertion("(SELECT outcome='remanded_for_investigation' AND public_explanation='Original historical remanded finding retained' FROM public.dispute_appeal_decisions LIMIT 1)",'remanded not migrated')+denied("INSERT INTO public.dispute_appeal_decisions(appeal_id,dispute_id,decided_by,decided_by_role,appeal_level,outcome,findings) SELECT id,dispute_id,appellant_id,'admin',1,'remanded','invalid new outcome' FROM public.dispute_appeals LIMIT 1",code='23514'),False)
old=["record_initial_dispute_decision(uuid,text,text,text)","record_appeal_decision(uuid,text,text,text)","assign_appeal_reviewer(uuid,uuid)","submit_appeal_waiver(uuid)"]
add('03 exact legacy RPC removal and callable defaults authorization', ''.join(assertion(f"to_regprocedure('public.{sig}') IS NULL",'legacy signature retained '+sig) for sig in old)+as_user(1)+denied(f"PERFORM public.assign_appeal_reviewer('40000000-0000-0000-0000-000000000001','{uid(1)}')",message='requires administrator')+denied(f"PERFORM public.record_initial_dispute_decision(_dispute_id => '{D}'::uuid,_decision => 'buyer_favored'::text,_public_explanation => 'legacy call'::text,_internal_note => NULL::text)",code='42883')+denied(f"PERFORM public.record_appeal_decision(_appeal_id=>'40000000-0000-0000-0000-000000000001'::uuid,_outcome=>'upheld'::text,_public_explanation=>'legacy call'::text,_internal_note=>NULL::text)",code='42883')+denied(f"PERFORM public.submit_appeal_waiver('{D}'::uuid)",code='42883'))
allowed=["reconcile_dispute_participants(uuid,uuid,uuid,uuid,text)","record_initial_dispute_decision(uuid,text,text,integer,boolean)","submit_dispute_appeal(uuid,text,text[])","assign_appeal_reviewer(uuid,uuid,text)","record_appeal_decision(uuid,text,text,text,integer,boolean)","submit_appeal_waiver(uuid,text)","reopen_dispute_for_investigation(uuid,text,text)","complete_reopened_investigation(uuid,uuid,text,text)","close_dispute_formal(uuid,text)"]
allowed_expr=','.join(f"to_regprocedure('public.{sig}')::oid" for sig in allowed)
add('04 remaining overload grants restricted to exact V7 allowlist', assertion(f"NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE '%dispute%' OR p.proname IN ('assign_appeal_reviewer','record_appeal_decision','submit_appeal_waiver','complete_reopened_investigation')) AND has_function_privilege('authenticated',p.oid,'EXECUTE') AND p.oid NOT IN ({allowed_expr}))",'unexpected authenticated RPC executable')+assertion("NOT EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname LIKE '%dispute%' OR p.proname IN ('assign_appeal_reviewer','record_appeal_decision','submit_appeal_waiver','complete_reopened_investigation')) AND has_function_privilege('anon',p.oid,'EXECUTE'))",'anonymous RPC executable'),False)
write_test=as_user(1)
for table in ['disputes','dispute_initial_decisions','dispute_appeals','dispute_appeal_assignments','dispute_appeal_decisions','dispute_appeal_waivers','dispute_reviewer_assignments','dispute_reopening_events','dispute_investigation_findings','dispute_closure_events','dispute_internal_notes']:
 for command in [f'UPDATE public.{table} SET id=id',f'DELETE FROM public.{table}',f'TRUNCATE public.{table}']:
  write_test+=denied(command,code='42501')
 if table not in ['disputes','dispute_internal_notes']:
  write_test+=denied(f'INSERT INTO public.{table} DEFAULT VALUES',code='42501')
write_test+=denied(f"INSERT INTO public.dispute_internal_notes(dispute_id,author_id,author_role,note) VALUES ('{D}','{uid(1)}','admin','client note')",code='42501')
write_test+=denied(f"INSERT INTO public.disputes(reporter_id,reporter_username,reason,description,status,buyer_appeal_count) VALUES ('{uid(1)}','fixture','test','client counter','open',3)",code='42501')
write_test+=as_user(3)+denied(f"INSERT INTO public.dispute_internal_notes(dispute_id,author_id,author_role,note) VALUES ('{D}','{uid(3)}','admin','direct staff client note')",code='42501')
add('05 direct table and column writes rejected',write_test)
add('06 spoofed session setting cannot modify protected state',as_user(1)+"SELECT set_config('pullbid.internal_dispute_rpc','active',true);"+denied(f"UPDATE public.disputes SET buyer_appeal_count=3,payout_held=false,status='closed' WHERE id='{D}'",code='42501'))
add('07 evidence helper direct execution and caller isolation',as_user(1)+denied(f"PERFORM public.validate_dispute_evidence_objects('{D}','{uid(2)}',ARRAY[]::text[])",code='42501')+initial+as_user(1)+denied(f"PERFORM public.submit_dispute_appeal('{D}','A sufficiently detailed evidence submission',ARRAY['disputes/{D}/{uid(2)}/other.pdf'])",message='not scoped'))
add('08 customer privacy and staff-only history',as_user(1)+assertion('(SELECT count(*) FROM public.dispute_initial_decisions)=1','buyer lost public initial decision')+assertion('(SELECT count(*) FROM public.dispute_internal_notes)=0','buyer sees staff notes')+assertion('(SELECT count(*) FROM public.dispute_appeal_assignments)=0','buyer sees assignments')+assertion('(SELECT count(*) FROM public.dispute_investigation_findings)=0','buyer sees staff findings')+as_user(2)+assertion('(SELECT count(*) FROM public.dispute_initial_decisions)=1','seller lost public initial decision')+assertion('(SELECT count(*) FROM public.dispute_internal_notes)=0','seller sees staff notes')+assertion('(SELECT count(*) FROM public.dispute_appeal_decisions)=0','seller sees buyer appeal decisions')+as_user(3)+assertion('(SELECT count(*) FROM public.dispute_internal_notes)=1','admin lost private history'))
add('09 initial decisions roles and duplication',as_user(10)+denied(f"PERFORM public.record_initial_dispute_decision('{D}','buyer_favored','Initial finding from isolated test')",message='owner is reserved')+as_user(1)+denied(f"PERFORM public.record_initial_dispute_decision('{D}','buyer_favored','Initial finding from isolated test')",message='authorized administrator')+initial+denied(f"PERFORM public.record_initial_dispute_decision('{D}','buyer_favored','Repeated finding from isolated test')",message='already been recorded'))
track=initial
for who,reviewers in [(1,[4,5,10]),(2,[6,7,9])]:
 if who==2: track+='RESET ROLE;'+f"DELETE FROM public.user_roles WHERE user_id='{uid(9)}'; INSERT INTO public.user_roles VALUES ('{uid(9)}','owner');"
 for reviewer in reviewers: track+=submit(who)+assign(who,reviewer)+decide(who,reviewer)
 track+=as_user(who)+denied(f"PERFORM public.submit_dispute_appeal('{D}','Attempted fourth appeal should be rejected')",message='Maximum of 3')
track+='RESET ROLE;'+assertion(f"(SELECT buyer_appeal_count=3 AND seller_appeal_count=3 FROM public.disputes WHERE id='{D}')",'tracks not independently counted')+close
add('10 full independent buyer/seller three-level tracks',track)
reviewer=initial+submit(1)+as_user(3)+denied(f"PERFORM public.assign_appeal_reviewer({find_appeal(1)},'{uid(3)}','initial reviewer reused')",message='initial decision')+assign(1,4)+assign(1,5)+submit(2)+as_user(3)+denied(f"PERFORM public.assign_appeal_reviewer({find_appeal(2)},'{uid(4)}','previous reviewer reused')",message='previously handled')+as_user(4)+denied(f"PERFORM public.record_appeal_decision({find_appeal(1)},'upheld','A sufficiently detailed independent finding')",message='not the assigned')+as_user(3)+f"SELECT set_config('test.cached_appeal_id',({find_appeal(1)})::text,true); RESET ROLE; DELETE FROM public.user_roles WHERE user_id='{uid(5)}';"+as_user(5)+denied(f"PERFORM public.record_appeal_decision(current_setting('test.cached_appeal_id')::uuid,'upheld','A sufficiently detailed independent finding')",message='verified administrator')
add('11 assignment/reassignment independence and role revocation',reviewer)
remand=initial+submit(1)+assign(1,4)+decide(1,4,'remanded_for_investigation')+'RESET ROLE;'+assertion(f"(SELECT investigation_active AND current_reopen_event_id IS NOT NULL FROM public.disputes WHERE id='{D}')",'remand did not activate reopening')+as_user(3)+f"SELECT public.complete_reopened_investigation('{D}',(SELECT current_reopen_event_id FROM public.disputes WHERE id='{D}'),'Investigation evidence has been reviewed','Proceed to explicit closure');"+'RESET ROLE;'+assertion(f"(SELECT payout_held FROM public.orders WHERE id='{O}')",'investigation released payout prematurely')+waive(1)+waive(2)+close
add('12 appeal remand -> investigation -> formal closure',remand)
other='20000000-0000-0000-0000-000000000098'
mult=initial+as_user(3)+denied(f"PERFORM public.close_dispute_formal('{D}','No waiver or exhaustion yet')",message='Both buyer and seller')+waive(1)+waive(2)+'RESET ROLE;'+f"INSERT INTO public.disputes(id,order_id,reporter_id,reporter_username,reason,description,buyer_id,seller_id) VALUES ('{other}','{O}','{uid(1)}','fixture','test','Second dispute on same order','{uid(1)}','{uid(2)}');"+close+'RESET ROLE;'+assertion(f"(SELECT payout_held FROM public.orders WHERE id='{O}')",'sibling dispute payout bypass')+denied(f"UPDATE public.orders SET payout_held=false WHERE id='{O}'",message='remain open')+as_user(3)+f"SELECT public.record_initial_dispute_decision('{other}','buyer_favored','Second dispute independently reviewed');"+as_user(1)+f"SELECT public.submit_appeal_waiver('{other}','I explicitly waive remaining appeals');"+as_user(2)+f"SELECT public.submit_appeal_waiver('{other}','I explicitly waive remaining appeals');"+as_user(3)+f"SELECT public.close_dispute_formal('{other}','Both sides concluded all rights');"+'RESET ROLE;'+assertion(f"(SELECT NOT payout_held FROM public.orders WHERE id='{O}')",'all-closed payout not released')
add('13 closure gates and multi-dispute payout protection',mult)
reopen=initial+waive(1)+waive(2)+close+as_user(3)+f"SELECT public.reopen_dispute_for_investigation('{D}','New information requires investigation','Reconsider the new supporting information');"+'RESET ROLE;'+assertion(f"(SELECT payout_held FROM public.orders WHERE id='{O}')",'reopening did not relock payout')+as_user(3)+denied(f"PERFORM public.close_dispute_formal('{D}','Attempt while investigation active')",message='investigation is active')+f"SELECT public.complete_reopened_investigation('{D}',(SELECT current_reopen_event_id FROM public.disputes WHERE id='{D}'),'New information investigation concluded','Maintain explicit closure');"+close+'RESET ROLE;'+assertion(f"(SELECT count(*) FROM public.dispute_closure_events WHERE dispute_id='{D}')=2",'fresh closure audit not recorded')+assertion(f"(SELECT NOT payout_held FROM public.orders WHERE id='{O}')",'reclosed order still held')+as_user(3)+denied(f"PERFORM public.close_dispute_formal('{D}','Duplicate closure must be rejected')",message='already formally closed')
add('14 reopening relock, investigation, fresh closure and duplicate prevention',reopen)
results=[]
for name,sql,fixture in cases:
 script='BEGIN; SET LOCAL statement_timeout=\'10s\';'+(seed if fixture else '')+sql+'ROLLBACK;'
 (OUT/(name[:2]+'.sql')).write_text(script)
 r=subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1'],input=script,text=True,capture_output=True,env=ENV)
 (OUT/(name[:2]+'.log')).write_text(r.stdout+r.stderr)
 result={'scenario':name,'status':'PASS' if r.returncode==0 else 'FAIL','error':r.stderr.strip()}
 results.append(result); print(name,result['status'],r.stderr[-600:].strip())
report={'postgres_version':'17.12','artifact_sha256':hashlib.sha256((ROOT/'0066_dispute_v7_upgrade_and_security.sql').read_bytes()).hexdigest(),'v5_sha256':hashlib.sha256((ROOT/'v5_actual.sql').read_bytes()).hexdigest(),'results':results}
(OUT/'results.json').write_text(json.dumps(report,indent=2))
print('TOTAL',sum(x['status']=='PASS' for x in results),'/',len(results))

if any(result['status']!='PASS' for result in results): raise SystemExit(1)
