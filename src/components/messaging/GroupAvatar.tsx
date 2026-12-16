import { StorageImage } from '@/components/StorageMedia';
import { useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Camera, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { compressImage } from "@/lib/imageCompress";
import { groupMediaFolder } from "@/lib/groupChat";
import { groupPictureProblem } from "@/lib/groupPicture";
import { setGroupPictureFn } from "@/lib/groupPicture.functions";
import { tx } from "@/lib/phase2Text";
import { uploadMessageFile, useMessageMedia } from "./media";

/** The group's picture for members and invited people; the gold group mark when it has none or it cannot load. */
export function GroupAvatar({ groupId, picturePath, name, size = "md" }: { groupId: string; picturePath: string | null | undefined; name: string; size?: "sm" | "md" | "lg" }) {
  const { url } = useMessageMedia(picturePath ? groupId : null, "group-picture", !!picturePath, picturePath ?? null);
  const box = size === "lg" ? "h-20 w-20" : size === "sm" ? "h-9 w-9" : "h-10 w-10";
  if (picturePath && url) return <StorageImage src={url} alt={tx("{{label}} group picture", { label: name })} data-testid="group-picture" className={`${box} shrink-0 rounded-full object-cover ring-1 ring-gold/40`} />;
  return <span className={`${box} flex shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold ring-1 ring-gold/30`}><Users className={size === "lg" ? "h-8 w-8" : "h-5 w-5"} aria-hidden="true" /></span>;
}

/** Change or remove the picture. Shown only to the group's owner and administrators; the server rechecks. */
export function GroupPictureEditor({ userId, groupId, picturePath, name, onSaved }: { userId: string; groupId: string; picturePath: string | null | undefined; name: string; onSaved: (path: string | null) => void }) {
  const save = useServerFn(setGroupPictureFn);
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  async function apply(path: string | null) {
    const r = await save({ data: { groupId, path } });
    if (!r.ok) throw new Error(r.reason === "not_allowed" ? tx("Only the group's owner and administrators can change its picture") : r.reason === "bad_file" ? tx("Choose a JPG, PNG or WebP picture") : tx("The picture could not be saved. Please try again."));
    onSaved(r.path);
  }
  async function choose(chosen: File) {
    setBusy(true);
    try {
      const file = await compressImage(chosen, { maxDimension: 512, quality: 0.85 });
      const problem = groupPictureProblem(file);
      if (problem) throw new Error(tx(problem));
      const path = await uploadMessageFile(groupMediaFolder(userId, groupId), file, file.type);
      await apply(path);
      toast.success(tx("Group picture updated"));
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : tx("The picture could not be saved. Please try again."));
    } finally { setBusy(false); }
  }
  async function remove() {
    setBusy(true);
    try { await apply(null); toast.success(tx("Group picture removed")); }
    catch (e) { toast.error(e instanceof Error && e.message ? e.message : tx("The picture could not be saved. Please try again.")); }
    finally { setBusy(false); }
  }
  return (
    <section className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3" data-testid="group-picture-editor">
      <GroupAvatar groupId={groupId} picturePath={picturePath} name={name} size="lg" />
      <div className="flex min-w-0 flex-wrap gap-2">
        <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-hidden="true" tabIndex={-1}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void choose(f); }} />
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => picker.current?.click()} className="border-gold/50">
          <Camera className="h-4 w-4" aria-hidden="true" />{busy ? tx("Saving…") : picturePath ? tx("Change picture") : tx("Add group picture")}
        </Button>
        {picturePath && <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void remove()} className="border-destructive/40 text-destructive hover:bg-destructive/10"><Trash2 className="h-4 w-4" aria-hidden="true" />{tx("Remove picture")}</Button>}
      </div>
    </section>
  );
}
