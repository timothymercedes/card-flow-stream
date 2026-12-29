import json,os,urllib.request,urllib.error
from pathlib import Path
session=json.loads(Path('/root/.cache/lovable-auth/session.json').read_text())['session']
url=os.environ['SUPABASE_URL'].rstrip('/')+'/rest/v1/orders?id=eq.00000000-0000-0000-0000-000000000000&select=id'
headers={'apikey':os.environ['SUPABASE_PUBLISHABLE_KEY'],'Authorization':'Bearer '+session['access_token'],'Content-Type':'application/json','Prefer':'return=representation'}
for payload in [{'description':'No-op permission rehearsal'},{'shipment_verified_at':None}]:
 req=urllib.request.Request(url,data=json.dumps(payload).encode(),headers=headers,method='PATCH')
 try:
  with urllib.request.urlopen(req) as r: print('Live API nonexistent-order update:',r.status,r.read().decode())
 except urllib.error.HTTPError as e: print('Live API nonexistent-order update refused:',e.code,e.read().decode())
