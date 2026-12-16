import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { OwnerDesignStudio, studioDraft, type StudioDraft } from './OwnerDesignStudio';
import type { HeaderLayout } from '@/lib/designStudio';
import { Button } from './ui/button';
import { useServerFn } from '@tanstack/react-start';
import { getMyPersonalAppearance, savePersonalAppearance } from '@/lib/personalAppearance.functions';
import { DEFAULT_PERSONAL_LOOK } from '@/lib/personalAppearance';
import { PersonalStudioIdentity, type StudioIdentity } from './PersonalStudioIdentity';
import { useNavigate } from '@tanstack/react-router';
import { WallpaperControls } from './WallpaperControls';
import type { PageWallpaper } from '@/lib/pageWallpaper';

type Media = { id: string; slot: string; object_path: string };
export function PersonalDesignStudio({ ownerId, name, username, identity, media, wallpaper, refresh, close }: {
  ownerId:string; name:string; username:string; media:Media[]; wallpaper:PageWallpaper|null;
  refresh:()=>Promise<unknown>; close:()=>void;
  identity:StudioIdentity;
}) {
  const loadAppearance = useServerFn(getMyPersonalAppearance);
  const saveAppearance = useServerFn(savePersonalAppearance);
  const [draftWallpaper,setDraftWallpaper]=useState<PageWallpaper|null>(wallpaper);
  const [wallpaperUploading,setWallpaperUploading]=useState(false);
  const [notice,setNotice]=useState('');
  const [fromDraft,setFromDraft]=useState(false);
  const navigate=useNavigate();
  const [identityPreview,setIdentityPreview]=useState(identity);
  const [initial,setInitial] = useState<StudioDraft|null>(null); const [error,setError] = useState('');
  useEffect(()=>{
    let cancelled=false; const urls:string[]=[];
    void (async()=>{
      try {
        const [{data:look,error:readError},appearance]=await Promise.all([supabase.from('profiles').select('profile_layout,profile_cover_position').eq('id',ownerId).single(),loadAppearance()]);
        if(readError)throw readError;
        const sources:Record<string,string>={};
        await Promise.all(['avatar','cover0','cover1','cover2'].map(async slot=>{
          const m=media.find(m=>m.slot===slot);if(!m)return;
          const {data,error}=await supabase.storage.from('personal-profile-media').download(m.object_path);
          if(error||!data)return; // Unavailable cover becomes a designed fallback; never borrow a public URL.
          if(cancelled)return;const url=URL.createObjectURL(data);urls.push(url);sources[slot]=url;
        }));
        // An unpublished draft opens first, so work in progress is never lost; otherwise the published design.
        const pending=appearance.draft;
        const saved=pending?.look??appearance.look??DEFAULT_PERSONAL_LOOK;
        const layout:HeaderLayout=pending?.layout??(['classic','centered','compact'].includes(look.profile_layout)?look.profile_layout as HeaderLayout:'classic');
        if(!cancelled){
          const panels=['cover0','cover1','cover2'].map(s=>sources[s]??null);
          const loaded=panels.filter((s):s is string=>!!s);
          const draft=studioDraft(sources['avatar']??null,loaded.length===1?[loaded[0]??null,null,null]:panels,layout,pending?.focal??look.profile_cover_position);
          draft.background=saved.cover==='auto'?(loaded.length===1?'image':loaded.length?'collage':'plain'):saved.cover;
          Object.assign(draft,{shape:saved.avatarShape,size:saved.avatarSize,position:saved.avatarPosition,overlap:saved.overlap,coverHeight:saved.coverHeight,overlay:saved.overlay,tone:saved.tone});
          if(pending){setDraftWallpaper(pending.wallpaper);setFromDraft(true);setNotice('This is your unpublished draft. Your profile still shows the last published design until you choose Publish Changes.');}
          setInitial(draft);
        }
      }catch(e){if(!cancelled)setError(e instanceof Error?e.message:'Design studio unavailable.');}
    })();
    return()=>{cancelled=true;urls.forEach(u=>URL.revokeObjectURL(u));};
  },[ownerId]);
  if(error)return <div role="alert"><p>{error}</p><Button onClick={close}>Close studio</Button></div>;
  if(!initial)return <p role="status">Opening private design studio…</p>;
  const designOf=(draft:StudioDraft)=>({
    look:{v:1,cover:draft.background,coverHeight:draft.coverHeight,overlap:draft.overlap,overlay:draft.overlay,tone:draft.tone,avatarShape:draft.shape,avatarSize:draft.size,avatarPosition:draft.position},
    layout:draft.layout,focal:Math.round(draft.focal),wallpaper:draftWallpaper,
  });
  const ready=()=>{if(wallpaperUploading)throw new Error('Your background picture is still uploading. Try again in a moment.');};
  return <div className="space-y-6">
    <section className="rounded-xl border border-border bg-card/40 p-4">
      <WallpaperControls value={draftWallpaper} onChange={setDraftWallpaper} userId={ownerId} bucket="personal-profile-media" scope="personal" draft={fromDraft} onBusyChange={setWallpaperUploading} />
      <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">Your background is saved together with the rest of your design: use Save Draft or Publish Changes at the bottom of this screen.</p>
    </section>
    <OwnerDesignStudio kind="personal" name={identityPreview.display_name||name} username={identityPreview.username||username} personalBio={identityPreview.bio} notice={notice} identityControls={<PersonalStudioIdentity initial={identity} onPreview={setIdentityPreview} onSaved={async saved=>{if(saved.username!==username)await navigate({to:'/@{$username}',params:{username:saved.username},replace:true});await refresh();}}/>} initial={initial} onCancel={close}
      onSaveDraft={async draft=>{ready();await saveAppearance({data:{design:designOf(draft),publish:false}});setFromDraft(true);setNotice('');}}
      onSave={async draft=>{
        ready();
        // The server saves every part and reads it back; anything that did not save is reported, never hidden.
        await saveAppearance({data:{design:designOf(draft),publish:true}});
        setFromDraft(false);setNotice('');
        await refresh();
      }} />
  </div>;
}
