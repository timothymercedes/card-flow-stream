import { useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Globe, Lock, Video } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { notifyActivityFn } from '@/lib/activityNotify.functions';
import { callMessage, callTitle, callView, type CallAudience } from '@/lib/chatCall';
import { tx, useTxLanguage } from '@/lib/phase2Text';

/** The call as one member may see it: their own invitation, and the room only if they may read it. */
export function ChatCallCard({ streamId, senderName }: { streamId: string; senderName: string }) {
  useTxLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = ['chat-call', streamId, user?.id];
  const query = useQuery({
    queryKey: key, enabled: !!user, refetchInterval: 15_000,
    queryFn: async () => {
      const [stream, invite] = await Promise.all([
        supabase.from('live_streams').select('id,seller_id,status,ended_at').eq('id', streamId).maybeSingle(),
        supabase.from('stream_collab_invites').select('id,status').eq('stream_id', streamId).eq('invitee_id', user!.id).maybeSingle(),
      ]);
      if (stream.error || invite.error) throw new Error('unavailable');
      return { stream: stream.data, invite: invite.data };
    },
  });
  async function answer(status: 'accepted' | 'declined') {
    const invite = query.data?.invite;
    if (!invite || busy) return;
    setBusy(true);
    const { error } = await supabase.from('stream_collab_invites').update({ status }).eq('id', invite.id);
    setBusy(false);
    if (error) return void toast.error(tx('That could not be saved. Please try again.'));
    await client.invalidateQueries({ queryKey: key });
    // Enter only a room this member can already open; a private room opens once the host is live.
    if (status === 'accepted' && query.data?.stream) navigate({ to: '/live/$id', params: { id: streamId } });
  }
  const view = user && query.data ? callView(user.id, query.data.stream, query.data.invite) : null;
  const live = query.data?.stream?.status === 'live';
  return <div data-testid="chat-call-card" data-call-view={view ?? 'loading'} className="min-w-[13rem] max-w-full rounded-xl border border-gold/40 bg-background/70 p-3 text-foreground">
    <p className="flex items-center gap-2 text-sm font-semibold"><Video className="size-4 shrink-0 text-gold" /><span className="min-w-0">{tx('Flex Live video call')}</span></p>
    {query.isError && <p role="alert" className="mt-1 text-xs text-muted-foreground">{tx('Call status couldn’t load.')}</p>}
    {view && view !== 'ended' && view !== 'offline' && view !== 'unavailable' && view !== 'declined' && <p className="mt-1 text-xs">{live ? <span className="rounded bg-emerald-500 px-1.5 py-0.5 text-[10px] font-bold uppercase text-black">{tx('Live now')}</span> : view === 'invited' ? <span className="text-muted-foreground">{tx('{{name}} invited you to a video call', { name: `@${senderName}` })}</span> : <span className="text-muted-foreground">{tx('Waiting for the host’s camera…')}</span>}</p>}
    {view === 'ended' && <p className="mt-1 text-xs text-muted-foreground">{tx('Call ended')}</p>}
    {view === 'offline' && <p className="mt-1 text-xs text-muted-foreground">{tx('This call isn’t live right now. You can join here when the host is live.')}</p>}
    {view === 'declined' && <p className="mt-1 text-xs text-muted-foreground">{tx('You declined this call.')}</p>}
    {view === 'unavailable' && <p className="mt-1 text-xs text-muted-foreground">{tx('This call isn’t available to you.')}</p>}
    {view === 'host' && <Button asChild size="sm" className="mt-2 min-h-11 w-full bg-emerald-600 text-white hover:bg-emerald-500"><Link to="/live/$id" params={{ id: streamId }}>{tx('Return to call')}</Link></Button>}
    {view === 'accepted' && <Button asChild size="sm" className="mt-2 min-h-11 w-full bg-emerald-600 text-white hover:bg-emerald-500"><Link to="/live/$id" params={{ id: streamId }}>{tx('Join call')}</Link></Button>}
    {view === 'watch' && <Button asChild size="sm" variant="outline" className="mt-2 min-h-11 w-full"><Link to="/live/$id" params={{ id: streamId }}>{tx('Watch')}</Link></Button>}
    {view === 'invited' && (later
      ? <><p className="mt-1 text-xs text-muted-foreground">{tx('You can join for as long as the call is live.')}</p><Button size="sm" className="mt-2 min-h-11 w-full bg-emerald-600 text-white hover:bg-emerald-500" disabled={busy} onClick={() => answer('accepted')}>{tx('Join call')}</Button></>
      : <div className="mt-2 grid grid-cols-1 gap-2">
          <Button size="sm" className="min-h-11 bg-emerald-600 text-white hover:bg-emerald-500" disabled={busy} onClick={() => answer('accepted')}>{tx('Accept')}</Button>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={() => setLater(true)}>{tx('Join later')}</Button>
            <Button size="sm" variant="outline" className="min-h-11" disabled={busy} onClick={() => answer('declined')}>{tx('Decline')}</Button>
          </div>
        </div>)}
  </div>;
}
