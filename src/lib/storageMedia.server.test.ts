import {describe,it,expect} from 'vitest';
import {serveStorageMedia} from './storageMedia.server';
const id='11111111-1111-4111-8111-111111111111';
function fixture(kind='vault',viewer:string|null='member'){
 let visible=true,active=true,downloaded=0;
 const rows:Record<string,any[]>={storage_media_bindings:[{parent_table:kind==='order'?'orders':'vault_cards',parent_id:id,bucket_id:kind==='order'?'order-snapshots':'vault-images',object_path:kind==='order'?'seller/front.jpg':'owner/front.jpg'}],vault_cards:[{id,user_id:'owner',visibility:'public',image_url:'https://ours.test/storage/v1/object/public/vault-images/owner/front.jpg'}],orders:[{id,buyer_id:'buyer',seller_id:'seller',item_image_url:'https://ours.test/storage/v1/object/public/order-snapshots/seller/front.jpg'}]};
 const admin:any={rpc:async()=>({data:visible,error:null}),from:(table:string)=>{let data=rows[table]??[];const q:any={select:()=>q,eq:(k:string,v:any)=>{data=data.filter(r=>r[k]===v);return q;},in:()=>q,limit:()=>q,maybeSingle:async()=>({data:data[0]??null,error:null}),then:(f:any)=>Promise.resolve({data,error:null}).then(f)};return q;},storage:{from:()=>({download:async()=>{downloaded++;return{data:new Blob(['private'],{type:'image/jpeg'}),error:null};}})}};
 const deps={admin,caller:admin,viewer,roles:[] as string[],origin:'https://ours.test',active:async()=>active};
 const req=new Request(`https://app.test/api/storage-media?kind=${kind}&id=${id}&slot=${kind==='order'?'item_image_url':'image_url'}`,{method:'POST'});
 return{deps,req,setVisible:(v:boolean)=>visible=v,setActive:(v:boolean)=>active=v,downloaded:()=>downloaded,admin,rows};
}
describe('record authorized private bytes',()=>{
 it('unattached AI originals are previewed only by their uploader',async()=>{const f=fixture('vault','owner');f.rows['storage_media_bindings']=[];const req=new Request('https://app.test/api/storage-media?bucket=vault-images&path=owner%2Ffront.jpg');expect((await serveStorageMedia(req,f.deps)).status).toBe(200);f.deps.viewer='stranger';expect((await serveStorageMedia(req,f.deps)).status).toBe(404);});
 it('a staging preview stops after a private record takes ownership',async()=>{const f=fixture('vault','owner');f.rows['storage_media_bindings']=[];f.admin.storage.from=()=>({download:async()=>{f.rows['storage_media_bindings']=[{parent_table:'vault_cards',parent_id:id,bucket_id:'vault-images',object_path:'owner/front.jpg'}];return {data:new Blob(['private'],{type:'image/jpeg'}),error:null};}});const req=new Request('https://app.test/api/storage-media?bucket=vault-images&path=owner%2Ffront.jpg');expect((await serveStorageMedia(req,f.deps)).status).toBe(404);});
 it('public Vault display sends binary no-store bytes without signed links',async()=>{const f=fixture();const r=await serveStorageMedia(f.req,f.deps);expect(r.status).toBe(200);expect(await r.text()).toBe('private');expect(r.headers.get('cache-control')).toContain('no-store');expect(r.headers.get('cdn-cache-control')).toBe('no-store');});
 it('public-to-private change denies every new request',async()=>{const f=fixture();expect((await serveStorageMedia(f.req,f.deps)).status).toBe(200);f.setVisible(false);expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);expect(f.downloaded()).toBe(1);});
 it('visibility changing during storage latency denies delivery',async()=>{const f=fixture();f.admin.storage.from=()=>({download:async()=>{f.setVisible(false);return{data:new Blob(['private'],{type:'image/jpeg'}),error:null};}});expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);});
 it('inactive viewers never receive bytes',async()=>{const f=fixture();f.setActive(false);expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);expect(f.downloaded()).toBe(0);});
 it.each(['buyer','seller'])('order %s receives its own snapshot',async(viewer)=>{const f=fixture('order',viewer);expect((await serveStorageMedia(f.req,f.deps)).status).toBe(200);});
 it.each([null,'other'])('order stranger %s is denied before download',async(viewer)=>{const f=fixture('order',viewer);expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);expect(f.downloaded()).toBe(0);});
 it('unassigned staff do not inherit order snapshot access',async()=>{const f=fixture('order','staff');f.deps.roles=['admin'];expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);});
});

describe('earlier pictures kept in a member\'s Photos',()=>{
 const OWNER='22222222-2222-4222-8222-222222222222';
 function history(row:Record<string,unknown>,viewer:string|null=null,profile:Record<string,unknown>={}){
  const f=fixture('vault',viewer);
  f.rows['storage_media_bindings']=[];
  f.rows['member_media_history']=[{user_id:OWNER,kind:'profile_picture',bucket:'avatars',object_path:`${OWNER}/avatar-1.jpg`,visibility:'public',is_current:false,...row}];
  f.rows['profiles']=[{id:OWNER,is_seller:false,seller_status:'none',...profile}];
  f.rows['account_deactivations']=[];f.rows['user_blocks']=[];
  const from=f.admin.from;f.admin.from=(t:string)=>{const q=from(t);q.or=()=>q;return q;};
  const r=f.rows['member_media_history']![0]!;
  const req=new Request(`https://app.test/api/storage-media?bucket=${r.bucket}&path=${encodeURIComponent(r.object_path)}`,{method:'POST'});
  return{...f,req};
 }
 it('a signed-out visitor opens a replaced profile picture the member left public',async()=>{const f=history({});expect((await serveStorageMedia(f.req,f.deps)).status).toBe(200);});
 it('a hidden picture is refused to everyone but its owner',async()=>{const f=history({visibility:'private'});expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);expect(f.downloaded()).toBe(0);f.deps.viewer=OWNER;expect((await serveStorageMedia(f.req,f.deps)).status).toBe(200);});
 it('a picture with no history record is refused',async()=>{const f=history({});f.rows['member_media_history']=[];expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);});
 it('an earlier store logo opens only while the store is public',async()=>{
  const row={kind:'store_logo',bucket:'listing-images',object_path:`${OWNER}/store-logo-1.jpg`};
  const closed=history(row);expect((await serveStorageMedia(closed.req,closed.deps)).status).toBe(404);
  const open=history(row,null,{is_seller:true,seller_status:'approved'});expect((await serveStorageMedia(open.req,open.deps)).status).toBe(200);
 });
 it('a deactivated member\'s earlier pictures are refused',async()=>{const f=history({});f.rows['account_deactivations']=[{user_id:OWNER}];expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);});
 it('a picture recorded under another member\'s folder is refused',async()=>{const f=history({object_path:'33333333-3333-4333-8333-333333333333/avatar-1.jpg'});expect((await serveStorageMedia(f.req,f.deps)).status).toBe(404);});
});

describe('smaller copies for small places',()=>{
 const small=()=>new Blob(['small'],{type:'image/webp'});
 const sizedReq=(q='w=240')=>new Request(`https://app.test/api/storage-media?bucket=vault-images&path=owner%2Ffront.jpg&${q}`,{method:'POST'});
 it('an allowed viewer receives the smaller copy and the original is not downloaded',async()=>{const f=fixture();const asked:number[]=[];const r=await serveStorageMedia(sizedReq(),{...f.deps,sized:async(_ref,w)=>{asked.push(w);return small();}});expect(r.status).toBe(200);expect(await r.text()).toBe('small');expect(r.headers.get('content-type')).toBe('image/webp');expect(r.headers.get('cache-control')).toContain('no-store');expect(asked).toEqual([240]);expect(f.downloaded()).toBe(0);});
 it('a refused viewer is refused before any copy is made',async()=>{const f=fixture();f.setVisible(false);let made=0;const r=await serveStorageMedia(sizedReq(),{...f.deps,sized:async()=>{made++;return small();}});expect(r.status).toBe(404);expect(made).toBe(0);});
 it('permission lost while the copy is being made refuses delivery',async()=>{const f=fixture();const r=await serveStorageMedia(sizedReq(),{...f.deps,sized:async()=>{f.setVisible(false);return small();}});expect(r.status).toBe(404);});
 it('an inactive account receives nothing',async()=>{const f=fixture();f.setActive(false);let made=0;expect((await serveStorageMedia(sizedReq(),{...f.deps,sized:async()=>{made++;return small();}})).status).toBe(404);expect(made).toBe(0);});
 it('the original is sent when the copy cannot be made',async()=>{const f=fixture();const r=await serveStorageMedia(sizedReq(),{...f.deps,sized:async()=>null});expect(r.status).toBe(200);expect(await r.text()).toBe('private');});
 it.each(['w=241','w=9999','w=abc','w='])('a width that is not offered (%s) gets the original',async(q)=>{const f=fixture();let made=0;const r=await serveStorageMedia(sizedReq(q),{...f.deps,sized:async()=>{made++;return small();}});expect(await r.text()).toBe('private');expect(made).toBe(0);});
 it('part of a file is always taken from the original',async()=>{const f=fixture();let made=0;const req=new Request(sizedReq().url,{method:'POST',headers:{range:'bytes=0-2'}});const r=await serveStorageMedia(req,{...f.deps,sized:async()=>{made++;return small();}});expect(r.status).toBe(206);expect(made).toBe(0);});
 it('videos and animations are never resized',async()=>{const f=fixture();f.rows['storage_media_bindings']![0]!.object_path='owner/clip.mp4';let made=0;const req=new Request('https://app.test/api/storage-media?bucket=vault-images&path=owner%2Fclip.mp4&w=240',{method:'POST'});await serveStorageMedia(req,{...f.deps,sized:async()=>{made++;return small();}});expect(made).toBe(0);});
});

