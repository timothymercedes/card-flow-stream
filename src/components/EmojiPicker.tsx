import { useState } from "react";
import { Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export const PICKER_EMOJIS = ["😀", "😂", "🤣", "😊", "😍", "😎", "🤩", "🥳", "😮", "😢", "😡", "🤔", "👍", "👎", "👏", "🙌", "🙏", "💪", "🤝", "👀", "❤️", "🔥", "💯", "✨", "🎉", "🏆", "💰", "💎", "⭐", "⚡", "🃏", "🎴", "📦", "🚀", "✅", "❌"] as const;

/** Puts `emoji` where the cursor is (or over the selection) and reports where the cursor should go next. */
export function insertAtCursor(text: string, emoji: string, start: number | null, end: number | null, max = Infinity): { text: string; caret: number } {
  const a = Math.max(0, Math.min(start ?? text.length, text.length));
  const b = Math.max(a, Math.min(end ?? a, text.length));
  const next = text.slice(0, a) + emoji + text.slice(b);
  if (next.length > max) return { text, caret: b };
  return { text: next, caret: a + emoji.length };
}

/** A small emoji chooser for comment boxes, so people on a computer keyboard can add emojis too. */
export function EmojiPicker({ onPick, disabled = false, label = "Add an emoji" }: { onPick: (emoji: string) => void; disabled?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0" aria-label={label} title={label} disabled={disabled}><Smile className="size-5" /></Button>
      </PopoverTrigger>
      <PopoverContent align="end" side="top" className="personal-profile-theme z-[300] w-[17rem] max-w-[calc(100vw-1.5rem)] p-2" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div role="group" aria-label="Emojis" className="grid grid-cols-6 gap-1">
          {PICKER_EMOJIS.map((e) => (
            <button key={e} type="button" aria-label={`Insert ${e}`} onMouseDown={(ev) => ev.preventDefault()} onClick={() => onPick(e)} className="flex h-10 w-10 items-center justify-center rounded-lg text-xl hover:bg-muted focus-visible:bg-muted focus-visible:outline-hidden">{e}</button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
