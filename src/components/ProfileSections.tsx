import { CircleDot, Film, Gem, Image, Info, LayoutList, Sparkles, Activity } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PROFILE_SECTIONS } from '@/lib/profileSections';
import type { PersonalProfileTab } from '@/lib/personalProfilePreview';
import { tx, useTxLanguage } from '@/lib/phase2Text';

const icons = { Posts: LayoutList, Stories: CircleDot, Videos: Film, Vault: Gem, Photos: Image, About: Info, Collectibles: Sparkles, Activity };

export function ProfileSections({ value, onChange }: { value: PersonalProfileTab; onChange: (tab: PersonalProfileTab) => void }) {
  useTxLanguage();
  return <nav aria-label={tx('Personal profile sections')} className="my-5 grid min-w-0 grid-cols-2 gap-2 border-b border-border pb-4 sm:grid-cols-3 lg:grid-cols-4">
    {PROFILE_SECTIONS.map(section => {
      const Icon = icons[section.id];
      return <Button key={section.id} variant="ghost" aria-pressed={value === section.id} onClick={() => onChange(section.id)} className={`h-auto min-h-11 min-w-0 justify-start whitespace-normal px-3 py-2 text-left ${value === section.id ? 'bg-gold/10 text-gold ring-1 ring-gold/40 hover:bg-gold/15 hover:text-gold' : 'text-muted-foreground'}`}>
        <Icon className="size-4 shrink-0" /><span className="min-w-0 break-words">{tx(section.label)}</span>
      </Button>;
    })}
  </nav>;
}