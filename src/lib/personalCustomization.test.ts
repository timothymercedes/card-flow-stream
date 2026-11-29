import { describe, expect, it, vi } from 'vitest';
import { personalLookInput, assertPersonalMediaReady } from './personalCustomization';

vi.mock('@tanstack/react-start', () => ({ createServerFn: () => {
  const builder = { middleware: () => builder, inputValidator: () => builder, handler: (fn: unknown) => fn };
  return builder;
} }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
vi.mock('@tanstack/react-start/server', () => ({ getRequest: () => new Request('http://localhost:8080') }));
import { savePersonalLook } from './personalCustomization.functions';
import { preparePersonalMedia, removePersonalMedia } from './personalProfileCandidate.functions';

describe('owner customization handler boundaries (not hosted RLS proof)', () => {
  it('rejects target-owner spoofing in the request schema', () => expect(personalLookInput.safeParse({profile_layout:'classic',profile_cover_position:50,ownerId:'other'}).success).toBe(false));
  it('rejects store or contact fields', () => expect(personalLookInput.safeParse({profile_layout:'classic',profile_cover_position:50,banner_url:'store',phone:'private'}).success).toBe(false));
  it('rejects unsupported layout', () => expect(personalLookInput.safeParse({profile_layout:'invented',profile_cover_position:50}).success).toBe(false));
  it('refuses media before any database/storage call', async () => {
    const from=vi.fn(); const storage=vi.fn();
    const ctx={userId:'owner',supabase:{from,storage}};
    for(const fn of [preparePersonalMedia,removePersonalMedia]) {
      const handler=fn as unknown as (input:unknown)=>Promise<unknown>;
      await expect(handler({data:{id:'other-media'},context:ctx})).rejects.toThrow('locked');
    }
    expect(from).not.toHaveBeenCalled();expect(storage).not.toHaveBeenCalled();
    expect(assertPersonalMediaReady).toThrow('locked');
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