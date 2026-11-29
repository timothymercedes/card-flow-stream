import subprocess,sys,json,os
cols=[c.strip() for c in "id,order_id,stream_id,reporter_id,reporter_username,reported_user_id,reason,description,evidence_urls,status,resolution_note,resolved_by,resolved_at,created_at,messages,stripe_dispute_id,stripe_charge_id,amount_cents,lifecycle_status,rebook_order_id,original_payout_id,refund_payment_intent_id,reconciled_at,reconciliation_notes,escalated_at,escalated_by".split(',')]
q=f"SELECT coalesce(json_agg(row_to_json(t) ORDER BY id),'[]') FROM (SELECT {','.join(cols)} FROM public.disputes) t"
out=subprocess.run(['psql','-X','-At','-c',q],capture_output=True,text=True,check=True).stdout
p=os.path.join(os.environ['OUT'],f'disputes_{sys.argv[1]}.json'); open(p,'w').write(out)
if sys.argv[1]=='after':
  b=json.load(open(os.path.join(os.environ['OUT'],'disputes_before.json'))); a=json.loads(out)
  assert len(b)==len(a)==2, (len(b),len(a)); assert b==a, 'historical dispute fields changed'
  print('HISTORY PASS: 2 rows, 26 original columns identical (updated_at excluded: maintained by app)')
