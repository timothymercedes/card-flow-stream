import { useRef, useState } from 'react';
import { Monitor, Smartphone, RotateCcw, Save, ArrowLeft, ArrowRight, Palette } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ImageCropEditor } from './ImageCropEditor';
import { DEFAULT_CROP, cropRectangle, type Crop, type HeaderLayout } from '@/lib/designStudio';
import { StoreShareQR } from './StoreShareQR';
import { PERSONAL_MEDIA_SETUP_MESSAGE } from '@/lib/personalCustomization';

export type StudioImage = { id: string; src: string | null; crop: Crop; changed: boolean };
export type StudioDraft = { avatar: StudioImage; panels: StudioImage[]; layout: HeaderLayout; overlay: number; background: string; shape: string; size: string; position: string; density: string; ratio: string; featuredLayout: string; focal: number; coverHeight: number };
export function studioDraft(avatar: string | null, panels: (string | null)[], layout: HeaderLayout = 'classic', focal = 50): StudioDraft {
  return { avatar: { id:'avatar',src:avatar,crop:{...DEFAULT_CROP},changed:false }, panels: panels.map((src,i) => ({id:'cover'+i,src,crop:{...DEFAULT_CROP,y:focal},changed:false})),layout,overlay:20,background:'collage',shape:'portrait',size:'medium',position:'left',density:'comfortable',ratio:'square',featuredLayout:'rail',focal,coverHeight:320 };
}
function PreviewImage({ image, ratio, className = '' }: { image: StudioImage; ratio: number; className?: string }) {
  const [dims, setDims] = useState({ width:1, height:1 });
  const [failed, setFailed] = useState<string|null>(null);
  const box = cropRectangle(dims.width,dims.height,ratio,image.crop);
  return <div className={`studio-preview-image ${className}`} style={{ aspectRatio:ratio }}>{image.src && failed!==image.src ? <img src={image.src} alt="Studio image preview" onError={()=>setFailed(image.src)} onLoad={e => setDims({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight})} style={{width:`${dims.width/box.width*100}%`,height:`${dims.height/box.height*100}%`,left:`${-box.x/box.width*100}%`,top:`${-box.y/box.height*100}%`,maxWidth:'none'}} /> : <span className="studio-image-fallback">{image.src?'Image unavailable':'No image'}</span>}</div>;
}
export function OwnerDesignStudio({ kind, name, username, initial, listings = [], onSave, onCancel }: {
  kind:'personal'|'store'; name:string; username:string; initial:StudioDraft; listings?: {id:string;title:string;image_url?:string|null}[];
  onSave:(draft:StudioDraft)=>Promise<StudioDraft|void>; onCancel:()=>void;
}) {
  const [draft,setDraft] = useState<StudioDraft>(()=>structuredClone(initial));
  const [baseline,setBaseline] = useState<StudioDraft>(()=>structuredClone(initial));
  const preview = useRef<HTMLDivElement>(null);
  const [phone,setPhone] = useState(false); const [busy,setBusy] = useState(false); const [error,setError] = useState(''); const [saved,setSaved] = useState(false);
  const effectiveBackground = kind==='store'?'image':draft.background;
  const update = (patch:Partial<StudioDraft>)=>{setDraft(d=>({...d,...patch}));setSaved(false);};
  const panel = (id:string, patch:Partial<StudioImage>)=>update({panels:draft.panels.map(p=>p.id===id?{...p,...patch,changed:true}:p)});
  const choose = (key: keyof StudioDraft, label:string, options:string[]) => <label className="studio-choice">{label}<select aria-label={`${kind} ${label}`} value={String(draft[key])} onChange={e=>update({[key]:e.target.value})}>{options.map(v=><option key={v} value={v}>{v}</option>)}</select></label>;
  return <div className={`owner-design-studio ${kind==='personal'?'personal-profile-theme':''}`} data-studio-kind={kind}>
    <div className="studio-heading"><Palette className="text-primary" /><div><h2>{kind==='personal'?'Personal Profile':'Store'} Design Studio</h2><p className="text-xs text-muted-foreground">{name} · @{username}</p></div></div>
    <div className="studio-preview-shortcut"><Button variant="outline" onClick={()=>preview.current?.scrollIntoView({block:'start'})}><Monitor />{kind==='personal'?'Preview profile':'Preview store'}</Button><span className="text-xs text-muted-foreground">Unsaved appearance</span></div>
    <div className="studio-workspace"><div className="studio-controls">
      <ImageCropEditor circularMask={kind==='personal'} label={kind==='personal'?'Personal avatar':'Store logo'} src={draft.avatar.src} crop={draft.avatar.crop} ratio={1} onChange={crop=>update({avatar:{...draft.avatar,crop,changed:true}})} onSource={src=>update({avatar:{...draft.avatar,src,crop:{...DEFAULT_CROP},changed:true}})} onRemove={()=>update({avatar:{...draft.avatar,src:null,changed:true}})} />
      {kind==='personal' && <div className="grid grid-cols-2 gap-3">{choose('shape','Avatar shape',['portrait','circle','square'])}{choose('size','Avatar size',['small','medium','large'])}{choose('position','Avatar position',['left','center','right'])}</div>}
      {choose('layout','Header layout',['classic','centered','compact'])}
      {kind==='personal' && <>{choose('background','Cover background',['image','collage','plain','gradient'])}<label className="studio-choice">Cover focal position<input type="range" aria-label="Personal cover focal position" min="0" max="100" value={draft.focal} onChange={e=>update({focal:Number(e.target.value)})} /><output>{draft.focal}%</output></label><label className="studio-choice">Cover height · preview only<input type="range" aria-label="Personal cover height" min="180" max="420" step="10" value={draft.coverHeight} onChange={e=>update({coverHeight:Number(e.target.value)})} /><output>{draft.coverHeight}px</output></label></>}
      <label className="studio-choice">Readability overlay<input type="range" aria-label={`${kind} overlay`} min="0" max="70" value={draft.overlay} onChange={e=>update({overlay:Number(e.target.value)})} /><output>{draft.overlay}%</output></label>
      {draft.panels.map((p,i)=><div key={p.id}><ImageCropEditor label={kind==='store'?'Store banner':`Cover panel ${i+1}`} src={p.src} crop={p.crop} ratio={3} onChange={crop=>panel(p.id,{crop})} onSource={src=>panel(p.id,{src,crop:{...DEFAULT_CROP}})} onRemove={()=>panel(p.id,{src:null})} />{kind==='personal' && <div className="flex gap-2 py-2"><Button variant="ghost" size="icon" aria-label={`Move panel ${i+1} left`} disabled={i===0} onClick={()=>{const panels=[...draft.panels]; const previous=panels[i-1]; if(!previous)return;panels[i-1]=p;panels[i]=previous;update({panels:panels.map(x=>({...x,changed:true}))});}}><ArrowLeft /></Button><Button variant="ghost" size="icon" aria-label={`Move panel ${i+1} right`} disabled={i===draft.panels.length-1} onClick={()=>{const panels=[...draft.panels]; const next=panels[i+1];if(!next)return;panels[i+1]=p;panels[i]=next;update({panels:panels.map(x=>({...x,changed:true}))});}}><ArrowRight /></Button><Button size="sm" variant="ghost" onClick={()=>update({panels:draft.panels.filter(x=>x.id!==p.id)})}>Remove panel {i+1}</Button></div>}</div>)}
      {kind==='personal' && <Button variant="outline" disabled={draft.panels.length>=3} onClick={()=>update({panels:[...draft.panels,{id:crypto.randomUUID(),src:null,crop:{...DEFAULT_CROP},changed:true}]})}>Add collage panel</Button>}
      {kind==='store' && <div className="grid grid-cols-2 gap-3">{choose('density','Grid density',['comfortable','compact','editorial'])}{choose('ratio','Card image ratio',['square','portrait','landscape'])}{choose('featuredLayout','Featured section',['rail','grid'])}</div>}
      <p className="studio-setup-note" role="status">{kind==='personal'?PERSONAL_MEDIA_SETUP_MESSAGE + ' Header layout and cover focal position can be saved. Shape, size, cover height and other appearance options are preview-only.':'Logo and cropped banner can be saved. Header layout, overlay, grid density and image ratio need the store appearance schema; these remain preview-only.'}</p>
    </div><div ref={preview} className="studio-preview-column"><div className="flex justify-between gap-2"><h3 className="font-semibold">Appearance preview</h3><div className="flex gap-1"><Button variant={!phone?'secondary':'ghost'} size="icon" aria-label="Desktop preview" aria-pressed={!phone} onClick={()=>setPhone(false)}><Monitor /></Button><Button variant={phone?'secondary':'ghost'} size="icon" aria-label="390px preview" aria-pressed={phone} onClick={()=>setPhone(true)}><Smartphone /></Button></div></div>
      <div className={`studio-preview ${phone?'studio-preview-phone':''}`} data-header-layout={draft.layout} data-grid-density={draft.density} data-card-ratio={draft.ratio}>
        <div className={`studio-preview-cover studio-background-${effectiveBackground}`} style={kind==='personal'?{height:phone?Math.min(draft.coverHeight,225):draft.coverHeight}:undefined}>
          {['image','collage'].includes(effectiveBackground) && draft.panels.slice(0,effectiveBackground==='image'?1:3).map((p,i)=><PreviewImage key={p.id} image={p} ratio={kind==='personal'&&effectiveBackground==='collage'?(i===0?1.2:2.4):3} />)}
          <div className="studio-preview-overlay" style={{opacity:draft.overlay/100}} />
        </div>
        <div className={`studio-preview-identity studio-avatar-${draft.position} studio-header-${draft.layout}`}><PreviewImage image={draft.avatar} ratio={draft.shape==='portrait'? .8:1} className={`studio-avatar studio-avatar-${draft.size} studio-shape-${draft.shape}`} /><h3>{name}</h3><p>@{username}</p><p className="text-xs text-muted-foreground">{kind==='personal'?'Collector journal':'Marketplace storefront'}</p></div>
        <nav className="studio-preview-tabs">{(kind==='personal'?['Posts','About','Photos','Videos','Collectibles','Activity']:['Shop','Trade','Live','Reviews','Sold','About']).map(t=><span key={t}>{t}</span>)}</nav>
        {kind==='store'? <section><h4 className="px-3 py-2 text-sm font-semibold">{draft.featuredLayout==='rail'?'Featured rail':'Featured grid'}</h4><div className={`studio-product-preview studio-density-${draft.density} studio-featured-${draft.featuredLayout}`}>{listings.slice(0,6).map(l=><article key={l.id}>{l.image_url&&<img src={l.image_url} alt={l.title} className={`studio-ratio-${draft.ratio}`} />}<p>{l.title}</p></article>)}</div>{!listings.length&&<p className="p-4 text-sm text-muted-foreground">No active listings</p>}</section>:<section className="px-4 py-5"><h4 className="font-serif text-xl">The latest chapter.</h4><p className="mt-2 text-sm text-muted-foreground">Your owner timeline</p></section>}
      </div>{kind==='store' && <StoreShareQR username={username} storeName={name} />}
    </div></div>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}{saved&&<p role="status" className="text-sm text-primary">Available settings saved and read back. Unsaved image and appearance previews are not published.</p>}
    <div className="studio-footer"><Button variant="ghost" onClick={()=>{setDraft(structuredClone(baseline));setSaved(false);setError('');}}>Reset to saved</Button><Button variant="outline" onClick={()=>{setDraft(studioDraft(draft.avatar.src,draft.panels.map(p=>p.src)));setSaved(false);}}><RotateCcw />Defaults</Button><Button variant="outline" disabled={busy} onClick={onCancel}>Cancel studio</Button><Button disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const persisted=await onSave(draft);setBaseline(structuredClone(persisted??draft));setSaved(true);}catch(e){setError(e instanceof Error?e.message:'Unable to save.');}finally{setBusy(false);}}}><Save />{busy?'Saving…':'Save available settings'}</Button></div>
  </div>;
}