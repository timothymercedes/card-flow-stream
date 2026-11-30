import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { canSeePhoto, photoPrivacyInput, profilePhotos, normalizedPhotoVisibility } from './personalPhotoPrivacy';
vi.mock('@tanstack/react-start', () => ({ createServerFn: () => { const b = { middleware: () => b, inputValidator: () => b, handler: (fn: unknown) => fn }; return b; } }));
vi.mock('@/integrations/supabase/auth-middleware', () => ({ requireSupabaseAuth: {} }));
import { savePersonalPhotoPrivacy } from './personalPhotoPrivacy.functions';
const id = '11111111-1111-4111-8111-111111111111';
const handler = savePersonalPhotoPrivacy as unknown as (input: unknown) => Promise<unknown>;

describe('per-photo privacy boundary', () => {
  it.each(['friend','follower','member','guest','blocked'] as const)('Private photo denies %s', tier => expect(canSeePhoto(tier, 'only_me', 'public')).toBe(false));
  it('owner retains the Private photo and public does not widen a parent', () => {
    expect(canSeePhoto('owner','only_me','only_me')).toBe(true);
    expect(canSeePhoto('guest','public','only_me')).toBe(false);
    expect(canSeePhoto('member','public','followers')).toBe(false);
    expect(canSeePhoto('follower','public','followers')).toBe(true);
  });
  it('unknown privacy fails closed rather than silently becoming Public', () => {
    expect(normalizedPhotoVisibility(undefined)).toBeNull();
    expect(canSeePhoto('guest', undefined, 'public')).toBe(false);
  });
  it('Photos includes profile pictures and post images, excluding videos, orphan rows and duplicates', () => {
    const photo = { id:'photo',slot:'post',kind:'image',post_id:'post' };
    const result=profilePhotos([photo,photo,{...photo,id:'avatar',slot:'avatar',post_id:null},{...photo,id:'video',kind:'video'},{...photo,id:'orphan',post_id:'missing'}],[{id:'post'}]);
    expect(result.map(m=>m.id)).toEqual(['photo','avatar']);
  });
  it('rejects actor/path/parent injection in photo requests', () => {
    for(const extra of [{user_id:'another'},{post_id:id},{object_path:'another/photo'}]) expect(photoPrivacyInput.safeParse({id,photo_visibility:'public',...extra}).success).toBe(false);
  });
});

function fixture({rpcError=false,mismatch=false,owner='owner'}={}) {
  const calls: { name:string; args:unknown }[]=[];
  const targets:string[]=[];
  const db={rpc:async(name:string,args:unknown)=>{calls.push({name,args});return {error:rpcError?{}:null};},from:()=>{
    const q={select:()=>q,eq:(_key:string,value:string)=>{targets.push(value);return q;},maybeSingle:async()=>({data:owner==='owner'?{id,user_id:'owner',post_id:'post',slot:'post',kind:'image',photo_visibility:mismatch?'public':'only_me'}:null,error:null})};return q;
  }};
  return {db,calls,targets};
}
describe('owner photo save and checked readback — mocks only', () => {
  it('does not access storage or mutate another binding; saves only the selected photo',async()=>{
    const f=fixture();
    expect(await handler({data:{id,photo_visibility:'only_me'},context:{userId:'owner',supabase:f.db}})).toEqual({id,photo_visibility:'only_me'});
    expect(f.calls).toEqual([{name:'set_personal_photo_visibility',args:{_media_id:id,_visibility:'only_me'}}]);
    expect(f.targets).toEqual([id,'owner']);
  });
  it('refuses a missing caller before any database request',async()=>{
    const f=fixture(); await expect(handler({data:{id,photo_visibility:'only_me'},context:{userId:'',supabase:f.db}})).rejects.toThrow('Sign in'); expect(f.calls).toEqual([]);
  });
  it('missing migration or RPC denial is not reported as saved',async()=>{
    const f=fixture({rpcError:true}); await expect(handler({data:{id,photo_visibility:'only_me'},context:{userId:'owner',supabase:f.db}})).rejects.toThrow('Nothing has been changed'); expect(f.targets).toEqual([]);
  });
  it('mismatched readback or other-account row fails, never optimistic success',async()=>{
    for(const f of [fixture({mismatch:true}),fixture({owner:'other'})]) await expect(handler({data:{id,photo_visibility:'only_me'},context:{userId:'owner',supabase:f.db}})).rejects.toThrow('verified');
  });
});
describe('separate unapplied photo migration contract',()=>{
  const sql=readFileSync('release-candidates/profile-mobile/0073_personal_photo_privacy.sql','utf8');
  it('preserves historical parent privacy and exposes no nonowner storage SELECT',()=>{
    expect(sql.includes("DEFAULT 'inherit'")).toBe(true);
    expect(sql.includes('AS RESTRICTIVE FOR SELECT TO PUBLIC')).toBe(true);
    expect(sql.includes("(storage.foldername(name))[1]=auth.uid()::text")).toBe(true);
    expect(/UPDATE storage\.buckets|DELETE FROM|ALTER TABLE public\.posts/i.test(sql)).toBe(false);
  });
  it('guards current owner and changes only one photo column',()=>{
    expect(sql.includes('public.is_user_suspended(auth.uid())')).toBe(true);
    expect(sql.includes('WHERE id=_media_id AND user_id=auth.uid() FOR UPDATE')).toBe(true);
    expect(sql.includes('SET photo_visibility=_visibility WHERE id=m.id AND user_id=auth.uid()')).toBe(true);
    expect(sql.includes('ADD COLUMN IF NOT EXISTS')).toBe(true);
  });
});