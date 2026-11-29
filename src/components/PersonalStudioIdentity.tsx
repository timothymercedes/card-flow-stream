import { useState } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { candidateIdentity } from '@/lib/personalProfileCandidate';
import { savePersonalIdentity } from '@/lib/personalProfileCandidate.functions';
import { Save, RotateCcw } from 'lucide-react';
import type { z } from 'zod';

export type StudioIdentity=z.infer<typeof candidateIdentity>;
export function PersonalStudioIdentity({initial,onPreview,onSaved}:{initial:StudioIdentity;onPreview:(value:StudioIdentity)=>void;onSaved:(identity:StudioIdentity)=>Promise<unknown>}) {
  const [baseline,setBaseline]=useState(initial),[draft,setDraft]=useState(initial);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
  const persist=useServerFn(savePersonalIdentity);
  const update=(next:StudioIdentity)=>{setDraft(next);onPreview(next);setSaved(false);setError('');};
  return <section aria-label="Personal studio identity" className="studio-cover-controls">
    <h3>Your collector identity</h3>
    <label className="studio-choice">Public display name<Input aria-label="Studio public display name" maxLength={100} value={draft.display_name} onChange={e=>update({...draft,display_name:e.target.value})}/></label>
    <label className="studio-choice">Username<Input aria-label="Studio personal username" minLength={3} maxLength={40} value={draft.username} onChange={e=>update({...draft,username:e.target.value.toLowerCase()})}/></label>
    <label className="studio-choice">Personal bio<Textarea aria-label="Studio personal bio" maxLength={1000} value={draft.bio} onChange={e=>update({...draft,bio:e.target.value})}/></label>
    <label className="studio-choice">Optional public location<Input aria-label="Studio public location" disabled placeholder="Not available until privacy approval"/></label>
    <p className="text-xs text-muted-foreground">Your private address is never used. Location is not saved.</p>
    <label className="studio-choice">Profile audience<select aria-label="Studio profile audience" value={draft.audience} onChange={e=>update({...draft,audience:candidateIdentity.shape.audience.parse(e.target.value)})}>{[['only_me','Only me'],['friends','Close friends'],['followers','Followers'],['public','Public']].map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    <div className="flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={()=>update({...baseline})}><RotateCcw/>Reset identity</Button><Button disabled={busy} onClick={async()=>{setBusy(true);setError('');setSaved(false);try{const parsed=candidateIdentity.safeParse(draft);if(!parsed.success)throw new Error('Use a display name and a username of 3–40 lowercase letters, numbers, underscores or periods.');const result=await persist({data:parsed.data});const read=candidateIdentity.parse(result);setDraft(read);setBaseline(read);onPreview(read);await onSaved(read);setSaved(true);}catch(e){setError(e instanceof Error?e.message:'Identity could not be saved.');}finally{setBusy(false);}}}><Save/>{busy?'Saving identity…':'Save identity'}</Button></div>
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}{saved&&<p role="status" className="text-sm text-primary">Personal identity saved and read back.</p>}
  </section>;
}