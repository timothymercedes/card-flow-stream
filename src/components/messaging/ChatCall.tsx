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
import { startChatCall, type CallPerson } from '@/lib/chatCallStart';
import { tx, useTxLanguage } from '@/lib/phase2Text';

type ButtonProps = {
  /** Shown in the confirmation: the other person's name or the group's name. */
  name: string;
  people: readonly CallPerson[];
  /** Groups may also choose a public room; a private conversation is always private. */
  group?: boolean;
  disabled?: boolean;
  /** Posts the call message into this chat; resolves false when the chat refused it. */
  onPost: (content: string) => Promise<boolean>;
};

export function ChatCallButton({ name, people, group = false, disabled = false, onPost }: ButtonProps) {
  useTxLanguage();
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const notify = useServerFn(notifyActivityFn);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audience, setAudience] = useState<CallAudience>('private');

  async function start() {
    if (!user || !profile?.username || busy) return;
    setBusy(true);
    try {
      const call = await startChatCall({ hostId: user.id, hostUsername: profile.username, title: callTitle(name), audience: group ? audience : 'private', people });
      await onPost(callMessage(call.streamId));
      void Promise.all(call.invited.map(p => notify({ data: { event: 'collab_invite', streamId: call.streamId, inviteeId: p.id, variant: 'flex' } }).catch(() => null)));
      if (call.notInvited.length) toast.warning(tx('The call started, but these people could not be invited: {{names}}', { names: call.notInvited.map(p => `@${p.username}`).join(', ') }), { duration: 9000 });
      setOpen(false);
      navigate({ to: '/live/$id', params: { id: call.streamId } });
    } catch (error) {
      // The reason is one of the fixed setup messages from room creation; keep it for diagnosis.
      console.error('chat call start failed:', error instanceof Error ? error.message : 'unknown');
      // Private rooms stay closed until protected playback is configured; never fall back to a public room.
      const closed = error instanceof Error && /Private Flex is unavailable/i.test(error.message);
      toast.error(closed ? tx('Private video calls aren’t switched on yet. Nothing was started.') : tx('The video call could not be started. Please try again.'), { duration: 8000 });
    } finally {
      setBusy(false);
    }
  }

  const choice = (value: CallAudience, Icon: typeof Lock, title: string, text: string) => <button type="button" role="radio" aria-checked={audience === value} onClick={() => setAudience(value)} className={`grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-xl border p-3 text-left ${audience === value ? 'border-gold bg-gold/10' : 'border-border'}`}>
    <Icon className={`mt-0.5 size-4 shrink-0 ${audience === value ? 'text-gold' : 'text-muted-foreground'}`} />
    <span className="min-w-0"><span className="block text-sm font-semibold">{title}</span><span className="block text-xs text-muted-foreground">{text}</span></span>
  </button>;

  return <>
    <Button size="icon" variant="ghost" disabled={disabled || !people.length} title={tx('Start a video call')} aria-label={tx('Start a video call')} onClick={() => setOpen(true)} data-testid="chat-call-button"><Video className="h-4 w-4" /></Button>
    <Dialog open={open} onOpenChange={v => !busy && setOpen(v)}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{tx('Flex Live video call')}</DialogTitle>
          <DialogDescription>{tx('This opens a Flex Live room and invites {{name}}. No selling or bidding happens in a call.', { name })}</DialogDescription>
        </DialogHeader>
        {group && <div role="radiogroup" aria-label={tx('Who can watch?')} className="space-y-2">
          <p className="text-sm font-semibold">{tx('Who can watch?')}</p>
          {choice('private', Lock, tx('Private group'), tx('Only invited members of this chat can enter. It is not shown anywhere else.'))}
          {choice('everyone', Globe, tx('Everyone'), tx('Anyone can watch. Only people you invite can use their camera and microphone.'))}
        </div>}
        <p className="text-xs text-muted-foreground">{tx('Up to 6 people can be invited to use their camera. Invited people must be verified adults.')}</p>
        <DialogFooter className="gap-2">
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => setOpen(false)}>{tx('Cancel')}</Button>
          <Button className="min-h-11 bg-emerald-600 text-white hover:bg-emerald-500" disabled={busy} onClick={start} data-testid="chat-call-start">{busy ? tx('Starting…') : tx('Start call')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}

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
