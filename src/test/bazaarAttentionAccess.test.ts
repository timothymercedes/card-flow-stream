import {beforeEach,describe,it,expect,vi} from 'vitest';
const state=vi.hoisted(()=>({calls:0,error:null as unknown,count:275}));
vi.mock('@tanstack/react-start',()=>({createServerFn:()=>{const b:any={middleware:()=>b,inputValidator:()=>b,handler:(h:any)=>h};return b;}}));
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
vi.mock('@/integrations/supabase/client.server',()=>({supabaseAdmin:{from:()=>{state.calls++;const q:any={select:()=>q,is:async()=>({count:state.count,error:state.error})};return q;}}}));
import {getBazaarExceptionCount} from '@/lib/bazaarFulfillment.functions';
const read=(allowed:boolean)=>(getBazaarExceptionCount as any)({context:{supabase:{rpc:async()=>allowed?{data:{exceptions:Array(50).fill({})},error:null}:{data:null,error:{message:'Owner access required'}}}}});
describe('Owner Bazaar attention uses the existing authorized projection',()=>{
 beforeEach(()=>{state.calls=0;state.error=null;state.count=275;});
 it('never reads private counts when the existing Owner projection refuses access',async()=>{expect(await read(false)).toEqual({count:null,error:true});expect(state.calls).toBe(0);});
 it('uses the exact unresolved count, not the truncated exception list',async()=>{expect(await read(true)).toEqual({count:275,error:false});expect(state.calls).toBe(1);});
 it('a failed count remains unknown rather than zero',async()=>{state.error={message:'unavailable'};expect(await read(true)).toEqual({count:null,error:true});});
});
