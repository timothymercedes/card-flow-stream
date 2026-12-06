import { describe, expect, it, vi } from 'vitest';
import { personalLookInput, assertPersonalMediaReady, assertPersonalSlotReady } from './personalCustomization';

vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
  return builder;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => new Request('http://localhost:8080') }));
import { savePersonalLook } from './personalCustomization.functions';
import { preparePersonalMedia, removePersonalMedia, savePersonalIdentity } from './personalProfileCandidate.functions';

describe('owner customization handler boundaries (not hosted RLS proof)', () => {
  it('denies absent verified owner before appearance data access',async()=>{const from=vi.fn();const handler=savePersonalLook as unknown as (input:unknown)=>Promise<unknown>;await expect(handler({data:{profile_layout:'classic',profile_cover_position:50},context:{userId:'',supabase:{from}}})).rejects.toThrow('Sign in');expect(from).not.toHaveBeenCalled();});
  it('rejects a direct cross-account appearance mutation before querying',async()=>{const from=vi.fn();const handler=savePersonalLook as unknown as (input:unknown)=>Promise<unknown>;await expect(handler({data:{profile_layout:'classic',profile_cover_position:50,ownerId:'other'},context:{userId:'owner',supabase:{from}}})).rejects.toThrow();expect(from).not.toHaveBeenCalled();});
  it('denies identity owner spoofing and contact/store injection before querying',async()=>{const from=vi.fn();const handler=savePersonalIdentity as unknown as (input:unknown)=>Promise<unknown>;for(const extra of [{user_id:'other'},{full_name:'private'},{banner_url:'store'},{public_location:'not approved'}])await expect(handler({data:{username:'collector',display_name:'Collector',bio:'Journal',audience:'only_me',...extra},context:{userId:'owner',supabase:{from}}})).rejects.toThrow();expect(from).not.toHaveBeenCalled();});
  it('saves social identity only for the caller, preserving account/store and other-user fields',async()=>{
    const sentinels={other:{username:'another',display_name:'Another',bio:'Other bio',audience:'only_me'},account:{full_name:'Private',phone:'private',banner_url:'store-cover',bio:'Store bio'}};
    const draft={username:'collector',display_name:'Collector journal',bio:'Personal only',audience:'only_me'};
    const rows:Record<string,Record<string,unknown>>={owner:{...draft},other:{...sentinels.other}};const targets:string[]=[];const writes:unknown[]=[];
    const db={from:(table:string)=>{let owner='';const q={select:()=>q,eq:(_key:string,id:string)=>{owner=id;targets.push(id);return q;},update:(value:Record<string,unknown>)=>{Object.assign(sentinels.account,value);writes.push({table,value});return q;},upsert:(value:Record<string,unknown>)=>{writes.push({table,value});const id=value['user_id'];if(typeof id==='string')rows[id]={...value};return q;},maybeSingle:async()=>({data:{username:'collector',...sentinels.account},error:null}),single:async()=>({data:rows[owner||'owner'],error:null})};return q;}};
    const handler=savePersonalIdentity as unknown as (input:unknown)=>Promise<unknown>;expect(await handler({data:draft,context:{userId:'owner',supabase:db}})).toMatchObject(draft);expect(writes).toEqual([{table:'personal_social_identities',value:{...draft,user_id:'owner'}}]);expect(targets.every(id=>id==='owner')).toBe(true);expect(rows['other']).toEqual(sentinels.other);expect(sentinels.account).toEqual({full_name:'Private',phone:'private',banner_url:'store-cover',bio:'Store bio'});
  });
  it('rejects target-owner spoofing in the request schema', () => expect(personalLookInput.safeParse({profile_layout:'classic',profile_cover_position:50,ownerId:'other'}).success).toBe(false));
  it('rejects store or contact fields', () => expect(personalLookInput.safeParse({profile_layout:'classic',profile_cover_position:50,banner_url:'store',phone:'private'}).success).toBe(false));
  it('rejects unsupported layout', () => expect(personalLookInput.safeParse({profile_layout:'invented',profile_cover_position:50}).success).toBe(false));
  it('keeps post attachments locked before any database/storage call', async () => {
    const from=vi.fn(); const storage=vi.fn();
    const handler=preparePersonalMedia as unknown as (input:unknown)=>Promise<unknown>;
    await expect(handler({data:{post_id:'p',slot:'post',kind:'image',extension:'jpg'},context:{userId:'owner',supabase:{from,storage}}})).rejects.toThrow('locked');
    expect(from).not.toHaveBeenCalled();expect(storage).not.toHaveBeenCalled();
    expect(assertPersonalMediaReady).toThrow('locked');
  });
  it('lets the owner change their own profile picture and cover, as images only', async () => {
    for(const slot of ['avatar','cover0','cover1','cover2']) expect(()=>assertPersonalSlotReady(slot,'image')).not.toThrow();
    expect(()=>assertPersonalSlotReady('avatar','video')).toThrow('images');
    expect(()=>assertPersonalSlotReady('post','image')).toThrow('locked');
    const inserted:unknown[]=[];
    const db={from:()=>{const q={insert:(v:unknown)=>{inserted.push(v);return q;},select:()=>q,single:async()=>({data:{id:'m1',object_path:'owner/x.jpg'},error:null})};return q;}};
    const handler=preparePersonalMedia as unknown as (input:unknown)=>Promise<unknown>;
    await handler({data:{post_id:null,slot:'cover0',kind:'image',extension:'jpg'},context:{userId:'owner',supabase:db}});
    expect(inserted).toHaveLength(1);
    expect(inserted[0]).toMatchObject({user_id:'owner',slot:'cover0',kind:'image',post_id:null});
    await expect(handler({data:{post_id:null,slot:'avatar',kind:'image',extension:'mp4'},context:{userId:'owner',supabase:db}})).rejects.toThrow('JPG');
  });
  it('removes only the caller\'s own picture row and still refuses post attachments', async () => {
    const eqs:[string,string][]=[];
    const make=(slot:string)=>({from:()=>{const q={select:()=>q,eq:(k:string,v:string)=>{eqs.push([k,v]);return q;},single:async()=>({data:{id:'m1',object_path:'owner/x.jpg',slot},error:null})};return q;},storage:{from:()=>({remove:vi.fn(async()=>({data:[],error:null}))})}});
    const handler=removePersonalMedia as unknown as (input:unknown)=>Promise<unknown>;
    await expect(handler({data:{id:'m1'},context:{userId:'owner',supabase:make('post')}})).rejects.toThrow('locked');
    expect(eqs).toContainEqual(['user_id','owner']);
  });
  it('saves and reads back only the verified caller, leaving another account untouched', async () => {
    const rows:Record<string,unknown>={owner:{profile_layout:'classic',profile_cover_position:50},other:{profile_layout:'compact',profile_cover_position:20}};
    const targets:string[]=[];
    const db={from:()=>{
      let patch:unknown;let target='';
      const query={update:(value:unknown)=>{patch=value;return query;},eq:(_column:string,id:string)=>{target=id;targets.push(id);return query;},select:()=>query,single:async()=>{if(patch)rows[target]=patch;return {data:rows[target],error:null};}};
      return query;
    }};
    const handler=savePersonalLook as unknown as (input:unknown)=>Promise<unknown>;
    expect(await handler({data:{profile_layout:'centered',profile_cover_position:75},context:{userId:'owner',supabase:db}})).toEqual({profile_layout:'centered',profile_cover_position:75});
    expect(targets).toEqual(['owner','owner']);expect(rows['other']).toEqual({profile_layout:'compact',profile_cover_position:20});
  });
  it('does not report success when readback differs', async () => {
    const query={update:()=>query,eq:()=>query,select:()=>query,single:async()=>({data:{profile_layout:'classic',profile_cover_position:50},error:null})};
    const handler=savePersonalLook as unknown as (input:unknown)=>Promise<unknown>;
    await expect(handler({data:{profile_layout:'centered',profile_cover_position:75},context:{userId:'owner',supabase:{from:()=>query}}})).rejects.toThrow('verified');
  });
});