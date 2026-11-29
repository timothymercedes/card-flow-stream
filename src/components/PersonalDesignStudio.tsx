import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { OwnerDesignStudio, studioDraft, type StudioDraft } from './OwnerDesignStudio';
import { existingPersonalLook, personalHeaderPreset, type HeaderLayout } from '@/lib/designStudio';
import { Button } from './ui/button';
import { useServerFn } from '@tanstack/react-start';
import { savePersonalLook } from '@/lib/personalCustomization.functions';
import { PERSONAL_MEDIA_SETUP_MESSAGE } from '@/lib/personalCustomization';
import { PersonalStudioIdentity, type StudioIdentity } from './PersonalStudioIdentity';
import { useNavigate } from '@tanstack/react-router';

type Media = { id: string; slot: string; object_path: string };
export function PersonalDesignStudio({ ownerId, name, username, identity, media, upload, remove, refresh, close }: {
  ownerId:string; name:string; username:string; media:Media[];
  upload:(file:File, slot:'avatar'|'cover0'|'cover1'|'cover2')=>Promise<void>;
  remove:(id:string)=>Promise<unknown>; refresh:()=>Promise<unknown>; close:()=>void;
  identity:StudioIdentity;
}) {
  const saveLook = useServerFn(savePersonalLook);
  const navigate=useNavigate();
  const [identityPreview,setIdentityPreview]=useState(identity);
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
          if(error||!data)return; // Unavailable cover becomes a designed fallback; never borrow a public URL.
          if(cancelled)return;const url=URL.createObjectURL(data);urls.push(url);sources[slot]=url;
        }));
        const layout=['classic','centered','compact'].includes(look.profile_layout)?look.profile_layout as HeaderLayout:'classic';
        if(!cancelled){
          const panels=['cover0','cover1','cover2'].map(s=>sources[s]??null);
          const loaded=panels.filter((s):s is string=>!!s);
          const draft=studioDraft(sources['avatar']??null,loaded.length===1?[loaded[0]??null,null,null]:panels,layout,look.profile_cover_position);
          draft.background=loaded.length===1?'image':loaded.length?'collage':'plain';
          setInitial(draft);
        }
      }catch(e){if(!cancelled)setError(e instanceof Error?e.message:'Design studio unavailable.');}
    })();
    return()=>{cancelled=true;urls.forEach(u=>URL.revokeObjectURL(u));};
  },[ownerId]);
  if(error)return <div role="alert"><p>{error}</p><Button onClick={close}>Close studio</Button></div>;
  if(!initial)return <p role="status">Opening private design studio…</p>;
  return <OwnerDesignStudio kind="personal" name={identityPreview.display_name||name} username={identityPreview.username||username} personalBio={identityPreview.bio} identityControls={<PersonalStudioIdentity initial={identity} onPreview={setIdentityPreview} onSaved={async saved=>{if(saved.username!==username)await navigate({to:'/@{$username}',params:{username:saved.username},replace:true});await refresh();}}/>} initial={initial} onCancel={close} onSave={async draft=>{
    const panelsChanged=draft.panels.length!==initial.panels.length||draft.panels.some((p,i)=>p.changed||p.id!==initial.panels[i]?.id);
    if (draft.avatar.changed || panelsChanged) throw new Error(PERSONAL_MEDIA_SETUP_MESSAGE);
    if(draft.background!==initial.background) throw new Error('Cover style saving needs the reviewed personal appearance schema. This background is an unsaved preview; no settings were changed.');
    const preset=personalHeaderPreset(draft.layout);
    if(draft.overlay!==initial.overlay||draft.tone!==initial.tone||draft.shape!==initial.shape||draft.size!==initial.size||draft.position!==preset.position||draft.overlap!==preset.overlap||draft.coverHeight!==preset.coverHeight)throw new Error('Custom header treatment and avatar presentation are preview-only until personal appearance storage is approved. No settings were changed.');
    // Reject blocked edits before side effects. Save only approved appearance fields.
    const patch=existingPersonalLook(draft.layout,draft.focal);
    await saveLook({ data:patch });
    await refresh();
    return {...structuredClone(initial),layout:draft.layout,...preset,focal:draft.focal,panels:initial.panels.map(p=>({...p,crop:{...p.crop,y:draft.focal}}))};
  }} />;
}
