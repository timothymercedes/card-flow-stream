import { useNearViewport } from '@/hooks/useNearViewport';
import { useEffect, useRef, useState, type ImgHTMLAttributes, type Ref, type VideoHTMLAttributes } from 'react';
import { createMediaDelivery } from '@/lib/mediaDelivery';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { pictureWidthFor, sizedReference, smallerPicturesAllowed, storageDeliveryReference } from '@/lib/storageMedia';
const listeners=new Set<()=>void>();
let channel:ReturnType<typeof supabase.channel>|null=null;
function subscribeMediaChanges(listener:()=>void){
 listeners.add(listener);
 if(!channel){const notify=()=>{for(const run of listeners)run();};
  channel=supabase.channel(`media-permissions-${crypto.randomUUID()}`)
   .on('postgres_changes',{event:'UPDATE',schema:'public',table:'vault_settings'},notify)
   .on('postgres_changes',{event:'UPDATE',schema:'public',table:'vault_cards'},notify)
   .on('postgres_changes',{event:'DELETE',schema:'public',table:'follows'},notify)
   .on('postgres_changes',{event:'INSERT',schema:'public',table:'user_blocks'},notify).subscribe();
 }
 return()=>{listeners.delete(listener);if(!listeners.size&&channel){void supabase.removeChannel(channel);channel=null;}};
}
/**
 * One shared, server-authorized copy per picture and viewer (src/lib/mediaDelivery.ts). Every place that shows the
 * same picture uses the same request; the server still authorizes each request, and a refusal removes it everywhere.
 */
const delivery=createMediaDelivery({
 load:async(reference,identity,signal)=>{
  const {data}=await supabase.auth.getSession();
  if((data.session?.user.id??'guest')!==identity)throw new Error('Viewer changed');
  const response=await fetch(reference,{method:'POST',cache:'no-store',signal,headers:data.session?{Authorization:`Bearer ${data.session.access_token}`}:{}});
  if(!response.ok)throw new Error('Media unavailable');const blob=await response.blob();
  const latest=await supabase.auth.getSession();if((latest.data.session?.user.id??'guest')!==identity)throw new Error('Viewer changed');
  return URL.createObjectURL(blob);
 },
 revoke:url=>URL.revokeObjectURL(url),
});
let watchers=0,stopGlobal:(()=>void)|null=null,lastFocus=0;
/** Permission changes, a return to the tab and a hidden page are handled once for the whole page, not per picture. */
function startGlobal(){
 const recheck=()=>delivery.recheck();
 // Coming back to the window rechecks at most twice a minute; permission changes and a hidden page act at once.
 const focus=()=>{const now=Date.now();if(now-lastFocus<30_000)return;lastFocus=now;delivery.recheck();};
 const visible=()=>{if(document.visibilityState==='visible'){lastFocus=Date.now();delivery.resume();delivery.recheck();}else delivery.dropAll();};
 window.addEventListener('pb:media-permissions-changed',recheck);window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visible);
 const off=subscribeMediaChanges(recheck);
 return()=>{window.removeEventListener('pb:media-permissions-changed',recheck);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visible);off();};
}
/** Direct artwork stays direct; member Storage originals always use current authorization. */
function useDeliveredMedia(src:string|undefined,enabled=true,width:number|null=null) {
 const {session}=useAuth();const identity=session?.user.id??'guest';
 const original=src?.startsWith('/api/storage-media?')?src:src?storageDeliveryReference(src,import.meta.env.VITE_SUPABASE_URL):null;
 const reference=original?sizedReference(original,width):null;
 const [,redraw]=useState(0);
 useEffect(()=>{
  if(!reference||!enabled)return;
  if(watchers++===0)stopGlobal=startGlobal();
  const stop=delivery.watch(reference,identity,()=>redraw(n=>n+1));
  redraw(n=>n+1);
  return()=>{stop();if(--watchers===0){stopGlobal?.();stopGlobal=null;}};
 },[reference,identity,enabled]);
 return reference?(enabled?delivery.url(reference,identity):undefined):src;
}
/**
 * A member picture. A small place (profile circle, card, list row) receives a smaller copy sized for the box it is
 * drawn in; a large view, or `fullSize`, receives the original. The box is measured once, just before the picture
 * is requested, so a picture is never requested twice for one place.
 */
export function StorageImage({src,fullSize,...props}:ImgHTMLAttributes<HTMLImageElement>&{fullSize?:boolean}) {
 const holder=useRef<HTMLImageElement>(null);const near=useNearViewport(holder);
 const wanted=props.loading!=="lazy"||near;
 const [width,setWidth]=useState<number|null|undefined>(fullSize?null:undefined);
 useEffect(()=>{
  if(!wanted||width!==undefined)return;
  const el=holder.current;
  const measure=()=>{const box=el?.getBoundingClientRect();setWidth(box&&smallerPicturesAllowed(window.location.hostname)?pictureWidthFor(box.width,box.height,window.devicePixelRatio||1):null);};
  // A place that is not drawn at all (a closed menu, the layout for another screen size) has no size to measure and
  // nobody can see it, so its picture waits until the place is drawn; it is then measured like any other.
  if(el&&el.getClientRects().length===0&&typeof IntersectionObserver!=="undefined"){
   const seen=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)||el.getClientRects().length>0){seen.disconnect();measure();}});
   seen.observe(el);return()=>seen.disconnect();
  }
  measure();
 },[wanted,width]);
 const delivered=useDeliveredMedia(src,wanted&&width!==undefined,width??null);
 // Until the box is measured the picture has no description, so the box is the size the page gives it and never
 // the size of its description text; a place with no size of its own measures as empty and gets the original.
 return <img {...props} alt={width===undefined?"":props.alt} ref={holder} src={delivered} />;
}
export function StorageVideo({src,...props}:VideoHTMLAttributes<HTMLVideoElement> & {ref?:Ref<HTMLVideoElement>}) {
 const delivered=useDeliveredMedia(src);
 return <video {...props} src={delivered} />;
}
