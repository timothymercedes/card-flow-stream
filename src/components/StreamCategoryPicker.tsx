import { useState } from "react";
import { X } from "lucide-react";
import { STREAM_TYPES, type StreamType, type TcgTag } from "@/lib/streamTaxonomy";
import { LiveCategorySelect } from "@/components/live/LiveCategorySelect";
import { chosenCategories } from "@/lib/liveCategories";

type Props = {
  open: boolean;
  initialType?: StreamType;
  lockType?: boolean; // e.g. forced to show_off
  initialTags?: TcgTag[];
  onCancel: () => void;
  onConfirm: (v: { stream_type: StreamType; tcg_tags: TcgTag[] }) => void;
  title?: string;
};

export function StreamCategoryPicker({ open, initialType = "auction", lockType, initialTags = [], onCancel, onConfirm, title = "Categorize your stream" }: Props) {
  const [type, setType] = useState<StreamType>(initialType);
  const [tags, setTags] = useState<TcgTag[]>(initialTags);
  if (!open) return null;
  const canSubmit = chosenCategories(tags).length > 0;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center" onClick={onCancel}>
      <div onClick={(e) => e.stopPropagation()} className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl bg-card p-4">
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold">{title}</p>
          <button onClick={onCancel}><X className="h-4 w-4" /></button>
        </div>

        {!lockType && (
          <div>
            <p className="mb-1.5 text-[11px] font-bold text-muted-foreground">Stream type</p>
            <div className="grid grid-cols-2 gap-1.5">
              {STREAM_TYPES.map((s) => (
                <button key={s.value} onClick={() => setType(s.value)}
                  className={`rounded-lg px-2 py-2 text-xs font-bold ${type === s.value ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                  {s.emoji} {s.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <p className="mb-1.5 text-[11px] font-bold text-muted-foreground">Categories <span className="text-destructive">*</span></p>
          <LiveCategorySelect compact value={tags} onChange={(next) => setTags(next as TcgTag[])} />
        </div>

        <button
          disabled={!canSubmit}
          onClick={() => onConfirm({ stream_type: type, tcg_tags: tags })}
          className="w-full rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:opacity-50">
          {canSubmit ? "Continue" : "Pick at least one category"}
        </button>
      </div>
    </div>
  );
}
