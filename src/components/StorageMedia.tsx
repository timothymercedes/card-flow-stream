import { useNearViewport } from '@/hooks/useNearViewport';
import { useEffect, useRef, useState, type ImgHTMLAttributes, type Ref, type VideoHTMLAttributes } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { storageDeliveryReference } from '@/lib/storageMedia';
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
/** Direct artwork stays direct; member Storage originals always use current authorization. */
function useDeliveredMedia(src:string|undefined,enabled=true) {
 const {session}=useAuth();const identity=session?.user.id??'guest';
 const reference=src?.startsWith('/api/storage-media?')?src:src?storageDeliveryReference(src,import.meta.env.VITE_SUPABASE_URL):null;
 const [state,setState]=useState<{ref:string;identity:string;url:string}|null>(null);
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  if(!reference)return;
  const refresh=()=>{setState(null);setRevision(n=>n+1);};
  const visible=()=>{if(document.visibilityState==='visible')refresh();else setState(null);};
  window.addEventListener('pb:media-permissions-changed',refresh);window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',visible);
  const off=subscribeMediaChanges(refresh);
  return()=>{window.removeEventListener('pb:media-permissions-changed',refresh);window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',visible);off();};
 },[reference]);
 useEffect(()=>{
  setState(null);if(!reference||!enabled)return;
  const controller=new AbortController();let url:string|null=null;
  void (async()=>{
   const response=await fetch(reference,{method:'POST',cache:'no-store',signal:controller.signal,headers:session?{Authorization:`Bearer ${session.access_token}`}:{}});
   if(!response.ok)throw new Error('Media unavailable');const blob=await response.blob();
   const latest=await supabase.auth.getSession();if((latest.data.session?.user.id??'guest')!==identity||controller.signal.aborted)return;
   url=URL.createObjectURL(blob);setState({ref:reference,identity,url});
  })().catch(()=>{});
  return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
 },[reference,identity,session?.access_token,revision,enabled]);
 return reference?(state?.ref===reference&&state.identity===identity?state.url:undefined):src;
}
export function StorageImage({src,...props}:ImgHTMLAttributes<HTMLImageElement>) {
 const holder=useRef<HTMLImageElement>(null);const near=useNearViewport(holder);
 const delivered=useDeliveredMedia(src,props.loading!=="lazy"||near);
 return <img {...props} ref={holder} src={delivered} />;
}
export function StorageVideo({src,...props}:VideoHTMLAttributes<HTMLVideoElement> & {ref?:Ref<HTMLVideoElement>}) {
 const delivered=useDeliveredMedia(src);
 return <video {...props} src={delivered} />;
}
