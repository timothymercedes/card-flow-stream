import { createClient } from '@supabase/supabase-js';
import { storageRef, orderParticipant, requestedRange, sizedWidth, sizablePath, smallerPicturesAllowed, SIZED_PICTURES } from './storageMedia';
import { storageObjectPath } from './securityMediaPolicy';
export const STORAGE_MEDIA_HEADERS = {'Cache-Control':'private, no-store, max-age=0','CDN-Cache-Control':'no-store','Vary':'Authorization','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"};
const denied=()=>new Response('Media unavailable.',{status:404,headers:STORAGE_MEDIA_HEADERS});
const TABLES=['profiles','listings','orders','vault_cards','posts','community_posts','communities','live_streams','scheduled_shows','reviews','tutorials'];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function associatedOrderStaff(admin:any,viewer:string,orderId:string) {
 const disputes=await admin.from('disputes').select('id').eq('order_id',orderId).limit(50);
 if(disputes.error||!disputes.data?.length)return false;
 const ids=disputes.data.map((d:any)=>d.id);
 // Historical assignment rows are an audit, not current authority.
 const appeal=await admin.from('dispute_appeals').select('id').eq('assigned_reviewer_id',viewer).in('dispute_id',ids).in('status',['assigned','under_review']).limit(1);
 if(!appeal.error&&appeal.data?.length)return true;
 const current=await admin.from('disputes').select('id').eq('initial_decision_by',viewer).eq('investigation_active',true).in('id',ids).limit(1);
 if(!current.error&&current.data?.length)return true;
 return false;
}
export async function mediaParentAllowed(admin:any,caller:any,viewer:string|null,roles:string[],table:string,id:string) {
 if(!TABLES.includes(table))return false;
 if(table==='orders') {
  if(!viewer)return false;
  const o=await admin.from('orders').select('buyer_id,seller_id').eq('id',id).maybeSingle();
  if(o.error||!o.data)return false;
  if(orderParticipant(viewer,o.data))return true;
  const unlock=await caller.rpc('staff_code_unlocked');
  return !unlock.error&&unlock.data===true&&roles.some(r=>['owner','admin','moderator','support'].includes(r))&&await associatedOrderStaff(admin,viewer,id);
 }
 if(table==='vault_cards') {
  const c=await admin.from(table).select('user_id,visibility').eq('id',id).maybeSingle();
  if(c.error||!c.data)return false;
  const allowed=await admin.rpc('vault_card_visible_to',{_owner:c.data.user_id,_visibility:c.data.visibility,_viewer:viewer});
  return !allowed.error&&allowed.data===true;
 }
 if(table==='profiles') {
  // The three questions do not depend on each other, so they are asked together; every one must still pass.
  const [p,inactive,b]=await Promise.all([
   admin.from(table).select('id,avatar_url,store_logo_url,banner_url,is_seller,seller_status').eq('id',id).maybeSingle(),
   admin.from('account_deactivations').select('user_id').eq('user_id',id).limit(1),
   viewer&&viewer!==id?admin.from('user_blocks').select('blocker_id').or(`and(blocker_id.eq.${id},blocked_id.eq.${viewer}),and(blocker_id.eq.${viewer},blocked_id.eq.${id})`).limit(1):Promise.resolve(null),
  ]);
  if(p.error||!p.data)return false;
  if(inactive.error||inactive.data?.length)return false;
  if(b&&(b.error||b.data?.length))return false;
  return true;
 }
 // The caller's current RLS authorizes the parent, never a service identity.
 const result=await caller.from(table).select('id').eq('id',id).maybeSingle();
 return !result.error&&!!result.data;
}
/**
 * A smaller copy of a stored picture, made by the storage service from the original. Called only after the request
 * was authorized for the original, with the server's own access, so it can show nothing the original would not.
 * Null on any problem: the caller then sends the original.
 */
async function sizedCopy(origin:string,ref:{bucket:string;path:string},width:number):Promise<Blob|null> {
 try {
  const key=process.env['SUPABASE_SERVICE_ROLE_KEY'];if(!key)return null;
  const path=ref.path.split('/').map(encodeURIComponent).join('/');
  const r=await fetch(`${origin.replace(/\/$/,'')}/storage/v1/render/image/authenticated/${ref.bucket}/${path}?width=${width}&quality=78`,{headers:{Authorization:`Bearer ${key}`,apikey:key,Accept:'image/webp'},signal:AbortSignal.timeout(6000)});
  if(!r.ok)return null;
  const blob=await r.blob();
  return blob.size>0&&/^image\/(?:jpeg|png|webp)$/.test(blob.type)?blob:null;
 }catch{return null;}
}
export async function serveStorageMedia(request:Request, deps?:{admin:any;caller:any;viewer:string|null;roles:string[];origin:string;active:()=>Promise<boolean>;sized?:(ref:{bucket:string;path:string},width:number)=>Promise<Blob|null>}) {
 try {
  let d=deps;
  if(!d){
   const origin=process.env['SUPABASE_URL'],key=process.env['SUPABASE_PUBLISHABLE_KEY'];if(!origin||!key)return denied();
   const authorization=request.headers.get('authorization');
   const caller=createClient(origin,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>{const h=new Headers(init?.headers);h.set('apikey',key);if(authorization)h.set('Authorization',authorization);else if(key.startsWith('sb_'))h.delete('Authorization');return fetch(input,{...init,headers:h});}}});
   let viewer:string|null=null,roles:string[]=[];
   if(authorization){if(!authorization.startsWith('Bearer '))return denied();const u=await caller.auth.getUser(authorization.slice(7));if(u.error||!u.data.user)return denied();viewer=u.data.user.id;}
   const active=async()=>{if(!viewer)return true;const [a,r]=await Promise.all([caller.rpc('security_actor_active'),caller.from('user_roles').select('role').eq('user_id',viewer)]);if(a.error||a.data!==true||r.error)return false;roles.splice(0,roles.length,...(r.data??[]).map(x=>x.role));return true;};
   if(!await active())return denied();
   const {supabaseAdmin}=await import('@/integrations/supabase/client.server');// Smaller copies are made only where they are switched on (previews); the published site serves originals.
   const smaller=smallerPicturesAllowed(new URL(request.url).hostname);
   d={admin:supabaseAdmin,caller,viewer,roles,origin,active,...(smaller?{sized:(ref:{bucket:string;path:string},width:number)=>sizedCopy(origin,ref,width)}:{})};
  }
  const p=new URL(request.url).searchParams,kind=p.get('kind'),id=p.get('id'),slot=p.get('slot')??'image_url';
  let value:string|null=null,ref:{bucket:string;path:string}|null=null,parent:{table:string;id:string}|null=null,unattachedPreview=false,history=false,passed=false;
  const authorized=async()=>{
   if(!await d!.active())return false;
   // An earlier profile picture, cover, store logo or banner kept in the member's Photos: its own record decides, read
   // fresh each time, and the member's account must still be active and not blocked either way with the viewer.
   if(history&&ref){
    const {historyPictureAllowed}=await import('./memberPhotoAlbum.server');
    const owner=await historyPictureAllowed(d!.admin,d!.viewer,ref.bucket,ref.path);
    return !!owner&&await mediaParentAllowed(d!.admin,d!.caller,d!.viewer,d!.roles,'profiles',owner);
   }
   if(unattachedPreview&&ref){
    if(!d!.viewer||ref.bucket!=='vault-images'||!ref.path.startsWith(`${d!.viewer}/`))return false;
    const bound=await d!.admin.from('storage_media_bindings').select('parent_id').eq('bucket_id',ref.bucket).eq('object_path',ref.path).limit(1);
    return !bound.error&&!bound.data?.length;
   }
   if(kind==='archive')return !!d!.viewer&&d!.roles.some(r=>r==='owner'||r==='admin');
   if(!parent)return false;
   const at=parent,file=ref;
   // The remaining questions do not depend on each other, so they are asked together. Every one must pass, exactly
   // as when they were asked one after another; a question that fails to get an answer counts as a refusal.
   const ownSlot=async()=>{
    if(at.table!=='profiles'||!file)return true;
    const p=await d!.admin.from('profiles').select('avatar_url,store_logo_url,banner_url,is_seller,seller_status').eq('id',at.id).maybeSingle();if(p.error||!p.data)return false;
    const avatar=storageRef(p.data.avatar_url??'',d!.origin);
    return (avatar?.bucket===file.bucket&&avatar.path===file.path)||d!.viewer===at.id||!!(p.data.is_seller&&p.data.seller_status==='approved');
   };
   const current=async()=>{
    if(!file)return true;
    if(kind==='vault'||kind==='order'){
      const row=await d!.admin.from(at.table).select(slot).eq('id',at.id).maybeSingle();
      return !row.error&&row.data?.[slot]===value;
    }
    const row=await d!.admin.from('storage_media_bindings').select('parent_id').eq('parent_table',at.table).eq('parent_id',at.id).eq('bucket_id',file.bucket).eq('object_path',file.path).maybeSingle();
    return !row.error&&!!row.data;
   };
   const answers=await Promise.all([ownSlot(),current(),mediaParentAllowed(d!.admin,d!.caller,d!.viewer,d!.roles,at.table,at.id)].map(q=>q.catch(()=>false)));
   return answers.every(a=>a===true);
  };
  if(kind){
   if(!id||!UUID.test(id))return denied();
   if(kind==='vault'||kind==='order') {
    const table=kind==='vault'?'vault_cards':'orders';
    if(!['image_url','back_image_url','original_image_url','ai_image_url','item_image_url'].includes(slot))return denied();
    if(kind==='order'&&slot!=='item_image_url')return denied();
    const row=await d.admin.from(table).select(slot).eq('id',id).maybeSingle();if(row.error)return denied();
    value=row.data?.[slot]??null;parent={table,id};
   }else if(kind==='archive'){
    if(!await authorized())return denied();const i=Number(slot);if(!Number.isInteger(i)||i<0||i>5)return denied();
    const r=await d.admin.from('personal_social_removed_posts').select('media,user_id').eq('id',id).maybeSingle();if(r.error||!r.data)return denied();
    const path=r.data.media?.[i]?.object_path;if(typeof path!=='string'||!path.startsWith(`${r.data.user_id}/`))return denied();
    ref={bucket:'personal-profile-media',path};
   }else return denied();
   if(value)ref=storageRef(value,d.origin);
   if(ref&&parent){
    const binding=await d.admin.from('storage_media_bindings').select('parent_id').eq('parent_table',parent.table).eq('parent_id',parent.id).eq('bucket_id',ref.bucket).eq('object_path',ref.path).maybeSingle();
    if(binding.error||!binding.data)return denied();
   }
  }else{
   const bucket=p.get('bucket')??'',path=storageObjectPath(p.get('path')??'',bucket);if(!path)return denied();
   ref=storageRef(`${d.origin}/storage/v1/object/public/${bucket}/${path}`,d.origin);if(!ref)return denied();
   const bindings=await d.admin.from('storage_media_bindings').select('parent_table,parent_id').eq('bucket_id',ref.bucket).eq('object_path',ref.path).limit(50);
   if(bindings.error)return denied();
   // Owner-only staging preview ends as soon as any record binds this original.
   unattachedPreview=bindings.data?.length===0&&ref.bucket==='vault-images'&&!!d.viewer&&ref.path.startsWith(`${d.viewer}/`);
   for(const b of bindings.data??[]){if(ref.bucket==='vault-images'&&b.parent_table!=='vault_cards')continue;if(ref.bucket==='order-snapshots'&&b.parent_table!=='orders')continue;parent={table:b.parent_table,id:b.parent_id};if(await authorized()){passed=true;break;}parent=null;}
   if(!parent&&!unattachedPreview&&['avatars','listing-images','personal-profile-media'].includes(ref.bucket))history=true;
  }
  // A record found just above was authorized a moment ago with nothing in between, so it is not asked twice here;
  // it is asked again after the file is fetched, as before.
  if(!passed&&!await authorized())return denied();
  let blob:Blob;
  // A small place on the page may ask for a smaller copy. It is fetched only now, after the checks above passed for
  // the original, and never for part of a file, a removed-post archive, an animation or a video.
  const width=SIZED_PICTURES&&ref&&d.sized&&kind!=='archive'&&!request.headers.get('range')&&sizablePath(ref.path)?sizedWidth(p.get('w')):null;
  const smaller=width&&ref?await d.sized!(ref,width):null;
  if(smaller)blob=smaller;
  else if(ref){const f=await d.admin.storage.from(ref.bucket).download(ref.path);if(f.error||!f.data)return denied();blob=f.data;}
  else if(value?.startsWith('data:image/')&&value.length<12_000_000){const m=value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);if(!m)return denied();blob=new Blob([Uint8Array.from(atob(m[2]!),c=>c.charCodeAt(0))],{type:m[1]});}
  else if(value&&kind){ // External catalog imagery is not private Storage. Fetch only fixed catalog hosts.
   const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port||!/(?:^|\.)(?:pokemontcg\.io|scryfall\.io|scryfall\.com|yugipedia\.com|tcgplayer\.com|pokemon\.com)$/.test(u.hostname))return denied();
   const r=await fetch(u,{redirect:'manual',signal:AbortSignal.timeout(8000)});if(!r.ok||!r.headers.get('content-type')?.startsWith('image/'))return denied();blob=await r.blob();
  }else return denied();
  if(blob.size>50*1024*1024||!await authorized())return denied();
  if(kind==='archive'||(parent?.table==='orders'&&d.viewer&&d.roles.some(r=>['owner','admin','support','moderator'].includes(r)))){
   const a=await d.admin.from('admin_action_log').insert({admin_id:d.viewer,action:'private_media.viewed',target_table:parent?.table??'personal_social_removed_posts',target_id:id??parent?.id,reason:'Authorized record media review'});if(a.error)return denied();
  }
  const mime=blob.type;if(!/^(?:image\/(?:jpeg|png|webp|gif)|video\/(?:mp4|webm|quicktime))$/.test(mime))return denied();
  const range=requestedRange(request.headers.get('range'),blob.size);
  if(range===false)return new Response(null,{status:416,headers:{...STORAGE_MEDIA_HEADERS,'Content-Range':`bytes */${blob.size}`}});
  const h={...STORAGE_MEDIA_HEADERS,'Content-Type':mime,'Accept-Ranges':'bytes','Content-Length':String(range?range.end-range.start+1:blob.size)};
  return new Response(range?blob.slice(range.start,range.end+1):blob,{status:range?206:200,headers:range?{...h,'Content-Range':`bytes ${range.start}-${range.end}/${blob.size}`} :h});
 }catch{return denied();}
}
