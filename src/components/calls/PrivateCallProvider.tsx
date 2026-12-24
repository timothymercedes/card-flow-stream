// One private call at a time, kept alive across pages. The database decides who may call whom, the
// ten minutes, the ring time and the cooldown; this component only shows what it reports and carries
// the sound and picture. Private calls never create or use a live show.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useServerFn } from '@tanstack/react-start';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRealtimeChannel } from '@/lib/realtime';
import { tx, useTxLanguage } from '@/lib/phase2Text';
import { PrivateCallMedia } from '@/lib/privateCallMedia';
import { callMessage, cooldownParts, currentCallRead, secondsLeft, warningAt, type CallKind } from '@/lib/privateCall';
import { notifyPrivateCallFn } from '@/lib/privateCallNotify.functions';
import { CallScreen, FloatingCall, IncomingCalls, RemoteAudio } from './CallViews';

export type Ring = {
  call_id: string; kind: CallKind; group_id: string | null; group_name: string | null; my_status: string; silenced: boolean;
  ring_expires_at: string | null; caller_id: string; caller_username: string | null; caller_avatar: string | null; people: number;
};
export type CallStatus = {
  enabled: boolean; allow_video: boolean; allow_group: boolean; verified: boolean; restricted: boolean; cooldown_until: string | null;
  now: string; max_minutes: number; cooldown_minutes: number; max_participants: number; ring_seconds: number; live: Ring[];
};
export type Person = {
  user_id: string; status: string; session_id: string | null; audio_track: string | null; video_track: string | null;
  audio_on: boolean; video_on: boolean; username: string; avatar_url: string | null;
};
export type ActiveCall = {
  id: string; kind: CallKind; groupId: string | null; title: string; status: 'ringing' | 'active' | 'ended'; endsAt: string | null;
  createdBy: string; videoRequestedBy: string | null; maxParticipants: number;
};
export type CallTarget = { peer: { id: string; username: string } } | { group: { id: string; name: string } };
type ServerState = { call_id: string; kind: CallKind; status: ActiveCall['status']; end_reason: string | null; group_id: string | null; created_by: string;
  ends_at: string | null; now: string; max_participants: number; video_requested_by: string | null; my_status: string | null };

export type PrivateCallApi = {
  status: CallStatus | null;
  /** Why the member cannot place a call right now, already worded for them; null when they can. */
  blocked: string | null;
  inCall: boolean;
  start: (kind: CallKind, target: CallTarget) => Promise<void>;
  refresh: () => Promise<void>;
  call: ActiveCall | null; people: Person[]; me: string | null; left: number | null; connection: 'connecting' | 'connected' | 'reconnecting';
  local: MediaStream | null; remotes: Record<string, MediaStream>; muted: boolean; cameraOn: boolean; minimized: boolean; sinkId: string;
  setMinimized: (value: boolean) => void; toggleMute: () => void; toggleCamera: () => Promise<void>; flipCamera: () => Promise<void>;
  askForVideo: () => Promise<void>; answerVideo: (accept: boolean) => Promise<void>; invite: (userId: string) => Promise<boolean>;
  hangUp: () => Promise<void>; accept: (ring: Ring) => Promise<void>; decline: (ring: Ring) => Promise<void>; nextSpeaker: () => Promise<void>;
};

const Ctx = createContext<PrivateCallApi | null>(null);
const db = supabase as any;

export function usePrivateCall(): PrivateCallApi {
  const value = useContext(Ctx);
  if (!value) throw new Error('usePrivateCall needs PrivateCallProvider');
  return value;
}

async function getMedia(kind: CallKind, facing: 'user' | 'environment' = 'user'): Promise<MediaStream | null> {
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: kind === 'video' ? { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } } : false,
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    toast.error(name === 'NotAllowedError' || name === 'SecurityError'
      ? (kind === 'video' ? tx('Allow the camera and microphone for PullBid Live in your browser or phone settings, then try again.') : tx('Allow the microphone for PullBid Live in your browser or phone settings, then try again.'))
      : tx('No working microphone or camera was found on this device.'), { duration: 9000 });
    return null;
  }
}

export function PrivateCallProvider({ children }: { children: ReactNode }) {
  useTxLanguage();
  const { user } = useAuth();
  const me = user?.id ?? null;
  const notify = useServerFn(notifyPrivateCallFn);
  const [status, setStatus] = useState<CallStatus | null>(null);
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remotes, setRemotes] = useState<Record<string, MediaStream>>({});
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [left, setLeft] = useState<number | null>(null);
  const [sinkId, setSinkId] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const offset = useRef(0);
  const callRef = useRef<ActiveCall | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const media = useRef<PrivateCallMedia | null>(null);
  const peopleRef = useRef<Person[]>([]);
  const names = useRef(new Map<string, { username: string; avatar_url: string | null }>());
  const facing = useRef<'user' | 'environment'>('user');
  const busy = useRef(false);
  const rebuilding = useRef(false);
  const viewerRef = useRef(me); viewerRef.current = me;
  const statusRead = useRef(0);
  callRef.current = call; peopleRef.current = people;

  const refresh = useCallback(async () => {
    const request = ++statusRead.current;
    if (!me) { setStatus(null); return; }
    const { data, error } = await db.rpc('private_call_status');
    if (!currentCallRead(me, viewerRef.current, request, statusRead.current) || error || !data) return;
    offset.current = Date.parse(data.now) - Date.now();
    setStatus(data as CallStatus);
  }, [me]);

  useEffect(() => { void refresh(); }, [refresh]);
  const callBusy = !!call || (status?.live.length ?? 0) > 0;
  useEffect(() => {
    if (!me) return;
    const again = () => { if (document.visibilityState === 'visible' && navigator.onLine !== false) void refresh(); };
    // Realtime is a hint, not the only delivery path: reconnects can miss an invitation or its cancellation.
    // While a call is ringing or running the check stays at 5 seconds; with nothing going on it backs off to 15.
    const timer = window.setInterval(again, callBusy ? 5_000 : 15_000);
    document.addEventListener('visibilitychange', again); window.addEventListener('focus', again);
    window.addEventListener('online', again);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', again); window.removeEventListener('focus', again); window.removeEventListener('online', again); };
  }, [me, refresh, callBusy]);
  // A new ring, an answer on another device or a cancelled call reaches this member's own row.
  useRealtimeChannel({ name: `private-call-ring-${me ?? 'none'}`, enabled: !!me }, ch =>
    ch.on('postgres_changes' as never, { event: '*', schema: 'public', table: 'private_call_participants', filter: `user_id=eq.${me}` } as never, () => { void refresh(); }));

  const stopLocal = useCallback(() => {
    localRef.current?.getTracks().forEach(t => t.stop());
    localRef.current = null; setLocal(null);
  }, []);

  const clear = useCallback(() => {
    media.current?.close(); media.current = null;
    stopLocal();
    setCall(null); setPeople([]); setRemotes({}); setLeft(null); setMinimized(false); setMuted(false); setCameraOn(false); setConnection('connecting');
    void refresh();
  }, [refresh, stopLocal]);

  const loadPeople = useCallback(async (callId: string) => {
    const { data } = await db.from('private_call_participants').select('user_id, status, session_id, audio_track, video_track, audio_on, video_on').eq('call_id', callId);
    if (callRef.current?.id !== callId || !data) return;
    const rows = data as Omit<Person, 'username' | 'avatar_url'>[];
    const unknown = rows.map(r => r.user_id).filter(id => !names.current.has(id));
    if (unknown.length) {
      const { data: found } = await db.from('profiles').select('id, username, avatar_url').in('id', unknown);
      for (const p of (found ?? []) as { id: string; username: string | null; avatar_url: string | null }[]) names.current.set(p.id, { username: p.username ?? 'member', avatar_url: p.avatar_url });
    }
    const next = rows.map(r => ({ ...r, username: names.current.get(r.user_id)?.username ?? 'member', avatar_url: names.current.get(r.user_id)?.avatar_url ?? null }));
    setPeople(next);
    const link = media.current;
    if (!link) return;
    for (const p of next) {
      if (p.user_id === me) continue;
      if (p.status === 'joined') void link.sync(p.user_id, p.session_id, [p.audio_track, p.video_track]).catch(() => undefined);
      else link.drop(p.user_id);
    }
  }, [me]);

  const ended = useCallback((reason: string | null) => {
    const wasConnected = callRef.current?.status === 'active';
    clear();
    toast(reason === 'time_limit' ? tx('The call reached its time limit and ended.')
      : reason === 'declined' ? tx('The call was declined.')
      : reason === 'unanswered' ? tx('No answer.')
      : wasConnected ? tx('The call ended.') : tx('The call was cancelled.'));
  }, [clear]);

  const apply = useCallback((state: ServerState | null) => {
    const current = callRef.current;
    if (!state || !current || state.call_id !== current.id) return;
    offset.current = Date.parse(state.now) - Date.now();
    if (state.status === 'ended' || (state.my_status && state.my_status !== 'joined')) { ended(state.end_reason); return; }
    setCall({ ...current, kind: state.kind, status: state.status, endsAt: state.ends_at, videoRequestedBy: state.video_requested_by, maxParticipants: state.max_participants });
  }, [ended]);

  const beat = useCallback(async () => {
    const current = callRef.current;
    if (!current) return;
    const { data, error } = await db.rpc('private_call_heartbeat', { _call: current.id });
    if (!error) apply(data as ServerState);
  }, [apply]);

  const connect = useCallback(async (callId: string, stream: MediaStream) => {
    const link = new PrivateCallMedia(
      (userId, remote) => setRemotes(prev => { const next = { ...prev }; if (remote) next[userId] = remote; else delete next[userId]; return next; }),
      state => {
        if (state === 'connected') setConnection('connected');
        else if (state === 'disconnected') setConnection('reconnecting');
        else if (state === 'failed' && callRef.current?.id === callId && !rebuilding.current) {
          // The connection is gone (network change, sleep): build a fresh one. The call's clock is not touched.
          rebuilding.current = true; setConnection('reconnecting');
          media.current?.close(); media.current = null; setRemotes({});
          const again = localRef.current;
          void (again ? connect(callId, again) : Promise.resolve()).then(() => db.rpc('private_call_log_event', { _call: callId, _kind: 'reconnected', _detail: null }))
            .finally(() => { rebuilding.current = false; });
        }
      });
    media.current = link;
    try {
      const sent = await link.publish(stream);
      if (media.current !== link) return;
      const video = stream.getVideoTracks()[0];
      const { data, error } = await db.rpc('private_call_publish', { _call: callId, _session: sent.sessionId, _audio: sent.audio, _video: sent.video,
        _audio_on: stream.getAudioTracks().some(t => t.enabled), _video_on: !!video && video.enabled });
      if (error) throw error;
      setConnection('connected');
      apply(data as ServerState);
      await loadPeople(callId);
    } catch (error) {
      if (media.current !== link) return;
      void db.rpc('private_call_log_event', { _call: callId, _kind: 'connect_failed', _detail: error instanceof Error ? error.message.slice(0, 180) : 'unknown' });
      toast.error(tx('The call could not connect. Please check your connection and try again.'), { duration: 8000 });
      await db.rpc('private_call_leave', { _call: callId });
      clear();
    }
  }, [apply, clear, loadPeople]);

  const enter = useCallback(async (next: ActiveCall, stream: MediaStream) => {
    localRef.current = stream; setLocal(stream);
    setMuted(false); setCameraOn(stream.getVideoTracks().length > 0); setMinimized(false); setConnection('connecting'); setRemotes({});
    callRef.current = next; setCall(next);
    void loadPeople(next.id);
    await connect(next.id, stream);
  }, [connect, loadPeople]);

  const fail = (error: unknown, fallback: string) => {
    const known = callMessage(error);
    toast.error(known ? tx(known) : fallback, { duration: 8000 });
  };

  const start = useCallback(async (kind: CallKind, target: CallTarget) => {
    if (!me || busy.current || callRef.current) return;
    busy.current = true;
    try {
      const stream = await getMedia(kind);
      if (!stream) return;
      const peer = 'peer' in target ? target.peer : null, group = 'group' in target ? target.group : null;
      const { data, error } = await db.rpc('private_call_start', { _kind: kind, _peer: peer?.id ?? null, _group: group?.id ?? null });
      if (error || !data?.call_id) { stream.getTracks().forEach(t => t.stop()); fail(error, tx('The call could not be started. Please try again.')); void refresh(); return; }
      void notify({ data: { callId: data.call_id } }).catch(() => null);
      if (group && Array.isArray(data.refused) && data.refused.length) toast(tx('{{count}} people in this group could not be called right now.', { count: data.refused.length }));
      await enter({ id: data.call_id, kind, groupId: group?.id ?? null, title: group ? group.name : `@${peer?.username ?? 'member'}`, status: 'ringing', endsAt: null,
        createdBy: me, videoRequestedBy: null, maxParticipants: status?.max_participants ?? 8 }, stream);
    } finally { busy.current = false; }
  }, [enter, me, notify, refresh, status?.max_participants]);

  const accept = useCallback(async (ring: Ring) => {
    if (!me || busy.current || callRef.current) return;
    busy.current = true;
    try {
      const stream = await getMedia(ring.kind);
      if (!stream) return;
      const { data, error } = await db.rpc('private_call_answer', { _call: ring.call_id, _accept: true });
      if (error || !data) { stream.getTracks().forEach(t => t.stop()); fail(error, tx('The call could not be joined.')); void refresh(); return; }
      const state = data as ServerState;
      offset.current = Date.parse(state.now) - Date.now();
      await enter({ id: ring.call_id, kind: state.kind, groupId: state.group_id, title: ring.group_name ?? `@${ring.caller_username ?? 'member'}`, status: state.status,
        endsAt: state.ends_at, createdBy: state.created_by, videoRequestedBy: state.video_requested_by, maxParticipants: state.max_participants }, stream);
      void refresh();
    } finally { busy.current = false; }
  }, [enter, me, refresh]);

  const decline = useCallback(async (ring: Ring) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const { error } = await db.rpc(ring.my_status === 'joined' ? 'private_call_leave' : 'private_call_answer', ring.my_status === 'joined' ? { _call: ring.call_id } : { _call: ring.call_id, _accept: false });
      if (error) fail(error, tx('That could not be saved. Please try again.'));
      await refresh();
    } finally { busy.current = false; }
  }, [refresh]);

  const hangUp = useCallback(async () => {
    const current = callRef.current;
    if (!current || busy.current) return;
    busy.current = true;
    try {
      const { error } = await db.rpc('private_call_leave', { _call: current.id });
      if (error) { fail(error, tx('That could not be saved. Please try again.')); return; }
      clear();
      await refresh();
    } finally { busy.current = false; }
  }, [clear, refresh]);

  const flags = useCallback(async (audioOn: boolean, videoOn: boolean) => {
    const current = callRef.current;
    if (current) await db.rpc('private_call_publish', { _call: current.id, _session: null, _audio: null, _video: null, _audio_on: audioOn, _video_on: videoOn });
  }, []);

  const toggleMute = useCallback(() => {
    const stream = localRef.current;
    if (!stream) return;
    const next = !muted;
    stream.getAudioTracks().forEach(t => { t.enabled = !next; });
    setMuted(next); void flags(!next, cameraOn);
  }, [cameraOn, flags, muted]);

  const toggleCamera = useCallback(async () => {
    const current = callRef.current, stream = localRef.current, link = media.current;
    if (!current || !stream || !link || current.kind !== 'video') return;
    const existing = stream.getVideoTracks()[0];
    if (existing) {
      existing.enabled = !cameraOn; setCameraOn(!cameraOn); void flags(!muted, !cameraOn);
      return;
    }
    // A call that began as voice: the camera joins only after the switch to video was agreed.
    const extra = await getMedia('video', facing.current);
    const track = extra?.getVideoTracks()[0];
    extra?.getAudioTracks().forEach(t => t.stop());
    if (!track) return;
    try {
      const name = await link.addVideo(track);
      const merged = new MediaStream([...stream.getAudioTracks(), track]);
      localRef.current = merged; setLocal(merged); setCameraOn(true);
      const { error } = await db.rpc('private_call_publish', { _call: current.id, _session: (peopleRef.current.find(p => p.user_id === me)?.session_id) ?? null, _audio: peopleRef.current.find(p => p.user_id === me)?.audio_track ?? null, _video: name, _audio_on: !muted, _video_on: true });
      if (error) throw error;
    } catch (error) { track.stop(); fail(error, tx('Your camera could not be added to the call.')); }
  }, [cameraOn, flags, me, muted]);

  const flipCamera = useCallback(async () => {
    const stream = localRef.current, link = media.current, old = stream?.getVideoTracks()[0];
    if (!stream || !link || !old) return;
    const want = facing.current === 'user' ? 'environment' : 'user';
    const extra = await getMedia('video', want);
    const track = extra?.getVideoTracks()[0];
    extra?.getAudioTracks().forEach(t => t.stop());
    if (!track) return;
    track.enabled = cameraOn;
    try { await link.replaceVideo(track); } catch { track.stop(); toast.error(tx('Your camera could not be added to the call.')); return; }
    old.stop(); facing.current = want;
    const merged = new MediaStream([...stream.getAudioTracks(), track]);
    localRef.current = merged; setLocal(merged);
  }, [cameraOn]);

  const askForVideo = useCallback(async () => {
    const current = callRef.current;
    if (!current) return;
    const { data, error } = await db.rpc('private_call_request_video', { _call: current.id });
    if (error) fail(error, tx('The video request could not be sent.')); else { apply(data as ServerState); toast(tx('Asked to switch to video. Waiting for an answer…')); }
  }, [apply]);

  const answerVideo = useCallback(async (yes: boolean) => {
    const current = callRef.current;
    if (!current) return;
    const { data, error } = await db.rpc('private_call_answer_video', { _call: current.id, _accept: yes });
    if (error) fail(error, tx('That could not be saved. Please try again.')); else apply(data as ServerState);
  }, [apply]);

  const invite = useCallback(async (userId: string) => {
    const current = callRef.current;
    if (!current) return false;
    const { error } = await db.rpc('private_call_invite', { _call: current.id, _user: userId });
    if (error) { fail(error, tx('This member cannot be called right now')); return false; }
    void notify({ data: { callId: current.id } }).catch(() => null);
    void loadPeople(current.id);
    return true;
  }, [loadPeople, notify]);

  const nextSpeaker = useCallback(async () => {
    try {
      const outputs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput');
      if (outputs.length < 2) { toast(tx('This device has one sound output. Use your phone or computer controls to switch to a speaker or headset.')); return; }
      const index = outputs.findIndex(d => d.deviceId === sinkId);
      const next = outputs[(index + 1) % outputs.length];
      if (next) { setSinkId(next.deviceId); toast(tx('Sound now plays through {{name}}', { name: next.label || tx('another output') })); }
    } catch { toast.error(tx('Sound outputs could not be read on this device.')); }
  }, [sinkId]);

  // While in a call: live changes to the call and its people, a heartbeat, and the countdown.
  const callId = call?.id ?? null;
  useRealtimeChannel({ name: `private-call-${callId ?? 'none'}`, enabled: !!callId }, ch => ch
    .on('postgres_changes' as never, { event: '*', schema: 'public', table: 'private_call_participants', filter: `call_id=eq.${callId}` } as never, () => { if (callId) void loadPeople(callId); })
    .on('postgres_changes' as never, { event: 'UPDATE', schema: 'public', table: 'private_calls', filter: `id=eq.${callId}` } as never, () => { void beat(); }));
  useEffect(() => {
    if (!callId) return;
    const timer = window.setInterval(() => { void beat(); void loadPeople(callId); }, 15_000);
    return () => window.clearInterval(timer);
  }, [beat, callId, loadPeople]);
  const endsAt = call?.endsAt ?? null;
  const previous = useRef<number | null>(null);
  useEffect(() => {
    previous.current = null;
    if (!callId || !endsAt) { setLeft(null); return; }
    const tick = () => {
      const now = secondsLeft(endsAt, Date.now() + offset.current);
      const warn = warningAt(previous.current, now);
      if (warn === 120) toast.warning(tx('Two minutes left on this call.'), { duration: 6000 });
      if (warn === 30) toast.warning(tx('30 seconds left on this call.'), { duration: 6000 });
      if (now === 0 && previous.current !== 0) void beat();
      previous.current = now; setLeft(now);
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [beat, callId, endsAt]);
  // Signing out or switching account never leaves a call running.
  useEffect(() => () => { media.current?.close(); localRef.current?.getTracks().forEach(t => t.stop()); }, [me]);
  useEffect(() => {
    ++statusRead.current;
    names.current.clear(); setStatus(null);
    if (callRef.current) clear();
    void refresh();
    // Account transitions clear all call state, including transitions directly between signed-in accounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);
  // The cooldown text counts down without asking the server.
  useEffect(() => {
    if (!status?.cooldown_until) return;
    const timer = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [status?.cooldown_until]);

  const cooldown = cooldownParts(status?.cooldown_until, nowTick + offset.current);
  const blocked = !status ? tx('Calling is not available right now.')
    : !status.enabled ? tx('Calling is switched off right now')
    : !status.verified ? tx('Only verified members can make calls')
    : status.restricted ? tx('Calling is restricted on your account')
    : cooldown ? tx('You can call again in {{hours}} h {{minutes}} min.', cooldown)
    : call || status.live.some(r => r.my_status === 'joined') ? tx('You are already in a call') : null;

  const rings = useMemo(() => (status?.live ?? []).filter(r => r.call_id !== callId), [callId, status?.live]);
  useEffect(() => {
    if (!('serviceWorker' in navigator) || (me && !status)) return;
    const callIds = (status?.live ?? []).filter(r => r.my_status === 'ringing' && !r.silenced && (secondsLeft(r.ring_expires_at, Date.now() + offset.current) ?? 0) > 0).map(r => r.call_id);
    navigator.serviceWorker.controller?.postMessage({ type: 'private-call-notifications', callIds });
  }, [me, status]);
  const value = useMemo<PrivateCallApi>(() => ({
    status, blocked, inCall: !!call, start, refresh, call, people, me, left, connection, local, remotes, muted, cameraOn, minimized, sinkId,
    setMinimized, toggleMute, toggleCamera, flipCamera, askForVideo, answerVideo, invite, hangUp, accept, decline, nextSpeaker,
  }), [accept, answerVideo, askForVideo, blocked, call, cameraOn, connection, decline, flipCamera, hangUp, invite, left, local, me, minimized, muted, nextSpeaker, people, refresh, remotes, sinkId, start, status, toggleCamera, toggleMute]);

  return <Ctx.Provider value={value}>
    {children}
    {me && <>
      <RemoteAudio remotes={remotes} sinkId={sinkId} />
      <IncomingCalls rings={rings} serverOffset={offset.current} onExpire={() => { void refresh(); }} />
      {call && (minimized ? <FloatingCall /> : <CallScreen />)}
    </>}
  </Ctx.Provider>;
}
