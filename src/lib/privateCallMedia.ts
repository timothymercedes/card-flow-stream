// The sound and picture of a private call. Each person holds one connection to the calling service
// (the same private relay the app already uses, reached only through the signed-in cf-calls
// function), sends their own microphone and camera, and picks up the others by the connection
// details the database shows only to people in the call. Nothing is recorded.
import { supabase } from '@/integrations/supabase/client';
import { waitForLiveConnection } from '@/lib/liveConnection';

const SFU_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/cf-calls`;
const KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
type Sdp = { type: RTCSdpType; sdp: string };
type TracksResponse = { sessionDescription?: Sdp; requiresImmediateRenegotiation?: boolean; tracks?: { mid?: string | null; errorCode?: string }[] };
export type Published = { sessionId: string; audio: string | null; video: string | null };

async function sfu<T>(path: string, method: 'POST' | 'PUT', body?: unknown): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Not signed in');
  const response = await fetch(`${SFU_URL}${path}`, {
    method, headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: `Bearer ${session.access_token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`calling service ${response.status}`);
  return await response.json() as T;
}

const trackName = (kind: string) => `${kind}-${crypto.randomUUID().replace(/-/g, '')}`;

export class PrivateCallMedia {
  readonly pc: RTCPeerConnection;
  private sessionId: string | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private midToUser = new Map<string, string>();
  private remote = new Map<string, { sessionId: string; pulled: Set<string>; stream: MediaStream }>();
  private closed = false;
  private videoSender: RTCRtpSender | null = null;

  constructor(private readonly onRemote: (userId: string, stream: MediaStream | null) => void, private readonly onState: (state: RTCPeerConnectionState) => void) {
    this.pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }], bundlePolicy: 'max-bundle' });
    this.pc.addEventListener('connectionstatechange', () => { if (!this.closed) this.onState(this.pc.connectionState); });
    this.pc.ontrack = event => {
      const user = event.transceiver.mid ? this.midToUser.get(event.transceiver.mid) : undefined;
      const entry = user ? this.remote.get(user) : undefined;
      if (!user || !entry) return;
      if (!entry.stream.getTracks().some(t => t.id === event.track.id)) entry.stream.addTrack(event.track);
      // A new object each time, so screens notice that a track was added.
      entry.stream = new MediaStream(entry.stream.getTracks());
      this.onRemote(user, entry.stream);
    };
  }

  private run<T>(step: () => Promise<T>): Promise<T> {
    const next = this.queue.catch(() => undefined).then(step);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Sends this person's microphone (and camera, in a video call) and returns where the others can pick them up. */
  publish(local: MediaStream): Promise<Published> {
    return this.run(async () => {
      const session = await sfu<{ sessionId: string }>('/sessions/new', 'POST');
      this.sessionId = session.sessionId;
      const names: Published = { sessionId: session.sessionId, audio: null, video: null };
      const sent = local.getTracks().map(track => {
        const transceiver = this.pc.addTransceiver(track, { direction: 'sendonly' });
        const name = trackName(track.kind);
        if (track.kind === 'audio') names.audio = name; else { names.video = name; this.videoSender = transceiver.sender; }
        return { transceiver, name };
      });
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      const answer = await sfu<TracksResponse>(`/sessions/${session.sessionId}/tracks/new`, 'POST', {
        sessionDescription: { type: offer.type, sdp: offer.sdp }, tracks: sent.map(s => ({ location: 'local', mid: s.transceiver.mid, trackName: s.name })),
      });
      if (!answer.sessionDescription) throw new Error('calling service returned no answer');
      await this.pc.setRemoteDescription(answer.sessionDescription);
      if (!(await waitForLiveConnection(this.pc))) throw new Error('connection did not complete');
      return names;
    });
  }

  /** Adds a camera to a call that started as voice, after the other person agreed. */
  addVideo(track: MediaStreamTrack): Promise<string> {
    return this.run(async () => {
      if (!this.sessionId) throw new Error('not connected');
      const transceiver = this.pc.addTransceiver(track, { direction: 'sendonly' });
      this.videoSender = transceiver.sender;
      const name = trackName('video');
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      const answer = await sfu<TracksResponse>(`/sessions/${this.sessionId}/tracks/new`, 'POST', {
        sessionDescription: { type: offer.type, sdp: offer.sdp }, tracks: [{ location: 'local', mid: transceiver.mid, trackName: name }],
      });
      if (!answer.sessionDescription) throw new Error('calling service returned no answer');
      await this.pc.setRemoteDescription(answer.sessionDescription);
      return name;
    });
  }

  /** Front/rear camera switch: the same outgoing picture, fed from another camera. */
  async replaceVideo(track: MediaStreamTrack) { await this.videoSender?.replaceTrack(track); }

  /** Picks up one other person. Called again whenever their connection details change (new device, camera added). */
  sync(userId: string, sessionId: string | null, tracks: (string | null)[]): Promise<void> {
    return this.run(async () => {
      if (this.closed || !this.sessionId) return;
      let entry = this.remote.get(userId);
      if (!sessionId) { if (entry) this.drop(userId); return; }
      if (entry && entry.sessionId !== sessionId) { this.drop(userId); entry = undefined; }
      if (!entry) { entry = { sessionId, pulled: new Set(), stream: new MediaStream() }; this.remote.set(userId, entry); }
      const wanted = tracks.filter((t): t is string => !!t && !entry.pulled.has(t));
      if (!wanted.length) return;
      const response = await sfu<TracksResponse>(`/sessions/${this.sessionId}/tracks/new`, 'POST', {
        tracks: wanted.map(name => ({ location: 'remote', sessionId, trackName: name })),
      });
      (response.tracks ?? []).forEach((t, index) => {
        const name = wanted[index];
        if (t.mid != null && !t.errorCode && name) { this.midToUser.set(t.mid, userId); entry.pulled.add(name); }
      });
      if (response.sessionDescription) {
        await this.pc.setRemoteDescription(response.sessionDescription);
        if (response.requiresImmediateRenegotiation) {
          const answer = await this.pc.createAnswer();
          await this.pc.setLocalDescription(answer);
          await sfu(`/sessions/${this.sessionId}/renegotiate`, 'PUT', { sessionDescription: { type: answer.type, sdp: answer.sdp } });
        }
      }
    });
  }

  drop(userId: string) {
    if (!this.remote.delete(userId)) return;
    for (const [mid, user] of this.midToUser) if (user === userId) this.midToUser.delete(mid);
    this.onRemote(userId, null);
  }

  close() {
    this.closed = true;
    try { this.pc.close(); } catch { /* already closed */ }
    this.remote.clear(); this.midToUser.clear();
  }
}
