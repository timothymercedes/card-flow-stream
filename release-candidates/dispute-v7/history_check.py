from pathlib import Path
import json, os, subprocess, sys
out=Path(os.environ['V7_TEST_OUTPUT'])
tables=['disputes','dispute_initial_decisions','dispute_appeals','dispute_appeal_decisions','dispute_reviewer_assignments','dispute_appeal_waivers','dispute_reopening_events','dispute_investigation_findings','dispute_closure_events','dispute_internal_notes']
def read():
 result={}
 for table in tables:
  raw=subprocess.check_output(['psql','-X','-A','-t','-v','ON_ERROR_STOP=1','-c',f"SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY id),'[]'::jsonb) FROM public.{table} t"],text=True)
  result[table]=json.loads(raw)
 return result
if sys.argv[1]=='before':
 (out/'history-before.json').write_text(json.dumps(read(),indent=2))
else:
 before=json.loads((out/'history-before.json').read_text()); after=read()
 for table,rows in before.items():
  assert len(rows)==len(after[table]),f'{table}: count changed'
  for old,new in zip(rows,after[table]):
   for key,value in old.items():
    expected='remanded_for_investigation' if table=='dispute_appeal_decisions' and key=='outcome' and value=='remanded' else value
    assert new.get(key)==expected,f'{table}:{old["id"]} original {key} changed'
 (out/'history-after.json').write_text(json.dumps(after,indent=2))
 (out/'history-preservation.log').write_text('PASS: all original row IDs, field values and counts preserved across 10 actual V5 tables; only approved remanded outcome normalization differs.\n')
 print('PASS: all original historical columns and counts preserved')
