import { useState } from "react";
import { Sticker } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CHAT_STICKERS } from "@/lib/chatStickers";
import { tx } from "@/lib/phase2Text";

/** A tray of stickers; choosing one sends it straight away as its own message. */
export function StickerPicker({ onSend, disabled = false }: { onSend: (sticker: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0" aria-label={tx("Send a sticker")} title={tx("Send a sticker")} disabled={disabled}><Sticker className="size-5" /></Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="z-[300] w-[18.5rem] max-w-[calc(100vw-1.5rem)] p-2" onOpenAutoFocus={(e) => e.preventDefault()}>
        <p className="px-1 pb-1 text-xs font-bold text-gold">{tx("Stickers")}</p>
        <div role="group" aria-label={tx("Stickers")} className="grid max-h-60 grid-cols-5 gap-1 overflow-y-auto">
          {CHAT_STICKERS.map((s) => (
            <button key={s} type="button" aria-label={tx("Send sticker {{label}}", { label: s })} onClick={() => { setOpen(false); onSend(s); }}
              className="flex h-12 w-12 items-center justify-center rounded-lg text-3xl hover:bg-muted focus-visible:bg-muted focus-visible:outline-hidden">{s}</button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
