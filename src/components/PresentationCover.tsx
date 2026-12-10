import { AI_PRESENTATION_LABEL } from '@/lib/listingPresentation';
import { tx, useTxLanguage } from '@/lib/phase2Text';

/** Permanent disclosure shown wherever the generated presentation cover is displayed. */
export function PresentationCoverLabel({ className = '' }: { className?: string }) {
  useTxLanguage();
  return <span data-testid="ai-presentation-label" className={`absolute bottom-2 left-2 max-w-[calc(100%-1rem)] rounded-full bg-background/90 px-2 py-1 text-[10px] font-bold text-foreground ring-1 ring-border/60 ${className}`}>{tx(AI_PRESENTATION_LABEL)}</span>;
}
