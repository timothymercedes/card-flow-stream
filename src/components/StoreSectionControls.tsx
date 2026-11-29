import { ArrowUp, ArrowDown, LockKeyhole } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { moveStoreSection, type StoreSection } from '@/lib/storeStudio';

export function StoreSectionControls({order,onChange}:{order:StoreSection[];onChange:(order:StoreSection[])=>void}) {
  return <fieldset className="studio-section-controls"><legend>Store navigation · preview only</legend>{order.map((section,index)=><div className="studio-section-row" key={section}><span>{index+1}. {section}</span>{section==='Shop'?<span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><LockKeyhole size={14}/>Primary</span>:<div className="flex gap-1"><Button variant="ghost" size="icon" title={`Move ${section} earlier`} aria-label={`Move ${section} earlier`} disabled={index===1} onClick={()=>onChange(moveStoreSection(order,section,-1))}><ArrowUp size={16}/></Button><Button variant="ghost" size="icon" title={`Move ${section} later`} aria-label={`Move ${section} later`} disabled={index===order.length-1} onClick={()=>onChange(moveStoreSection(order,section,1))}><ArrowDown size={16}/></Button></div>}</div>)}</fieldset>;
}