import { useState } from "react";
import { Smile } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EMOJI_PALETTE } from "@/lib/messaging";

export function EmojiPicker({ onPick, label = "Add emoji", className }: { onPick: (emoji: string) => void; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={label} className={className ?? "rounded-full p-2.5 text-muted-foreground hover:bg-muted hover:text-foreground"}><Smile className="h-4 w-4" /></button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-64 p-2">
        <div className="grid grid-cols-6 gap-1">
          {EMOJI_PALETTE.map((e) => (
            <button key={e} type="button" onClick={() => { onPick(e); setOpen(false); }} className="rounded-lg p-1.5 text-xl hover:bg-muted" aria-label={`Emoji ${e}`}>{e}</button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
