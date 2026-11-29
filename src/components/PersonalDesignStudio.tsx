import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { OwnerDesignStudio, studioDraft, type StudioDraft } from './OwnerDesignStudio';
import { croppedImageFile, existingPersonalLook, type HeaderLayout } from '@/lib/designStudio';
import { Button } from './ui/button';

type Media = { id: string; slot: string; object_path: string };
export function PersonalDesignStudio({ ownerId, name, username, media, upload, remove, refresh, close }: {
  ownerId:string; name:string; username:string; media:Media[];
  upload:(file:File, slot:'avatar'|'cover0'|'cover1'|'cover2')=>Promise<void>;
  remove:(id:string)=>Promise<unknown>; refresh:()=>Promise<unknown>; close:()=>void;
}) {
  const [initial,setInitial] = useState<StudioDraft|null>(null); const [error,setError] = useState('');
  useEffect(()=>{
    let cancelled=false; const urls:string[]=[];
    void (async()=>{
      try {
        const {data:look,error:readError}=await supabase.from('profiles').select('profile_layout,profile_cover_position').eq('id',ownerId).single();
        if(readError)throw readError;
        const sources:Record<string,string>={};
        await Promise.all(['avatar','cover0','cover1','cover2'].map(async slot=>{
          const m=media.find(m=>m.slot===slot);if(!m)return;
          const {data,error}=await supabase.storage.from('personal-profile-media').download(m.object_path);
          if(error||!data)throw new Error('Private profile image unavailable.');
          if(cancelled)return;const url=URL.createObjectURL(data);urls.push(url);sources[slot]=url;
        }));
        const layout=['classic','centered','compact'].includes(look.profile_layout)?look.profile_layout as HeaderLayout:'classic';
        if(!cancelled)setInitial(studioDraft(sources['avatar']??null,['cover0','cover1','cover2'].map(s=>sources[s]??null),layout,look.profile_cover_position));
      }catch(e){if(!cancelled)setError(e instanceof Error?e.message:'Design studio unavailable.');}
    })();
    return()=>{cancelled=true;urls.forEach(u=>URL.revokeObjectURL(u));};
  },[ownerId]);
  if(error)return <div role="alert"><p>{error}</p><Button onClick={close}>Close studio</Button></div>;
  if(!initial)return <p role="status">Opening private design studio…</p>;
  return <OwnerDesignStudio kind="personal" name={name} username={username} initial={initial} onCancel={close} onSave={async draft=>{
    const {data:currentMedia,error:mediaError}=await supabase.from('personal_social_media').select('id,slot').eq('user_id',ownerId);
    if(mediaError)throw mediaError;
    // Only already-approved owner fields; additional appearance preferences stay in-memory.
    const patch=existingPersonalLook(draft.layout,draft.panels[0]?.crop.y??50);
    const {data:written,error}=await supabase.from('profiles').update(patch).eq('id',ownerId).select('profile_layout,profile_cover_position').single();
    if(error)throw error;
    if(written.profile_layout!==patch.profile_layout||written.profile_cover_position!==patch.profile_cover_position)throw new Error('Appearance did not read back correctly.');
    if(draft.avatar.changed){
      if(draft.avatar.src)await upload(await croppedImageFile(draft.avatar.src,draft.avatar.crop,1,'personal-avatar',1000),'avatar');
      for(const old of currentMedia.filter(m=>m.slot==='avatar'))await remove(old.id);
    }
    const panelsChanged=draft.panels.length!==initial.panels.length||draft.panels.some((p,i)=>p.changed||p.id!==initial.panels[i]?.id);
    if(panelsChanged){
      const files=await Promise.all(draft.panels.map(p=>p.src?croppedImageFile(p.src,p.crop,3,'personal-cover'):Promise.resolve(null)));
      const slots=['cover0','cover1','cover2'] as const;
      for(let i=0;i<files.length;i++){const file=files[i],slot=slots[i];if(file&&slot)await upload(file,slot);}
      for(const old of currentMedia.filter(m=>m.slot.startsWith('cover')))await remove(old.id);
    }
    await refresh();
    const {data:read,error:readError}=await supabase.from('profiles').select('profile_layout,profile_cover_position').eq('id',ownerId).single();
    if(readError||read.profile_layout!==draft.layout)throw new Error('Saved layout could not be verified.');
    const {data:verifiedMedia,error:verifyError}=await supabase.from('personal_social_media').select('id,slot').eq('user_id',ownerId);
    if(verifyError)throw verifyError;
    if(draft.avatar.changed&&draft.avatar.src&&!verifiedMedia.some(m=>m.slot==='avatar'))throw new Error('Saved avatar could not be verified.');
    if(panelsChanged&&draft.panels.some((p,i)=>p.src&&!verifiedMedia.some(m=>m.slot===`cover${i}`)))throw new Error('Saved cover could not be verified.');
  }} />;
}