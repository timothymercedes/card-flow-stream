import { useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useSavedItems } from "@/hooks/useSavedItems";
import type { SavedItemSource } from "@/lib/accountSync";

/**
 * Private Save for PB Bazaar products, Community posts and Reels. It is not a reaction: nobody else sees
 * or counts it. Shown only to a signed-in member whose account can hold bookmarks, so it never pretends.
 */
export function SaveItemButton({ source, itemId, rail = false, className = "" }: { source: SavedItemSource; itemId: string; rail?: boolean; className?: string }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { status, isSaved, toggle } = useSavedItems();
  const [busy, setBusy] = useState(false);
  if (!user || status !== "on") return null;
  const saved = isSaved(source, itemId);
  const label = saved ? t("saved.remove") : t("saved.save");
  const Icon = saved ? BookmarkCheck : Bookmark;
  async function press() {
    setBusy(true);
    try {
      const outcome = await toggle(source, itemId);
      if (outcome === "saved") toast.success(t("saved.done"));
      else if (outcome === "removed") toast.success(t("saved.removed"));
      else if (outcome === "full") toast.error(t("saved.full"));
      else toast.error(t("saved.failed"));
    } finally { setBusy(false); }
  }
  return (
    <button type="button" onClick={() => void press()} disabled={busy} aria-pressed={saved} aria-label={label} title={label} data-testid="save-item"
      className={rail ? className : `inline-flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium hover:bg-accent disabled:opacity-60 ${saved ? "text-highlight" : "text-foreground"} ${className}`}>
      <Icon className={rail ? `h-5 w-5 ${saved ? "text-highlight" : ""}` : "size-4"} aria-hidden="true" />
      {!rail && <span>{saved ? t("saved.savedShort") : t("saved.saveShort")}</span>}
    </button>
  );
}
