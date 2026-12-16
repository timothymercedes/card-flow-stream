import {beforeEach,describe,it,expect,vi} from 'vitest';
const state=vi.hoisted(()=>({unlocked:false,error:null as {code:string}|null,userId:'staff' as string|null,roles:['admin'],reads:[] as string[]}));
function query(table:string){state.reads.push(table);const data=table==='user_roles'?state.roles.map(role=>({role})):[];const q:any={select:()=>q,eq:()=>q,in:()=>q,order:()=>q,limit:()=>q,maybeSingle:async()=>({data:null,error:null}),then:(f:any)=>Promise.resolve({data,error:null}).then(f)};return q;}
vi.mock('@tanstack/react-start',()=>({createServerFn:()=>{let validator:any=(v:any)=>v;const b:any={middleware:()=>b,inputValidator:(v:any)=>{validator=v;return b;},handler:(h:any)=>async(input:any)=>{if(!state.userId)throw new Error('Unauthorized');return h({data:validator(input.data),context:{userId:state.userId,supabase:{from:query,rpc:async()=>({data:state.unlocked,error:state.error})}}});}};return b;}}));
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{from:query}}));
import {listReportsFn,updateReportStatusFn,assignReportToMeFn,listDisputesFn,updateDisputeLifecycleFn} from './moderation.functions';
const id='11111111-1111-4111-8111-111111111111';
beforeEach(()=>{state.unlocked=false;state.error=null;state.userId='staff';state.roles=['admin'];state.reads=[];});
const calls=[()=>listReportsFn({data:{}}),()=>updateReportStatusFn({data:{reportId:id,status:'investigating'}}),()=>assignReportToMeFn({data:{reportId:id}}),()=>listDisputesFn({data:{}}),()=>updateDisputeLifecycleFn({data:{disputeId:id,lifecycle:'under_review'}})];
describe('actual report and dispute handlers',()=>{
 it.each(calls.map((call,i)=>({call,i})))('locked staff cannot call handler $i directly',async({call})=>{await expect(call()).rejects.toThrow('Enter your staff authorization code');expect(state.reads).toEqual(['user_roles']);});
 it('missing unlock schema cannot bypass the server check',async()=>{state.error={code:'PGRST202'};await expect(calls[1]!()).rejects.toThrow('Enter your staff authorization code');});
 it('a verified unlock permits report and dispute reads',async()=>{state.unlocked=true;expect(await calls[0]!()).toEqual({rows:[]});expect(await calls[3]!()).toEqual({rows:[]});expect(state.reads).toContain('moderation_reports');expect(state.reads).toContain('disputes');});
 it('unlock does not substitute for a staff role',async()=>{state.unlocked=true;state.roles=[];await expect(calls[1]!()).rejects.toThrow('forbidden');});
 it('signed-out requests are rejected',async()=>{state.userId=null;await expect(calls[1]!()).rejects.toThrow('Unauthorized');expect(state.reads).toEqual([]);});
});
