// Executes the app's actual adapters against the throwaway local data API only.
import { createHmac } from 'node:crypto';
import { PostgrestClient } from '/dev-server/node_modules/@supabase/postgrest-js';
import { loadMemberDrafts, saveMemberDraft, removeMemberDraft, type DraftDb, type MemberDraftInput } from './memberDrafts';
const url = process.env['API_URL'], secret = process.env['JWT_SECRET'];
if (!url || !secret || !url.startsWith('http://127.0.0.1:')) throw new Error('Local rehearsal API required');
const b64 = (value: string | Buffer) => Buffer.from(value).toString('base64url');
function client(role: string, sub?: string): DraftDb {
  const body = `${b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64(JSON.stringify({ role, ...(sub ? { sub } : {}), exp: Math.floor(Date.now()/1000)+600 }))}`;
  const jwt = `${body}.${b64(createHmac('sha256', secret as string).update(body).digest())}`;
  return new PostgrestClient(url as string, { headers: { Authorization: `Bearer ${jwt}` } }) as unknown as DraftDb;
}
let count = 0, failed = 0;
function check(name: string, got: unknown, want: unknown) {
  ++count; const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) ++failed;
  console.log(`${ok ? 'PASS' : 'FAIL'} APP ${name}${ok ? '' : ` -> ${JSON.stringify(got)}`}`);
}
const actor='cccccccc-0000-4000-8000-0000000000c1', other='dddddddd-0000-4000-8000-0000000000d1';
const first=client('authenticated',actor), second=client('authenticated',actor), outsider=client('authenticated',other);
const d: MemberDraftInput={ id:'cccccccc-0000-4000-8000-000000000010',kind:'post',fields:{caption:'Private account draft'},version:0,requestId:'cccccccc-0000-4000-8000-000000000011' };
const phase=process.env['PHASE'];
if(phase==='before' || phase==='closed') {
  check(`${phase}: read is unavailable`,(await loadMemberDrafts(first)).status,'unavailable');
  check(`${phase}: save is unavailable`,(await saveMemberDraft(first,d)).status,'unavailable');
} else if(phase==='reopened') {
  const rows=await loadMemberDrafts(first);check('reopened preserves removal',rows.status==='ok'?rows.value:rows,[]);
} else {
  check('empty owner list',await loadMemberDrafts(first),{status:'ok',value:[]});
  const saved=await saveMemberDraft(first,d);check('save succeeds',saved.status,'ok');
  check('retry does not duplicate',await saveMemberDraft(first,d),saved);
  const read=await loadMemberDrafts(second);check('second device reads same details',read.status==='ok'?read.value[0]?.fields:null,d.fields);
  check('other member sees no draft',await loadMemberDrafts(outsider),{status:'ok',value:[]});
  check('guest cannot read',(await loadMemberDrafts(client('anon'))).status,'unavailable');
  const updated={...d,fields:{caption:'Edited on device two'},version:1,requestId:'cccccccc-0000-4000-8000-000000000012'};
  check('second device saves revision',(await saveMemberDraft(second,updated)).status,'ok');
  check('first device stale save conflicts',(await saveMemberDraft(first,{...d,requestId:'cccccccc-0000-4000-8000-000000000013'})).status,'conflict');
  check('other member cannot remove',(await removeMemberDraft(outsider,d.id,2)),{status:'ok',value:false});
  check('stale remove conflicts',(await removeMemberDraft(first,d.id,1)).status,'conflict');
  check('owner removes current revision',await removeMemberDraft(second,d.id,2),{status:'ok',value:true});
  check('late save cannot revive',(await saveMemberDraft(second,updated)).status,'conflict');
  check('removed list empty',await loadMemberDrafts(first),{status:'ok',value:[]});
}
console.log(`APP ${phase}: ${count-failed}/${count} passed`);process.exit(failed?1:0);