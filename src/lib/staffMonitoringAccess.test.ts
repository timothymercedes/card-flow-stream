import { describe,it,expect,vi } from 'vitest';
vi.mock('@tanstack/react-start',()=>({createServerFn:()=>{const b={middleware:()=>b,inputValidator:()=>b,handler:(fn:unknown)=>fn};return b;}}));
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
import { readOwnerStaffActivity } from './staffMonitoring.functions';
const call=readOwnerStaffActivity as unknown as (args: {data:{page:number};context:{userId:string;supabase:unknown}})=>Promise<unknown>;
describe('owner-only monitoring API',()=>{
 it.each(['admin','moderator','support','user'])('denies %s before reading any records',async role=>{const from=vi.fn();await expect(call({data:{page:0},context:{userId:role,supabase:{rpc:async()=>({data:false,error:null}),from}}})).rejects.toThrow('Owner account required');expect(from).not.toHaveBeenCalled();});
 it('fails closed when role verification errors',async()=>{const from=vi.fn();await expect(call({data:{page:0},context:{userId:'owner',supabase:{rpc:async()=>({data:true,error:'failed'}),from}}})).rejects.toThrow('Access denied');expect(from).not.toHaveBeenCalled();});
 it('owner reads only through caller-authorized database client',async()=>{const q={select:()=>q,order:()=>q,range:async()=>({data:[],error:null,count:0})};const from=vi.fn(()=>q);expect(await call({data:{page:0},context:{userId:'owner',supabase:{rpc:async()=>({data:true,error:null}),from}}})).toEqual({owner:true,trackingAvailable:false,rows:[],total:0});expect(from).toHaveBeenCalledWith('staff_private_access_log');});
});
