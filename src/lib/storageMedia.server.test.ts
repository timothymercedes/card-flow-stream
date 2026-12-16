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
