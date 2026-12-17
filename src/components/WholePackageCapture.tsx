import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useServerFn } from '@tanstack/react-start';
import { useMutation } from '@tanstack/react-query';
import { saveSmartScanPackagePhoto } from '@/lib/smartScan.functions';
import { tx, useTxLanguage, memberErrorText } from '@/lib/phase2Text';
import type { RedactionRegion } from '@/lib/smartScan';

/** Second live-camera frame, not a replacement for the verified barcode capture. */
export function WholePackageCapture({ evidence, source, onDone }: {
 evidence:{id:string;reference:string}; source:()=>HTMLVideoElement|null; onDone:()=>void;
}) {
 useTxLanguage();
 const { user } = useAuth();
 const viewer = useRef(user?.id);
 useEffect(() => { if (viewer.current !== user?.id) { setPhoto(null); onDone(); } }, [user?.id]);
 const video=useRef<HTMLVideoElement>(null);
 const [photo,setPhoto]=useState<string|null>(null);
 const [regions,setRegions]=useState<RedactionRegion[]>([{x:0.3,y:0.3,width:0.4,height:0.35}]);
 const [selected,setSelected]=useState(0);
 const [confirmed,setConfirmed]=useState(false);
 const [error,setError]=useState('');
 const save=useServerFn(saveSmartScanPackagePhoto);
 const mutation=useMutation({mutationFn:save,onSuccess:onDone});
 useEffect(()=>{ const v=video.current; if(v) {v.srcObject=source()?.srcObject??null;void v.play().catch(()=>setError('Camera unavailable. The label scan is preserved.'));} return ()=>{if(v)v.srcObject=null;}; },[photo]);
 function capture(){
  const v=source(); if(!v || v.videoWidth<360 || v.videoHeight<360){setError('Camera unavailable. The label scan is preserved.');return;}
  const c=document.createElement('canvas');const scale=Math.min(1,1200/Math.max(v.videoWidth,v.videoHeight)); c.width=Math.round(v.videoWidth*scale);c.height=Math.round(v.videoHeight*scale);
  const ctx=c.getContext('2d');if(!ctx)return;ctx.drawImage(v,0,0,c.width,c.height);setPhoto(c.toDataURL('image/jpeg',0.9));setConfirmed(false);setError('');
 }
 async function submit(){
  if(!photo || !confirmed)return;
  try {
   const img=new Image();img.src=photo;await img.decode();const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight+80;
   const ctx=c.getContext('2d');if(!ctx)throw new Error('Photo unavailable');ctx.drawImage(img,0,0);
   ctx.fillStyle='#d7b65a';ctx.fillRect(0,img.naturalHeight,c.width,80);ctx.fillStyle='#111111';ctx.font=`bold ${Math.max(15,Math.round(c.width/45))}px sans-serif`;
   ctx.fillText('PB SMART SCAN VERIFIED',12,img.naturalHeight+30);ctx.font=`${Math.max(10,Math.round(c.width/70))}px monospace`;
   ctx.fillText(`${evidence.reference} · ${new Date().toISOString()}`,12,img.naturalHeight+60);
   await mutation.mutateAsync({data:{evidenceId:evidence.id,original:photo,stamped:c.toDataURL('image/jpeg',0.9),regions,privacyConfirmed:true}});
  }catch(e){setError(memberErrorText(e instanceof Error?e.message:'Package photo was not saved.', 'Package photo was not saved.')); }
 }
 const region=regions[selected]!;
 return <section role="dialog" aria-modal="true" aria-label={tx('Whole-package photo')} className="fixed inset-0 z-[90] flex min-w-0 flex-col bg-background text-foreground" style={{paddingTop:'env(safe-area-inset-top)',paddingBottom:'env(safe-area-inset-bottom)'}}>
  <header className="shrink-0 border-b border-border p-3"><h2 className="font-bold">{tx('Whole-package photo')}</h2><p className="text-xs text-muted-foreground">{tx('Label scan saved. Step back to show the entire sealed package.')}</p></header>
  <div className="min-h-0 flex-1 overflow-y-auto p-3">
   {!photo ? <video ref={video} autoPlay muted playsInline className="aspect-[4/3] max-h-[50dvh] w-full object-contain" aria-label={tx('Whole-package camera')} /> : <div className="relative mx-auto max-w-xl"><img src={photo} alt={tx('Whole-package privacy preview')} className="w-full"/>{regions.map((r,i)=><div key={i} className="absolute bg-background ring-2 ring-primary" style={{left:`${r.x*100}%`,top:`${r.y*100}%`,width:`${r.width*100}%`,height:`${r.height*100}%`,backgroundColor:'rgb(12,12,12)'}} />)}</div>}
   {photo && <div className="mx-auto mt-3 max-w-xl space-y-2">
    <p className="text-sm">{tx('Cover the entire shipping label, addresses and every barcode. Leave the package visible.')}</p>
    <div className="flex flex-wrap gap-2">{regions.map((_,i)=><button key={i} onClick={()=>setSelected(i)} className="min-h-11 rounded border border-border px-3" aria-pressed={i===selected}>{tx('Mask')} {i+1}</button>)}<button disabled={regions.length>=8} onClick={()=>{setRegions(r=>[...r,{x:0.1,y:0.1,width:0.2,height:0.2}]);setSelected(regions.length);setConfirmed(false);}} className="min-h-11 rounded border border-border px-3">{tx('Add privacy mask')}</button></div>
    {(['x','y','width','height'] as const).map((key)=><label key={key} className="block text-xs">{tx({x:'Mask left',y:'Mask top',width:'Mask width',height:'Mask height'}[key])}<input type="range" min={key==='width'||key==='height'?1:0} max={Math.floor((key==='x'?1-region.width:key==='y'?1-region.height:key==='width'?1-region.x:1-region.y)*100)} value={Math.round(region[key]*100)} onChange={e=>{setRegions(rs=>rs.map((r,i)=>i===selected?{...r,[key]:Number(e.target.value)/100}:r));setConfirmed(false);}} className="block min-h-11 w-full"/></label>)}
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} />{tx('I covered all label details, addresses and barcodes.')}</label>
   </div>}
   {error && <p role="alert" className="mt-3 text-sm text-destructive">{tx(error)}</p>}
  </div>
  <footer className="flex shrink-0 flex-wrap gap-2 border-t border-border p-3">
   <button disabled={mutation.isPending} onClick={onDone} className="min-h-11 rounded border border-border px-3">{tx('Cancel photo (keep label scan)')}</button>
   {photo ? <><button disabled={mutation.isPending} onClick={()=>{setPhoto(null);setConfirmed(false);}} className="min-h-11 rounded border border-border px-3">{tx('Retake photo')}</button><button disabled={!confirmed||mutation.isPending} onClick={()=>void submit()} className="min-h-11 rounded bg-primary px-3 font-semibold text-primary-foreground disabled:opacity-40">{tx(mutation.isPending?'Saving…':'Save package photo')}</button></> : <button onClick={capture} className="min-h-11 rounded bg-primary px-3 font-semibold text-primary-foreground">{tx('Capture whole package')}</button>}
  </footer>
 </section>;
}
