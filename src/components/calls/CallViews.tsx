import { StorageImage } from '@/components/StorageMedia';
// What a private call looks like: the incoming-call card, the full call screen, the small floating
// window, and the hidden players that keep everyone's sound going on every page.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Mic, MicOff, Minimize2, Phone, PhoneOff, PictureInPicture2, RefreshCw, UserPlus, Users, Video, VideoOff, Volume2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { tx, useTxLanguage } from '@/lib/phase2Text';
import { clampToScreen, clock, currentCallInvitation, gridColumns, secondsLeft } from '@/lib/privateCall';
import { usePrivateCall, type Person, type Ring } from './PrivateCallProvider';

const db = supabase as any;
const canPickOutput = () => typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype;

function Face({ name, url, size }: { name: string; url: string | null; size: number }) {
  const [broken, setBroken] = useState(false);
  return url && !broken
    ? <StorageImage src={url} alt="" width={size} height={size} onError={() => setBroken(true)} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    : <span aria-hidden className="grid shrink-0 place-items-center rounded-full bg-muted font-bold uppercase text-muted-foreground" style={{ width: size, height: size, fontSize: size * 0.4 }}>{name.slice(0, 1) || '?'}</span>;
}

function Player({ stream, muted, className }: { stream: MediaStream | null; muted?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted ?? true} className={className} />;
}

/** Everyone's sound, kept playing whichever page or window is showing. */
export function RemoteAudio({ remotes, sinkId }: { remotes: Record<string, MediaStream>; sinkId: string }) {
  return <div aria-hidden className="hidden">{Object.entries(remotes).map(([id, stream]) => <Sound key={id} stream={stream} sinkId={sinkId} />)}</div>;
}
function Sound({ stream, sinkId }: { stream: MediaStream; sinkId: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (ref.current) { ref.current.srcObject = stream; void ref.current.play().catch(() => undefined); } }, [stream]);
  useEffect(() => { const el = ref.current as (HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> }) | null; if (sinkId && el?.setSinkId) void el.setSinkId(sinkId).catch(() => undefined); }, [sinkId]);
  return <audio ref={ref} autoPlay />;
}

/** A soft two-tone ring made in the browser; phones also vibrate where they allow it. */
function useRinging(active: boolean, incoming: boolean) {
  useEffect(() => {
    if (!active) return;
    let context: AudioContext | null = null;
    const ring = () => {
      try {
        context ??= new AudioContext();
        void context.resume();
        const at = context.currentTime;
        for (const [offset, pitch] of (incoming ? [[0, 660], [0.35, 880]] : [[0, 440]]) as [number, number][]) {
          const tone = context.createOscillator(), level = context.createGain();
          tone.frequency.value = pitch; level.gain.setValueAtTime(0.0001, at + offset);
          level.gain.exponentialRampToValueAtTime(incoming ? 0.2 : 0.06, at + offset + 0.03); level.gain.exponentialRampToValueAtTime(0.0001, at + offset + (incoming ? 0.3 : 0.9));
          tone.connect(level).connect(context.destination); tone.start(at + offset); tone.stop(at + offset + 1);
        }
        if (incoming) navigator.vibrate?.([300, 150, 300]);
      } catch { /* sound is optional; the card is always shown */ }
    };
    ring();
    const timer = window.setInterval(ring, incoming ? 2200 : 3000);
    return () => { window.clearInterval(timer); navigator.vibrate?.(0); void context?.close().catch(() => undefined); };
  }, [active, incoming]);
}

export function IncomingCalls({ rings, serverOffset, onExpire }: { rings: Ring[]; serverOffset: number; onExpire: () => void }) {
  useTxLanguage();
  const { accept, decline } = usePrivateCall();
  const [, setTick] = useState(0);
  const shown = rings.filter(r => currentCallInvitation(r, Date.now() + serverOffset));
  const ringing = shown.some(r => r.my_status === 'ringing');
  useRinging(ringing, true);
  useEffect(() => {
    if (!rings.some(r => r.my_status === 'ringing')) return;
    const timer = window.setInterval(() => {
      setTick(n => n + 1);
      if (rings.some(r => r.my_status === 'ringing' && secondsLeft(r.ring_expires_at, Date.now() + serverOffset) === 0)) onExpire();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [onExpire, rings, serverOffset]);
  if (!shown.length) return null;
  return <div className="pointer-events-none fixed inset-x-0 top-0 z-[210] flex flex-col items-center gap-2 p-3 pt-[max(0.75rem,env(safe-area-inset-top))]" role="region" aria-label={tx('Incoming calls')}>
    {shown.map(ring => {
      const who = `@${ring.caller_username ?? 'member'}`;
      const kind = ring.my_status === 'joined' ? tx('You have a call in progress')
        : ring.group_id ? (ring.kind === 'video' ? tx('Incoming group video call') : tx('Incoming group voice call'))
        : ring.kind === 'video' ? tx('Incoming video call') : tx('Incoming voice call');
      return <div key={ring.call_id} role="alertdialog" aria-label={`${kind} ${who}`} data-testid="incoming-call"
        className="pointer-events-auto grid w-full max-w-sm grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-2xl border border-gold/50 bg-card p-3 text-card-foreground shadow-2xl">
        <Face name={ring.caller_username ?? '?'} url={ring.caller_avatar} size={52} />
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-gold">{ring.kind === 'video' ? <Video className="size-3.5 shrink-0" /> : <Phone className="size-3.5 shrink-0" />}<span className="truncate">{kind}</span></p>
          <p className="truncate text-base font-bold">{who}</p>
          {ring.group_name && <p className="flex items-center gap-1 truncate text-xs text-muted-foreground"><Users className="size-3 shrink-0" />{ring.group_name}</p>}
        </div>
        <div className="col-span-2 grid grid-cols-2 gap-2">
          <Button variant="destructive" className="min-h-11" onClick={() => void decline(ring)} data-testid="call-decline"><PhoneOff className="mr-1.5 size-4" />{ring.my_status === 'joined' ? tx('Leave call') : tx('Decline')}</Button>
          <Button className="min-h-11 bg-emerald-600 text-white hover:bg-emerald-500" onClick={() => void accept(ring)} data-testid="call-accept"><Phone className="mr-1.5 size-4" />{ring.my_status === 'joined' ? tx('Rejoin') : tx('Accept')}</Button>
        </div>
      </div>;
    })}
  </div>;
}

/** Who is speaking, from the loudness of each person's sound. */
function useSpeaker(remotes: Record<string, MediaStream>): string | null {
  const [speaker, setSpeaker] = useState<string | null>(null);
  const key = Object.entries(remotes).map(([id, s]) => `${id}:${s.getAudioTracks().map(t => t.id).join()}`).join('|');
  useEffect(() => {
    const entries = Object.entries(remotes).filter(([, s]) => s.getAudioTracks().length);
    if (!entries.length) { setSpeaker(null); return; }
    let context: AudioContext;
    try { context = new AudioContext(); } catch { return; }
    const meters = entries.map(([id, stream]) => {
      const analyser = context.createAnalyser(); analyser.fftSize = 256;
      context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(analyser);
      return { id, analyser, data: new Uint8Array(analyser.frequencyBinCount) };
    });
    const timer = window.setInterval(() => {
      let loudest: string | null = null, top = 18;
      for (const m of meters) {
        m.analyser.getByteFrequencyData(m.data);
        const level = m.data.reduce((sum, v) => sum + v, 0) / m.data.length;
        if (level > top) { top = level; loudest = m.id; }
      }
      setSpeaker(prev => loudest ?? prev);
    }, 400);
    return () => { window.clearInterval(timer); void context.close().catch(() => undefined); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return speaker;
}

function Tile({ person, stream, self, speaking, note }: { person: Person; stream: MediaStream | null; self: boolean; speaking: boolean; note: string | null }) {
  const picture = !!stream && person.video_on && stream.getVideoTracks().length > 0;
  return <div data-testid="call-tile" data-user={person.user_id} className={`relative grid min-h-0 min-w-0 place-items-center overflow-hidden rounded-2xl bg-muted/40 ${speaking ? 'ring-3 ring-gold' : 'ring-1 ring-border'}`}>
    {picture ? <Player stream={stream} className={`size-full object-cover ${self ? '-scale-x-100' : ''}`} /> : <Face name={person.username} url={person.avatar_url} size={84} />}
    <div className="absolute inset-x-2 bottom-2 flex items-center gap-1.5 rounded-full bg-background/75 px-2.5 py-1 text-xs font-semibold backdrop-blur-sm">
      {!person.audio_on && <MicOff className="size-3.5 shrink-0 text-destructive" aria-label={tx('Microphone off')} />}
      <span className="min-w-0 truncate">{self ? tx('You') : `@${person.username}`}</span>
      {note && <span className="ml-auto shrink-0 text-muted-foreground">{note}</span>}
    </div>
  </div>;
}

function useCallPeople() {
  const api = usePrivateCall();
  const { people, me, remotes, local, muted, cameraOn, connection } = api;
  const speaker = useSpeaker(remotes);
  const shown = useMemo(() => people.filter(p => p.status === 'joined' || p.status === 'ringing')
    .sort((a, b) => Number(b.user_id === me) - Number(a.user_id === me)), [me, people]);
  const tiles = shown.map(person => {
    const self = person.user_id === me;
    const view: Person = self ? { ...person, audio_on: !muted, video_on: cameraOn } : person;
    const note = person.status === 'ringing' ? tx('Ringing…') : self ? (connection === 'connected' ? null : connection === 'reconnecting' ? tx('Reconnecting…') : tx('Connecting…'))
      : !remotes[person.user_id] ? tx('Connecting…') : null;
    return { person: view, self, stream: self ? local : remotes[person.user_id] ?? null, speaking: !self && speaker === person.user_id, note };
  });
  return { ...api, tiles, speaker };
}

function Countdown({ left, waiting }: { left: number | null; waiting: boolean }) {
  return <span data-testid="call-countdown" aria-live="off" className={`rounded-full px-2.5 py-1 text-sm font-bold tabular-nums ${left != null && left <= 30 ? 'bg-destructive text-destructive-foreground' : left != null && left <= 120 ? 'bg-gold text-background' : 'bg-muted text-foreground'}`}>
    {waiting || left == null ? tx('Ringing…') : clock(left)}
  </span>;
}

export function CallScreen() {
  useTxLanguage();
  const api = useCallPeople();
  const { call, me, tiles, left, muted, cameraOn, toggleMute, toggleCamera, flipCamera, askForVideo, answerVideo, hangUp, setMinimized, nextSpeaker, status, local } = api;
  const [adding, setAdding] = useState(false);
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const read = () => setWide(window.innerWidth >= 768 || window.innerWidth > window.innerHeight);
    read(); window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  const outgoing = call?.status === 'ringing';
  useRinging(!!outgoing, false);
  if (!call) return null;
  const video = call.kind === 'video';
  const asked = call.videoRequestedBy;
  const hasCamera = !!local?.getVideoTracks().length;
  const full = tiles.length >= call.maxParticipants;
  const round = 'size-12 rounded-full p-0 sm:size-14';
  return <div className="fixed inset-0 z-[200] grid grid-rows-[auto_minmax(0,1fr)_auto] bg-background text-foreground" role="dialog" aria-modal="true" aria-label={tx('Private call')} data-testid="call-screen">
    <header className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-b border-border px-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-base font-bold">{call.title}</p>
        <p className="truncate text-xs text-muted-foreground">{video ? tx('Private video call') : tx('Private voice call')} · {tx('Not recorded')}</p>
      </div>
      <Countdown left={left} waiting={!!outgoing} />
      <Button size="icon" variant="ghost" className="size-11" onClick={() => setMinimized(true)} aria-label={tx('Minimize call')} title={tx('Minimize call')} data-testid="call-minimize"><Minimize2 className="size-5" /></Button>
    </header>
    <div className="grid min-h-0 gap-2 p-2 sm:p-3" style={{ gridTemplateColumns: `repeat(${gridColumns(tiles.length, wide)}, minmax(0, 1fr))`, gridAutoRows: 'minmax(0, 1fr)' }}>
      {tiles.map(t => <Tile key={t.person.user_id} {...t} />)}
    </div>
    <footer className="border-t border-border px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
      {asked && asked !== me && <div className="mx-auto mb-3 grid max-w-md grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-xl border border-gold/50 bg-gold/10 p-2.5 text-sm" data-testid="video-request">
        <span className="min-w-0">{tx('{{name}} would like to switch to video.', { name: `@${tiles.find(t => t.person.user_id === asked)?.person.username ?? 'member'}` })}</span>
        <Button size="sm" variant="outline" className="min-h-10" onClick={() => void answerVideo(false)}>{tx('Not now')}</Button>
        <Button size="sm" className="min-h-10 bg-emerald-600 text-white hover:bg-emerald-500" onClick={() => void answerVideo(true)} data-testid="video-agree">{tx('Agree')}</Button>
      </div>}
      <div className="mx-auto flex max-w-xl flex-wrap items-center justify-center gap-2.5">
        <Button variant={muted ? 'destructive' : 'secondary'} className={round} onClick={toggleMute} aria-pressed={muted} aria-label={muted ? tx('Turn microphone on') : tx('Turn microphone off')} title={muted ? tx('Turn microphone on') : tx('Turn microphone off')} data-testid="call-mute">{muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}</Button>
        {video
          ? <Button variant={cameraOn ? 'secondary' : 'destructive'} className={round} onClick={() => void toggleCamera()} aria-pressed={!cameraOn} aria-label={cameraOn ? tx('Turn camera off') : tx('Turn camera on')} title={cameraOn ? tx('Turn camera off') : tx('Turn camera on')} data-testid="call-camera">{cameraOn ? <Video className="size-5" /> : <VideoOff className="size-5" />}</Button>
          : <Button variant="secondary" className={round} disabled={outgoing || !!asked || status?.allow_video === false} onClick={() => void askForVideo()} aria-label={tx('Ask to switch to video')} title={tx('Ask to switch to video')} data-testid="call-ask-video"><Video className="size-5" /></Button>}
        {video && hasCamera && <Button variant="secondary" className={round} onClick={() => void flipCamera()} aria-label={tx('Switch between front and rear camera')} title={tx('Switch between front and rear camera')}><RefreshCw className="size-5" /></Button>}
        {canPickOutput() && <Button variant="secondary" className={round} onClick={() => void nextSpeaker()} aria-label={tx('Change speaker or headset')} title={tx('Change speaker or headset')}><Volume2 className="size-5" /></Button>}
        <Button variant="secondary" className={round} disabled={outgoing || full || status?.allow_group === false} onClick={() => setAdding(true)} aria-label={tx('Add people')} title={full ? tx('This call is full') : tx('Add people')} data-testid="call-add"><UserPlus className="size-5" /></Button>
        <Button variant="destructive" className="h-12 rounded-full px-6 sm:h-14" onClick={() => void hangUp()} data-testid="call-end"><PhoneOff className="mr-2 size-5" />{tx('End call')}</Button>
      </div>
    </footer>
    {adding && <AddPeople onClose={() => setAdding(false)} />}
  </div>;
}

function AddPeople({ onClose }: { onClose: () => void }) {
  const { call, people, invite, me } = usePrivateCall();
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<{ id: string; username: string; avatar_url: string | null }[]>([]);
  const [sent, setSent] = useState<string[]>([]);
  const present = useMemo(() => new Set(people.filter(p => p.status === 'joined' || p.status === 'ringing').map(p => p.user_id)), [people]);
  const groupId = call?.groupId ?? null;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (groupId) {
        const { data: members } = await db.from('chat_group_members').select('user_id').eq('group_id', groupId).eq('status', 'active');
        const ids = ((members ?? []) as { user_id: string }[]).map(m => m.user_id);
        const { data } = ids.length ? await db.from('profiles').select('id, username, avatar_url').in('id', ids) : { data: [] };
        if (!cancelled) setFound(((data ?? []) as { id: string; username: string | null; avatar_url: string | null }[]).filter(p => p.username).map(p => ({ ...p, username: p.username! })));
      } else if (query.trim().length >= 2) {
        const { data } = await db.rpc('search_users', { _query: query.trim(), _limit: 12 });
        if (!cancelled) setFound(((data ?? []) as { id: string; username: string; avatar_url: string | null }[]).filter(p => p.username));
      } else setFound([]);
    })();
    return () => { cancelled = true; };
  }, [groupId, query]);
  const list = found.filter(p => p.id !== me && !present.has(p.id) && (!groupId || !query.trim() || p.username.toLowerCase().includes(query.trim().toLowerCase())));
  return <Dialog open onOpenChange={open => !open && onClose()}>
    <DialogContent className="z-[220] max-w-md">
      <DialogHeader>
        <DialogTitle>{tx('Add people')}</DialogTitle>
        <DialogDescription>{groupId ? tx('Invite other members of this group. Adding people does not add time to the call.') : tx('Invite a member you are connected with. Adding people does not add time to the call.')}</DialogDescription>
      </DialogHeader>
      <Input value={query} onChange={e => setQuery(e.target.value)} placeholder={tx('Search by username')} aria-label={tx('Search by username')} />
      <ul className="max-h-72 space-y-1 overflow-y-auto">
        {list.map(p => <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg p-1.5">
          <Face name={p.username} url={p.avatar_url} size={36} />
          <span className="truncate text-sm font-semibold">@{p.username}</span>
          <Button size="sm" className="min-h-10" disabled={sent.includes(p.id)} onClick={() => { void invite(p.id).then(ok => { if (ok) { setSent(s => [...s, p.id]); toast.success(tx('Calling {{name}}…', { name: `@${p.username}` })); } }); }}>{sent.includes(p.id) ? tx('Ringing…') : tx('Invite')}</Button>
        </li>)}
        {!list.length && <li className="p-3 text-center text-sm text-muted-foreground">{groupId || query.trim().length >= 2 ? tx('Nobody else can be added right now.') : tx('Type at least two letters of a username.')}</li>}
      </ul>
    </DialogContent>
  </Dialog>;
}

const FLOAT = { width: 168, height: 232 };
/** The small window that keeps the call on screen while the member browses. It can be dragged anywhere and never leaves the screen. */
export function FloatingCall() {
  useTxLanguage();
  const { call, tiles, speaker, left, muted, cameraOn, toggleMute, toggleCamera, hangUp, setMinimized } = useCallPeople();
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Starts above the phone's bottom bar and beside the edge, clear of checkout and message buttons.
    const place = () => setSpot(prev => clampToScreen(prev?.x ?? window.innerWidth, prev?.y ?? window.innerHeight - FLOAT.height - 96, FLOAT.width, FLOAT.height, window.innerWidth, window.innerHeight));
    place(); window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, []);
  if (!call || !spot) return null;
  const others = tiles.filter(t => !t.self);
  const featured = others.find(t => t.person.user_id === speaker && t.person.status === 'joined') ?? others.find(t => t.person.status === 'joined') ?? others[0] ?? tiles[0];
  const picture = featured && featured.stream && featured.person.video_on && featured.stream.getVideoTracks().length > 0;
  const pip = () => {
    const el = box.current?.querySelector('video') as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
    if (el?.requestPictureInPicture) void el.requestPictureInPicture().catch(() => toast.error(tx('Picture-in-picture is not available here.')));
  };
  const small = 'size-9 rounded-full p-0';
  return <div ref={box} data-testid="call-floating" role="dialog" aria-label={tx('Private call')} className="fixed z-[200] grid touch-none select-none grid-rows-[minmax(0,1fr)_auto] overflow-hidden rounded-2xl border border-gold/50 bg-card text-card-foreground shadow-2xl"
    style={{ left: spot.x, top: spot.y, width: FLOAT.width, height: FLOAT.height }}>
    <div className="relative grid min-h-0 cursor-grab place-items-center bg-muted/40 active:cursor-grabbing"
      onPointerDown={e => { drag.current = { dx: e.clientX - spot.x, dy: e.clientY - spot.y }; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (drag.current) setSpot(clampToScreen(e.clientX - drag.current.dx, e.clientY - drag.current.dy, FLOAT.width, FLOAT.height, window.innerWidth, window.innerHeight)); }}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
      {picture ? <Player stream={featured.stream} className="size-full object-cover" /> : <Face name={featured?.person.username ?? '?'} url={featured?.person.avatar_url ?? null} size={64} />}
      <div className="absolute left-1.5 top-1.5"><Countdown left={left} waiting={call.status === 'ringing'} /></div>
      <p className="absolute inset-x-1.5 bottom-1.5 truncate rounded-full bg-background/75 px-2 py-0.5 text-center text-[11px] font-semibold backdrop-blur-sm">{featured?.self ? call.title : `@${featured?.person.username ?? ''}`}</p>
    </div>
    <div className="flex items-center justify-center gap-1 p-1.5">
      <Button variant={muted ? 'destructive' : 'secondary'} className={small} onClick={toggleMute} aria-pressed={muted} aria-label={muted ? tx('Turn microphone on') : tx('Turn microphone off')}>{muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}</Button>
      {call.kind === 'video' && <Button variant={cameraOn ? 'secondary' : 'destructive'} className={small} onClick={() => void toggleCamera()} aria-label={cameraOn ? tx('Turn camera off') : tx('Turn camera on')}>{cameraOn ? <Video className="size-4" /> : <VideoOff className="size-4" />}</Button>}
      {picture && typeof document !== 'undefined' && document.pictureInPictureEnabled && <Button variant="secondary" className={small} onClick={pip} aria-label={tx('Picture-in-picture')}><PictureInPicture2 className="size-4" /></Button>}
      <Button variant="secondary" className={small} onClick={() => setMinimized(false)} aria-label={tx('Expand call')} data-testid="call-expand"><Maximize2 className="size-4" /></Button>
      <Button variant="destructive" className={small} onClick={() => void hangUp()} aria-label={tx('End call')}><PhoneOff className="size-4" /></Button>
    </div>
  </div>;
}
