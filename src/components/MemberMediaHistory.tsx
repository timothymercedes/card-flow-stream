import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Link } from '@tanstack/react-router';
import { Lock } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { shareMemberMediaUpdate } from '@/lib/memberMediaShare.functions';
import { historyPublicUrl, isShareableBucket, MEDIA_KIND_LABEL, originalDateText, type MemberMediaKind } from '@/lib/memberMediaShare';

/**
 * The owner's own earlier pictures (profile pictures, store logos and banners) with their original dates.
 * Only the owner can read these records. Nothing here is shown to anyone else unless the owner posts it.
 */
export function MemberMediaHistory({ userId }: { userId: string }) {
  const client = useQueryClient();
  const share = useServerFn(shareMemberMediaUpdate);
  const q = useQuery({
    queryKey: ['member-media-history', userId],
    queryFn: async () => {
      const { data, error } = await supabase.from('member_media_history').select('id,kind,bucket,object_path,uploaded_at,is_current').eq('user_id', userId).order('uploaded_at', { ascending: false, nullsFirst: false }).order('id').limit(200);
      if (error) throw error;
      return (data ?? []).filter((r) => isShareableBucket(r.bucket));
    },
    staleTime: 60_000,
  });
  const post = useMutation({
    mutationFn: (id: string) => share({ data: { id } }),
    onSuccess: (r) => {
      if (!r.ok) { toast.error(r.reason); return; }
      toast.success(r.status === 'already' ? 'This picture is already in Community.' : r.status === 'pending' ? 'Sent for a quick review before it appears in Community.' : 'Posted to Community.');
      void client.invalidateQueries({ queryKey: ['feed'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Could not post this picture.'),
  });
  if (q.isPending || q.isError || !q.data.length) return null;
  const base = import.meta.env.VITE_SUPABASE_URL as string;
  return <section aria-label="Your picture history" data-testid="member-media-history" className="mb-6 rounded-2xl border border-border p-3">
    <h3 className="flex items-center gap-1.5 text-sm font-bold"><Lock className="h-3.5 w-3.5" /> Your picture history</h3>
    <p className="mt-0.5 text-xs text-muted-foreground">Only you can see these. Post one to Community if you want others to see it; it keeps its original date. <Link to="/feed" className="font-semibold text-primary underline">Open Community</Link></p>
    <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {q.data.map((m) => {
        const date = originalDateText(m.uploaded_at);
        return <li key={m.id} className="min-w-0 overflow-hidden rounded-xl bg-muted/40">
          <img src={historyPublicUrl(base, m.bucket, m.object_path)} alt={MEDIA_KIND_LABEL[m.kind as MemberMediaKind] ?? 'Picture'} loading="lazy" className="aspect-square w-full object-cover" />
          <div className="space-y-1 p-2">
            <p className="truncate text-xs font-bold">{MEDIA_KIND_LABEL[m.kind as MemberMediaKind] ?? 'Picture'}{m.is_current ? ' · Current' : ''}</p>
            <p className="truncate text-[11px] text-muted-foreground">{date ?? 'Date not recorded'}</p>
            <Button type="button" size="sm" variant="outline" className="h-8 w-full text-xs" disabled={post.isPending} onClick={() => post.mutate(m.id)}>Post to Community</Button>
          </div>
        </li>;
      })}
    </ul>
  </section>;
}
