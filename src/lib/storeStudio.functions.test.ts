import { describe,it,expect,vi } from 'vitest';
vi.mock('@tanstack/react-start',()=>({createServerFn:()=>{
  const builder={middleware:()=>builder,inputValidator:()=>builder,handler:(fn:unknown)=>fn};return builder;
}}));
vi.mock('@/integrations/supabase/auth-middleware',()=>({requireSupabaseAuth:{}}));
import { saveStoreBranding } from './storeStudio.functions';
const item='11111111-1111-4111-8111-111111111111';
const patch={bio:'Store biography',accent_color:'#10b981',social_links:{website:'https://example.org/'},featured_listing_ids:[item]};
const handler=saveStoreBranding as unknown as (input:unknown)=>Promise<Record<string,unknown>>;
function fixture({eligible=true,mismatch=false,writeError=false,renameError=false,nameMismatch=false}={}){
  const other={bio:'Another seller',banner_url:'other-banner',avatar_url:'other-personal',shop_name:'Other Shop'};
  const rows:Record<string,Record<string,unknown>>={owner:{...patch,shop_name:'Original Shop',store_logo_url:null,banner_url:null,avatar_url:'personal-avatar',profile_layout:'centered'},other};
  const writes:Record<string,unknown>[]=[];const targets:string[]=[];const rpcCalls:{name:string;args:Record<string,unknown>}[]=[];
  const db={
    storage:{from:()=>({getPublicUrl:(path:string)=>({data:{publicUrl:`https://storage.example/public/${path}`}})})},
    rpc:async(name:string,args:Record<string,unknown>)=>{
      rpcCalls.push({name,args});
      if(renameError)return {data:null,error:{message:'Shop name can only be changed once'}};
      if(!nameMismatch)Object.assign(rows.owner??{},{shop_name:args['_new_name']});
      return {data:{ok:true},error:null};
    },
    from:(table:string)=>{
      let target='',changes:Record<string,unknown>|undefined;
      const q={
        select:()=>q,
        eq:(key:string,value:string)=>{if(key==='id'){target=value;targets.push(value);}return q;},
        in:()=>q,is:()=>q,gt:()=>q,not:()=>q,
        update:(value:Record<string,unknown>)=>{changes=value;return q;},
        single:async()=>({data:mismatch&&writes.length?{...rows[target],bio:'wrong'}:rows[target],error:null}),
        then:(resolve:(value:unknown)=>unknown)=>{
          if(changes&&!writeError){writes.push(changes);Object.assign(rows[target]??{},changes);}
          return Promise.resolve(resolve({data:table==='listings'?(eligible?[{id:item,auction_status:'active',is_auction:false}]:[]):null,error:writeError?{message:'denied'}:null}));
        },
      };
      return q;
    },
  };
  return {db,rows,writes,targets,other,rpcCalls};
}
describe('direct store handler denial and readback — isolated mocks, not hosted RLS certification',()=>{
  it('denies absent verified owner before querying',async()=>{const from=vi.fn();await expect(handler({data:patch,context:{userId:'',supabase:{from}}})).rejects.toThrow('Sign in');expect(from).not.toHaveBeenCalled();});
  it('rejects another seller target in a direct request before any data access',async()=>{const from=vi.fn();await expect(handler({data:{...patch,shop_name:'Other Shop',ownerId:'other'},context:{userId:'owner',supabase:{from}}})).rejects.toThrow();expect(from).not.toHaveBeenCalled();});
  it('rejects personal, rename-counter or reputation field injection',async()=>{const f=fixture();for(const extra of [{avatar_url:'private'},{profile_layout:'compact'},{shop_name_changes:0},{seller_rating:5}])await expect(handler({data:{...patch,...extra},context:{userId:'owner',supabase:f.db}})).rejects.toThrow();expect(f.writes).toEqual([]);expect(f.rpcCalls).toEqual([]);});
  it('denies another owner’s media URL before writing',async()=>{const f=fixture();await expect(handler({data:{...patch,banner_url:'https://storage.example/public/other/banner-a.jpg'},context:{userId:'owner',supabase:f.db}})).rejects.toThrow('scoped');expect(f.writes).toEqual([]);});
  it('denies other-owner/unpublished featured IDs before writing',async()=>{const f=fixture({eligible:false});await expect(handler({data:patch,context:{userId:'owner',supabase:f.db}})).rejects.toThrow('eligible');expect(f.writes).toEqual([]);});
  it('saves and reads only the caller and preserves personal/other seller data',async()=>{const f=fixture();const result=await handler({data:patch,context:{userId:'owner',supabase:f.db}});expect(result['bio']).toBe('Store biography');expect(f.targets).toEqual(['owner','owner','owner']);expect(f.rows['other']).toEqual(f.other);expect(result['avatar_url']).toBe('personal-avatar');expect(result['profile_layout']).toBe('centered');expect(f.writes).toEqual([patch]);expect(f.rpcCalls).toEqual([]);});
  it('uses only the existing caller-derived rename RPC for a shop-name change',async()=>{const f=fixture();const result=await handler({data:{...patch,shop_name:'New Shop'},context:{userId:'owner',supabase:f.db}});expect(result['shop_name']).toBe('New Shop');expect(f.rpcCalls).toEqual([{name:'change_shop_name',args:{_new_name:'New Shop'}}]);expect(f.writes).toEqual([patch]);expect(f.writes[0]).not.toHaveProperty('shop_name');expect(f.rows['other']).toEqual(f.other);});
  it('does not invoke the rename RPC for an unchanged shop name',async()=>{const f=fixture();await handler({data:{...patch,shop_name:'Original Shop'},context:{userId:'owner',supabase:f.db}});expect(f.rpcCalls).toEqual([]);});
  it('stops before branding writes when the existing rename rules deny a change',async()=>{const f=fixture({renameError:true});await expect(handler({data:{...patch,shop_name:'New Shop'},context:{userId:'owner',supabase:f.db}})).rejects.toThrow('only be changed once');expect(f.writes).toEqual([]);expect(f.rows['owner']?.['shop_name']).toBe('Original Shop');});
  it('does not report success when shop-name readback differs',async()=>{const f=fixture({nameMismatch:true});await expect(handler({data:{...patch,shop_name:'New Shop'},context:{userId:'owner',supabase:f.db}})).rejects.toThrow('shop name could not be verified');});
  it('fails on write denial instead of reporting success',async()=>{const f=fixture({writeError:true});await expect(handler({data:{...patch,featured_listing_ids:[]},context:{userId:'owner',supabase:f.db}})).rejects.toThrow('save failed');expect(f.writes).toEqual([]);});
  it('fails on mismatching readback',async()=>{const f=fixture({mismatch:true});await expect(handler({data:patch,context:{userId:'owner',supabase:f.db}})).rejects.toThrow('verified');});
});
