import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link } from '@tanstack/react-router';
import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { shareMemberMediaUpdate } from '@/lib/memberMediaShare.functions';
import { deleteAlbumPicture, syncProfilePictureAlbum } from '@/lib/memberPhotoAlbum.functions';
import { historyPublicUrl, isShareableBucket, MEDIA_KIND_LABEL, originalDateText, type MemberMediaKind } from '@/lib/memberMediaShare';
import { tx } from '@/lib/phase2Text';
import { SocialEngagement } from '@/components/SocialEngagement';

/**
 * The owner's own pictures (profile pictures, store logos and banners) with their original dates.
 * A profile picture, cover photo, store logo or banner the member replaced stays in their Photos for visitors until the
 * member hides or deletes it.
 * Only the owner reads these records; visitors receive the shown pictures from the server.
 */
export function MemberMediaHistory({ userId }: { userId: string }) {
  const client = useQueryClient();
  const share = useServerFn(shareMemberMediaUpdate);
  const sync = useServerFn(syncProfilePictureAlbum);
  const remove = useServerFn(deleteAlbumPicture);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const key = ['member-media-history', userId];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await supabase.from('member_media_history').select('id,kind,bucket,object_path,uploaded_at,is_current,visibility').eq('user_id', userId).order('uploaded_at', { ascending: false, nullsFirst: false }).order('id').limit(200);
      if (error) throw error;
      const base = import.meta.env.VITE_SUPABASE_URL as string;
      // Each picture's own Community post (made automatically when the picture was saved), if it has one.
      const made = await supabase.from('posts').select('id,activity_source_id').eq('user_id', userId).in('activity_kind', ['profile_picture', 'cover_photo', 'store_logo', 'store_banner']).is('deleted_at', null).limit(300);
      const postOf = new Map((made.data ?? []).map((p) => [p.activity_source_id, p.id]));
      const out: Array<NonNullable<typeof data>[number] & { url: string; shareable: boolean; post_id: string | null }> = [];
      for (const r of data ?? []) {
        if (isShareableBucket(r.bucket)) { out.push({ ...r, url: historyPublicUrl(base, r.bucket, r.object_path), shareable: true, post_id: postOf.get(r.id) ?? null }); continue; }
        // An earlier cover photo is kept in private storage: the owner opens it through a short-lived link.
        if (r.kind !== 'cover_photo' || r.is_current) continue;
        const signed = await supabase.storage.from(r.bucket).createSignedUrl(r.object_path, 3600);
        if (!signed.error && signed.data?.signedUrl) out.push({ ...r, url: signed.data.signedUrl, shareable: false, post_id: postOf.get(r.id) ?? null });
      }
      return out;
    },
    staleTime: 60_000,
  });
  // Opening Photos brings the album up to date with the picture in use now (a new picture added, a replaced one kept).
  useEffect(() => {
    let cancelled = false;
    void sync().then((r) => { if (!cancelled && (r.added || r.changed)) void client.invalidateQueries({ queryKey: ['member-media-history', userId] }); }).catch(() => {});
    const onChange = () => { void sync().then(() => client.invalidateQueries({ queryKey: ['member-media-history', userId] })).catch(() => {}); };
    window.addEventListener('pb:profile-changed', onChange);
    return () => { cancelled = true; window.removeEventListener('pb:profile-changed', onChange); };
  }, [sync, client, userId]);
  const post = useMutation({
    mutationFn: (id: string) => share({ data: { id } }),
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.reason); return; }
      toast.success(r.status === 'already' ? tx("This picture is already in Community.") : r.status === 'pending' ? tx("Sent for a quick review before it appears in Community.") : tx("Posted to Community."));
      void client.invalidateQueries({ queryKey: ['feed'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : tx("Could not post this picture.")),
  });
  const show = useMutation({
    mutationFn: async (v: { id: string; visibility: 'public' | 'private' }) => {
      const { data, error } = await supabase.rpc('set_member_media_visibility', { _id: v.id, _visibility: v.visibility });
      if (error || data !== true) throw new Error(tx("Could not change who sees this picture. Please try again."));
      return v;
    },
    onSuccess: (v) => { toast.success(v.visibility === 'public' ? tx("Shown in your Photos for visitors.") : tx("Hidden. Only you can see it now.")); void client.invalidateQueries({ queryKey: key }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : tx("Could not change who sees this picture.")),
  });
  const del = useMutation({
    mutationFn: (id: string) => remove({ data: { id } }),
    onSuccess: (r) => {
      setConfirmId(null);
      if (!r.ok) { toast.error(r.reason); return; }
      toast.success(r.fileRemoved ? tx("Picture deleted.") : tx("Removed from your Photos. Your Community post still shows it."));
      void client.invalidateQueries({ queryKey: key });
    },
    onError: (e) => { setConfirmId(null); toast.error(e instanceof Error ? e.message : tx("Could not delete this picture.")); },
  });
  if (q.isPending || q.isError || !q.data.length) return null;
  const busy = post.isPending || show.isPending || del.isPending;
  return <section aria-label={tx("Your pictures")} data-testid="member-media-history" className="mb-6 rounded-2xl border border-border p-3">
    <h3 className="text-sm font-bold">{tx("Your pictures")}</h3>
    <p className="mt-0.5 text-xs text-muted-foreground">{tx("When you change your profile picture, cover photo, store logo or store banner, the earlier one stays in your Photos for visitors until you hide or delete it.")} <Link to="/feed" className="font-semibold text-primary underline">{tx("Open Community")}</Link></p>
    <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {q.data.map((m) => {
        const date = originalDateText(m.uploaded_at);
        const label = tx(MEDIA_KIND_LABEL[m.kind as MemberMediaKind] ?? tx("Picture"));
        const shown = m.is_current || m.visibility === 'public';
        return <li key={m.id} data-testid="member-media-item" className="min-w-0 overflow-hidden rounded-xl bg-muted/40">
          <img src={m.url} alt={label} loading="lazy" className="aspect-square w-full object-cover" />
          <div className="space-y-1 p-2">
            <p className="truncate text-xs font-bold">{label}{m.is_current ? ` · ${tx('In use now')}` : ''}</p>
            <p className="truncate text-[11px] text-muted-foreground">{date ?? tx("Date not recorded")}</p>
            <p className="flex items-center gap-1 truncate text-[11px] font-semibold" data-testid="member-media-audience">{shown ? <><Eye className="h-3 w-3 shrink-0" aria-hidden="true" />{tx('Visitors can see it')}</> : <><EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />{tx('Only you')}</>}</p>
            {!m.is_current && <Button type="button" size="sm" variant="outline" className="h-8 w-full text-xs" disabled={busy} onClick={() => show.mutate({ id: m.id, visibility: m.visibility === 'public' ? 'private' : 'public' })}>{m.visibility === 'public' ? tx("Hide from visitors") : tx("Show in my Photos")}</Button>}
            {m.shareable && !m.post_id && <Button type="button" size="sm" variant="outline" className="h-8 w-full text-xs" disabled={busy} onClick={() => post.mutate(m.id)}>{tx("Post to Community")}</Button>}
            {m.post_id && shown && <details data-testid="member-media-engagement" className="text-[11px]"><summary className="cursor-pointer py-1 font-semibold text-primary">{tx("In Community: reactions and comments")}</summary><SocialEngagement source="feed" postId={m.post_id} allowComments /></details>}
            {!m.is_current && (confirmId === m.id
              ? <div role="alertdialog" aria-label={tx("Delete this picture")} className="space-y-1 rounded-md border border-destructive/40 p-1.5">
                  <p className="text-[11px]">{tx("Delete this picture? This can't be undone.")}</p>
                  <div className="grid grid-cols-2 gap-1"><Button type="button" size="sm" variant="outline" className="h-8 text-xs" disabled={busy} onClick={() => setConfirmId(null)}>{tx("Keep")}</Button><Button type="button" size="sm" variant="destructive" className="h-8 text-xs" disabled={busy} onClick={() => del.mutate(m.id)}>{tx("Delete")}</Button></div>
                </div>
              : <Button type="button" size="sm" variant="ghost" className="h-8 w-full text-xs text-destructive" disabled={busy} onClick={() => setConfirmId(m.id)}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />{tx('Delete')}</Button>)}
          </div>
        </li>;
      })}
    </ul>
  </section>;
}
