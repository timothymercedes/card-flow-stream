import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { createShow } from "@/lib/liveCreate";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import {
  Radio,
  Copy,
  Download,
  RefreshCw,
  Wifi,
  Smartphone,
  Monitor,
  Eye,
  EyeOff,
  Play,
  CheckCircle2,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { LISTING_CATEGORIES } from "@/lib/listingCategories";
import { TCG_TAGS, type TcgTag } from "@/lib/streamTaxonomy";
import { useTour } from "@/components/MascotGuide";
import { SellerAgreementGate } from "@/components/SellerAgreementGate";
import { OBS_CONNECTION_LABELS, OBS_STATUS_MAX_ATTEMPTS, parseObsStatusResponse, obsPollDelay, type ObsConnectionState } from '@/lib/obsConnection';
import { buildOwnerObsProfileZip } from '@/lib/obsProfile';
import { useServerFn } from '@tanstack/react-start';
import { Button } from '@/components/ui/button';
import { readOwnObsProfile, saveOwnObsDefaults, activateOwnObsStream } from '@/lib/obsHub.functions';
import { ownerObsProfile, boundedObsProbe, obsRotationAvailable, OBS_ROTATION_BLOCKER, OBS_SWITCH_BLOCKER, OBS_DEFAULTS_ERROR, type ObsProfile, type ObsDefaults } from '@/lib/obsLifecycle';
import { connectingStreamFields } from '@/lib/liveIngest';
import { disableProvisionedInput, invokeProvisionedInput, parseProvisionedLiveInput, privateCredentialRow, obsCredentialRow, publicPlaybackFields, type ProvisionedLiveInput } from '@/lib/liveProvisioning';
import { cancelUnstartedStreamSafe } from '@/lib/liveCancel';
import { useRef } from 'react';
import { OBS_EVIDENCE_BLOCKED, readObsEvidenceAck, saveObsEvidenceAck, tabStore } from '@/lib/obsEvidenceNotice';
import { ObsEvidenceNotice } from '@/components/live/ObsEvidenceNotice';

export const Route = createFileRoute("/obs-hub")({
  head: () => ({ meta: [
    { title: 'OBS Streamer Hub — PullBid Live' },
    { name: 'description', content: 'Configure OBS securely, verify Cloudflare ingest, and open a PullBid Live auction room.' },
    { property: 'og:title', content: 'OBS Streamer Hub — PullBid Live' },
    { property: 'og:description', content: 'Owner-only OBS setup with confirmed-ingest launch and browser-camera rescue.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: ObsHub,
});


function ObsHub() {
  const { user } = useAuth();
  const nav = useNavigate();
  const { triggerOnce } = useTour();

  const readProfile = useServerFn(readOwnObsProfile);
  const persistDefaults = useServerFn(saveOwnObsDefaults);
  const activateObs = useServerFn(activateOwnObsStream);
  const [draftTitle, setDraftTitle] = useState('');
  // OBS rooms opened here are sale shows: the seller must tick the sale-evidence notice first.
  const [obsEvidenceAck, setObsEvidenceAckState] = useState(false);
  useEffect(() => { setObsEvidenceAckState(readObsEvidenceAck(user?.id, tabStore())); }, [user?.id]);
  const setObsEvidenceAck = (v: boolean) => { setObsEvidenceAckState(v); saveObsEvidenceAck(user?.id, tabStore(), v); };
  const [savingDefaults, setSavingDefaults] = useState(false);
  const savingDefaultsRef = useRef(false);
  const [profileReadFailed, setProfileReadFailed] = useState(false);
  const [loadedProfile, setProfile] = useState<ObsProfile | null>(null);
  const profile = ownerObsProfile(user?.id, loadedProfile);
  const activeViewer = useRef(user?.id);
  activeViewer.current = user?.id;
  const [loading, setLoading] = useState(true);
  const [provisioning, setProvisioning] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<ObsConnectionState>('not_configured');
  const [checkingObs, setCheckingObs] = useState(false);
  const [obsPollRun, setObsPollRun] = useState(0);
  const pendingObsLaunch = useRef(false);
  const saveVersion = useRef(0);
  const lastSavedProfile = useRef<ObsProfile | null>(null);

  useEffect(() => {
    triggerOnce("obs-connect");
  }, [triggerOnce]);

  // Load OBS profile
  useEffect(() => {
    let active = true;
    setProfile(null);
    lastSavedProfile.current = null;
    setShowKey(false);
    setDraftTitle('');
    savingDefaultsRef.current = false;
    setSavingDefaults(false);
    setProfileReadFailed(false);
    pendingObsLaunch.current = false;
    setCheckingObs(false);
    setLaunching(false);
    saveVersion.current += 1;
    setConnectionState('not_configured');
    if (!user) { setLoading(false); return; }
    setLoading(true);
    void (async () => {
      try {
        const saved = ownerObsProfile(user.id, await readProfile());
        if (!active || activeViewer.current !== user.id) return;
        setProfile(saved); lastSavedProfile.current = saved;
        setDraftTitle(saved?.default_title ?? '');
        setConnectionState(saved?.cf_stream_key ? 'keys_ready' : 'not_configured');
      } catch {
        if (!active) return;
        setProfileReadFailed(true); setSetupError('Your OBS profile could not be verified. Please retry.');
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [user?.id]);

  async function provision() {
    if (!user || provisioning || loading || profileReadFailed) return;
    if (profile?.cf_live_input_id) return setSetupError(OBS_ROTATION_BLOCKER);
    setProvisioning(true);
    setSetupError(null);
    try {
      const input = await invokeProvisionedInput(supabase.functions.invoke, `OBS Hub — ${user.id.slice(0, 6)}`);
      const row = { user_id: user.id, ...privateCredentialRow('', input), cf_playback_hls: input.hls_url, preferred_method: 'obs' };
      delete (row as any).stream_id;
      const { data: saved, error } = await supabase.from('obs_profiles' as any).upsert(row).select().single();
      if (error) {
        await disableProvisionedInput(input.live_input_id, supabase.functions.invoke).catch(() => {});
        throw new Error('OBS credentials could not be saved. Please retry.');
      }
      const verified = ownerObsProfile(user.id, saved);
      if (!verified) throw new Error('OBS connection could not be verified. Your previous settings are unchanged.');
      if (activeViewer.current !== user.id) return;
      setProfile(verified);
      lastSavedProfile.current = verified;
      setDraftTitle(verified.default_title ?? '');
      setConnectionState('keys_ready');
      toast.success('OBS profile ready — copy keys or download the OBS profile ZIP');
    } catch {
      if (activeViewer.current === user.id) {
        setSetupError('OBS connection could not be saved and verified. Please retry.');
        toast.error('OBS connection could not be saved and verified. Please retry.');
      }
    } finally { setProvisioning(false); }
  }

  async function saveDefaults(patch: Partial<ObsDefaults>) {
    if (!user || !profile || savingDefaultsRef.current) return false;
    const ownerId = user.id, version = ++saveVersion.current;
    savingDefaultsRef.current = true; setSavingDefaults(true); setSetupError(null);
    try {
      const saved = ownerObsProfile(ownerId, await persistDefaults({ data: patch }));
      if (!saved) throw new Error(OBS_DEFAULTS_ERROR);
      if (version !== saveVersion.current || activeViewer.current !== ownerId) return false;
      setProfile(saved); lastSavedProfile.current = saved; setDraftTitle(saved.default_title ?? '');
      return true;
    } catch {
      if (activeViewer.current === ownerId && version === saveVersion.current) {
        setDraftTitle(lastSavedProfile.current?.default_title ?? '');
        setSetupError(OBS_DEFAULTS_ERROR); toast.error(OBS_DEFAULTS_ERROR);
      }
      return false;
    } finally {
      if (version === saveVersion.current) savingDefaultsRef.current = false;
      if (version === saveVersion.current && activeViewer.current === ownerId) setSavingDefaults(false);
    }
  }

  async function copy(text: string, label: string) {
    if (!user || !profile || activeViewer.current !== user.id) return;
    if (!text) return toast.error(`${label} is not ready yet`);
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  }

  async function downloadProfile() {
    if (!user || !profile) return;
    const ownerId = user.id;
    try {
      const verified = ownerObsProfile(ownerId, await readProfile());
      if (activeViewer.current !== ownerId || !verified) return;
      const profileName = `PullBidLive-OBS-${Date.now()}`;
      const zip = buildOwnerObsProfileZip(ownerId, verified, profileName);
      const blobUrl = URL.createObjectURL(new Blob([zip], { type: 'application/zip' }));
      const anchor = document.createElement('a');
      anchor.href = blobUrl; anchor.download = `${profileName}.zip`; anchor.click();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      toast.success('Your private OBS profile was downloaded.');
    } catch { if (activeViewer.current === ownerId) toast.error('Your OBS profile could not be downloaded. Verify your connection and retry.'); }
  }

  // Cloudflare also accepts non-TLS rtmp:// on port 1935 — useful when corporate
  // firewalls or older OBS builds choke on rtmps://.
  const rtmpFallbackUrl = profile?.cf_rtmps_url
    ? profile.cf_rtmps_url.replace(/^rtmps:\/\//, "rtmp://").replace(":443/", ":1935/")
    : "";

  // Pre-flight readiness — must be true before "Go Live with OBS"
  const preflight = {
    streamKey: !!profile?.cf_stream_key,
    rtmpUrl: !!profile?.cf_rtmps_url,
  };
  const preflightReady = preflight.streamKey && preflight.rtmpUrl;

  async function goLiveInBrowser() {
    if (!user || loading || profileReadFailed) return;
    if (profile?.cf_live_input_id) return setSetupError(OBS_SWITCH_BLOCKER);
    pendingObsLaunch.current = false; setCheckingObs(false);
    setLaunching(true); setSetupError(null);
    let newInput: ProvisionedLiveInput | null = null;
    try {
      const { data: open, error: openError } = await supabase.from('live_streams').select('id').eq('seller_id', user.id).in('status', ['live', 'paused']).maybeSingle();
      if (openError) throw new Error('Could not check for an existing stream. Nothing was created.');
      if (open) { toast.error('You already have an open stream — end it first'); return nav({ to: '/studio/$id', params: { id: open.id } }); }
      let p = profile;
      if (!p?.cf_whip_url || !p?.cf_playback_hls) {
        newInput = await invokeProvisionedInput(supabase.functions.invoke, `Browser Studio — ${user.id.slice(0, 6)}`);
        const row = { user_id: user.id, ...privateCredentialRow('', newInput), cf_playback_hls: newInput.hls_url, preferred_method: 'browser' };
        delete (row as any).stream_id;
        const { data: saved, error } = await supabase.from('obs_profiles' as any).upsert(row).select().single();
        if (error) {
          await disableProvisionedInput(newInput.live_input_id, supabase.functions.invoke).catch(() => {});
          throw new Error('Browser credentials could not be saved. Please retry.');
        }
        p = saved as any; newInput = null; // Profile now owns the reused input; never disable it as an orphan.
        if (activeViewer.current !== user.id) return;
        setProfile(p);
      }
      if (!p || p.user_id !== user.id) throw new Error('Your browser connection could not be verified.');
      const title = p.default_title?.trim() || 'PullBidLive Card Auction';
      const tags = p.default_tcg_tags?.length ? p.default_tcg_tags : ['pokemon'];
      const input = parseProvisionedLiveInput({
        live_input_id: p.cf_live_input_id, rtmps_url: p.cf_rtmps_url, stream_key: p.cf_stream_key,
        hls_url: p.cf_playback_hls, whip_url: p.cf_whip_url,
      });
      const { data, error } = await createShow((row) => supabase.from('live_streams').insert(row as any), {
        seller_id: user.id, title, category: p.default_category || null,
        stream_type: p.default_stream_type || 'auction', tcg_tags: tags, listing_type: 'auction',
        starting_bid: 1, current_bid: 1, current_item: title,
        ...connectingStreamFields(), ...publicPlaybackFields(input),
      });
      if (error) throw error;
      const { error: credentialError } = await supabase.from('live_stream_credentials' as any).insert(privateCredentialRow(data.id, input)).select('stream_id').single();
      if (credentialError) {
        await cancelUnstartedStreamSafe((fn, args) => supabase.rpc(fn as any, args), data.id).catch(() => {});
        throw new Error('Private stream credentials could not be saved. Please retry.');
      }
      nav({ to: '/studio/$id', params: { id: data.id } });
    } catch {
      if (newInput) await disableProvisionedInput(newInput.live_input_id, supabase.functions.invoke).catch(() => {});
      if (activeViewer.current === user.id) toast.error('Browser connection could not be created safely. Please retry.');
    } finally { setLaunching(false); }
  }

  async function createObsRoom(ownerId: string, inputId: string, isCurrent: () => boolean) {
    if (!user || user.id !== ownerId || !profile || profile.cf_live_input_id !== inputId || !isCurrent()) return;
    const current = () => isCurrent() && activeViewer.current === ownerId;
    try {
      const open = await supabase.from('live_streams').select('id,status').eq('seller_id', ownerId)
        .or('status.in.(live,paused),and(status.eq.scheduled,scheduled_for.is.null)').maybeSingle();
      if (!current()) return;
      if (open.error) throw new Error('open check');
      if (open.data && open.data.status !== 'scheduled') { nav({ to: '/live/$id', params: { id: open.data.id } }); return; }
      let streamId = open.data?.id;
      if (!streamId) {
        const title = profile.default_title?.trim() || 'PullBidLive Card Auction';
        const created = await createShow((row) => supabase.from('live_streams').insert(row as any), {
          seller_id: ownerId, title, category: profile.default_category || null,
          stream_type: profile.default_stream_type || 'auction', tcg_tags: profile.default_tcg_tags?.length ? profile.default_tcg_tags : ['pokemon'],
          listing_type: 'auction', starting_bid: 1, current_bid: 1, current_item: title,
          ...connectingStreamFields(), cf_playback_hls: profile.cf_playback_hls,
        });
        if (created.error || !created.data) throw new Error('create');
        streamId = created.data.id;
        if (!current()) return; // Inactive room is retained; never activate a stale owner's request.
        const saved = await supabase.from('live_stream_credentials' as any).insert(obsCredentialRow(streamId, profile)).select('stream_id').single();
        if (saved.error) {
          await cancelUnstartedStreamSafe((fn, args) => supabase.rpc(fn as any, args), streamId).catch(() => {});
          throw new Error('credential save');
        }
      }
      if (!current()) return;
      const result = await activateObs({ data: { streamId, inputId } });
      if (!current() || !result.activated) return;
      nav({ to: '/live/$id', params: { id: streamId } });
    } catch { if (current()) { setConnectionState('error'); setSetupError('OBS activation could not be confirmed. Refresh the room and retry.'); } }
  }

  useEffect(() => {
    if (!checkingObs || !user || !profile?.cf_live_input_id) return;
    const ownerId = user.id, inputId = profile.cf_live_input_id;
    let cancelled = false, timer: ReturnType<typeof setTimeout> | undefined, attempt = 0;
    const current = () => !cancelled && activeViewer.current === ownerId;
    const run = async () => {
      const payload = await boundedObsProbe(async () => {
        const result = await supabase.functions.invoke('obs-status', { body: { live_input_id: inputId } });
        return result.error ? null : result.data;
      }, current);
      if (!current()) return;
      const { state, retryAfterMs } = parseObsStatusResponse(payload, inputId);
      setConnectionState(state);
      if (state === 'connected') {
        if (pendingObsLaunch.current) { pendingObsLaunch.current = false; await createObsRoom(ownerId, inputId, current); }
        if (current()) { setCheckingObs(false); setLaunching(false); }
        return;
      }
      if (state === 'error' || state === 'disconnected') {
        setCheckingObs(false); setLaunching(false); pendingObsLaunch.current = false;
        setSetupError(state === 'disconnected' ? 'OBS is disconnected. Start streaming in OBS and retry.' : 'The expected OBS connection could not be verified. Please retry.');
        return;
      }
      attempt += 1;
      if (attempt >= OBS_STATUS_MAX_ATTEMPTS) {
        setCheckingObs(false); setLaunching(false); pendingObsLaunch.current = false;
        setSetupError('OBS did not connect in time. Please retry.'); return;
      }
      timer = setTimeout(run, retryAfterMs ?? obsPollDelay(attempt));
    };
    void run();
    return () => { cancelled = true; if (timer) clearTimeout(timer); };
  }, [checkingObs, obsPollRun, profile?.cf_live_input_id, user?.id]);

  async function goLiveWithObs() {
    if (!user || !profile) return;
    if (!profile.cf_stream_key || !profile.cf_rtmps_url || !profile.cf_live_input_id) return toast.error('Connect OBS first');
    if (!obsEvidenceAck) return toast.error(OBS_EVIDENCE_BLOCKED);
    setSetupError(null); setLaunching(true); pendingObsLaunch.current = true;
    setConnectionState('connecting'); setObsPollRun(run => run + 1); setCheckingObs(true);
  }

  if (!user) {
    return (
      <AppShell>
        <div className="px-6 py-16 text-center">
          <h1 className="text-xl font-bold">OBS Streamer Hub</h1>
          <p className="mt-2 text-sm text-muted-foreground">Sign in to set up OBS.</p>
          <Link
            to="/auth"
            search={{ returnTo: "/obs-hub" }}
            className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground"
          >
            Sign In
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <SellerAgreementGate>
      <AppShell>
        <div className="space-y-4 px-4 py-4">
          <header className="rounded-2xl bg-card p-4">
            <div className="flex items-center gap-2">
              <Radio className="h-5 w-5 text-primary" />
              <h1 className="text-2xl font-bold">OBS Streamer Hub</h1>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Easiest path: paste the server + key into OBS, press Start Streaming, then launch your
              PullBidLive room only after Cloudflare confirms OBS ingest.
            </p>
          </header>

          {setupError ? (
            <div className="flex gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>{setupError}</p>
            </div>
          ) : null}

          {/* Status pill */}
          <StatusPill state={connectionState} />

          {/* Built-in browser studio — no OBS required */}
          <div className="rounded-2xl border border-live/40 bg-gradient-to-br from-live/10 to-primary/10 p-4">
            <div className="mb-2 flex items-center gap-2">
              <Radio className="h-5 w-5 text-live" />
              <p className="text-sm font-bold">Go Live in Browser — no OBS needed</p>
            </div>
            <p className="mb-3 text-xs text-muted-foreground">
              Stream straight from this device using your camera + mic. We&apos;ll handle the
              encoding for you. You can still use OBS below if you prefer.
            </p>
            <button
              onClick={goLiveInBrowser}
              disabled={launching || loading || profileReadFailed || !!profile?.cf_live_input_id}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-live px-3 py-3 text-sm font-bold text-live-foreground disabled:opacity-50"
            >
              {launching ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              {launching ? "Starting…" : "Go Live in Browser"}
            </button>
            {profile?.cf_live_input_id && <p className="mt-2 text-xs text-muted-foreground">{OBS_SWITCH_BLOCKER}</p>}
            <p className="mt-2 text-[10px] text-muted-foreground">
              Tip: Chrome or Safari on a strong Wi-Fi connection works best. We&apos;ll ask for
              camera + microphone permission on the next screen.
            </p>
          </div>

          {/* Step 1: provision */}
          {loading ? (
            <div className="rounded-2xl bg-card p-6 text-center text-xs text-muted-foreground">
              <Loader2 className="mx-auto mb-2 h-5 w-5 animate-spin" /> Loading…
            </div>
          ) : !profile?.cf_stream_key ? (
            <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4">
              <p className="mb-1 text-sm font-bold">Step 1 · Connect OBS</p>
              <p className="mb-3 text-xs text-muted-foreground">
                Tap once to create your permanent OBS server URL and stream key.
              </p>
              <button
                onClick={provision}
                disabled={provisioning || loading || profileReadFailed}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-3 text-sm font-bold text-primary-foreground disabled:opacity-50"
              >
                {provisioning ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Wifi className="h-4 w-4" />
                )}
                {provisioning ? "Provisioning…" : "Connect OBS"}
              </button>
            </div>
          ) : (
            <>
              {/* Step 2: keys */}
              <div className="rounded-2xl bg-card p-4">
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-sm font-bold">Step 2 · Paste in OBS</p>
                  <Button variant="secondary" size="sm" disabled={!obsRotationAvailable()} title={OBS_ROTATION_BLOCKER}>
                    <RefreshCw className="h-3 w-3" /> Rotate key unavailable
                  </Button>
                </div>

                <p className="mb-3 text-xs text-muted-foreground">{OBS_ROTATION_BLOCKER}</p>
                {/* Step-by-step instructions */}
                <ol className="mb-3 space-y-2 rounded-xl bg-muted/40 p-3 text-xs text-muted-foreground">
                  <li>
                    <b className="text-foreground">1.</b> OBS → <b>Settings → Stream</b> → Service{" "}
                    <b>Custom…</b>.
                  </li>
                  <li>
                    <b className="text-foreground">2.</b> Paste the <b>RTMP URL</b> as Server and
                    the <b>Stream Key</b> below. Leave authentication off.
                  </li>
                  <li>
                    <b className="text-foreground">3.</b> OBS → <b>Settings → Output</b> → Output
                    Mode <b>Simple</b>, Encoder <b>Software (x264)</b>, Bitrate <b>4000</b>.
                  </li>
                  <li>
                    <b className="text-foreground">4.</b> OBS → <b>Settings → Video</b> → Base and
                    Output <b>1280×720</b>, FPS <b>30</b>.
                  </li>
                  <li>
                    <b className="text-foreground">5.</b> Click <b>Start Streaming</b> in OBS, then use <b>Check OBS &amp; Go Live</b> below. We verify actual ingest first.
                  </li>
                </ol>

                <KeyRow
                  label="RTMP URL (Server) — primary, TLS"
                  value={profile.cf_rtmps_url || ""}
                  onCopy={() => copy(profile.cf_rtmps_url || "", "RTMP URL")}
                />
                <KeyRow
                  label="RTMP URL — fallback (no TLS, port 1935)"
                  value={rtmpFallbackUrl}
                  onCopy={() => copy(rtmpFallbackUrl, "RTMP fallback URL")}
                />
                <KeyRow
                  label="Stream Key"
                  value={
                    showKey
                      ? profile.cf_stream_key || ""
                      : "••••••••" + String(profile.cf_stream_key || "").slice(-6)
                  }
                  onCopy={() => copy(profile.cf_stream_key || "", "Stream key")}
                  rightSlot={
                    <button
                      onClick={() => setShowKey((s) => !s)}
                      className="rounded bg-muted px-2 py-1.5"
                      aria-label="toggle"
                    >
                      {showKey ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                    </button>
                  }
                />

                <div className="mt-3"><ObsEvidenceNotice id="obs-evidence-ack-connect" acknowledged={obsEvidenceAck} onAcknowledge={setObsEvidenceAck} /></div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <button
                    onClick={() => copy(profile.cf_rtmps_url || "", "Stream URL")}
                    className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-3 py-3 text-sm font-bold text-primary-foreground"
                  >
                    <Copy className="h-4 w-4" /> Copy Stream URL
                  </button>
                  <button
                    onClick={() => copy(profile.cf_stream_key || "", "Stream key")}
                    className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-3 py-3 text-sm font-bold text-primary-foreground"
                  >
                    <Copy className="h-4 w-4" /> Copy Stream Key
                  </button>
                  <button
                    data-tour="obs-download"
                    onClick={downloadProfile}
                    className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-muted px-3 py-3 text-sm font-bold"
                  >
                    <Download className="h-4 w-4" /> Download OBS Profile
                  </button>
                  <button
                    onClick={goLiveWithObs}
                    disabled={launching || !preflightReady || !obsEvidenceAck}
                    className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-live px-3 py-3 text-sm font-bold text-live-foreground disabled:opacity-50"
                  >
                    {launching ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Play className="h-4 w-4" />
                    )}
                    {checkingObs ? 'Checking OBS…' : 'Check OBS & Go Live'}
                  </button>
                </div>

                <p className="mt-2 text-[10px] text-muted-foreground">
                  If OBS says “No config URL available”, either the imported folder was wrong or the
                  Streamlabs OBS plugin is hijacking OBS streaming. Import the folder that directly
                  contains basic.ini/service.json; if it still fails, disable the Streamlabs plugin.
                </p>
              </div>

              {/* Encoder fallback help — fixes "Starting the output failed" */}
              <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
                <p className="mb-1 flex items-center gap-1.5 text-sm font-bold text-amber-500">
                  <AlertCircle className="h-4 w-4" /> If OBS still says “Starting the output failed”
                </p>
                <p className="mb-2 text-[11px] text-muted-foreground">
                  Don’t fight the profile importer. Use manual Custom settings first — it is the
                  most reliable path and skips the config URL bug entirely.
                </p>
                <ol className="space-y-1 rounded-xl bg-muted/40 p-3 text-[11px] text-muted-foreground">
                  <li>
                    <b className="text-foreground">1.</b> Settings → Stream → Service <b>Custom…</b>
                    .
                  </li>
                  <li>
                    <b className="text-foreground">2.</b> Paste the fallback RTMP URL if the TLS URL
                    fails.
                  </li>
                  <li>
                    <b className="text-foreground">3.</b> Settings → Output → Encoder{" "}
                    <b>Software (x264)</b>, not NVENC/AMD while testing.
                  </li>
                  <li>
                    <b className="text-foreground">4.</b> Restart OBS, then click{" "}
                    <b>Start Streaming</b>.
                  </li>
                  <li>
                    <b className="text-foreground">5.</b> If “No config URL” remains,
                    disable/uninstall the Streamlabs OBS plugin; it can override Custom streaming.
                  </li>
                </ol>
                <p className="mt-2 text-[10px] text-muted-foreground">
                  If you have an NVIDIA GPU and want to use NVENC for lower CPU usage, update GPU
                  drivers first. Card-streaming setups don’t need NVENC — x264 at 720p30 uses very
                  little CPU.
                </p>
              </div>

              {/* Step 3: defaults */}
              <div className="rounded-2xl bg-card p-4 space-y-3">
                <p className="text-sm font-bold">Step 3 · Save your stream defaults</p>
                <p className="text-[11px] text-muted-foreground">
                  Set once — we reuse these every time you go live with OBS. No more typing the same
                  info.
                </p>

                <div>
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Default title
                  </p>
                  <input
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    disabled={savingDefaults}
                    onBlur={(e) => saveDefaults({ default_title: e.target.value })}
                    placeholder="e.g. Friday Night Pokémon Auctions"
                    maxLength={80}
                    className="w-full rounded-lg bg-input px-3 py-2.5 text-sm outline-none"
                  />
                </div>

                <div>
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Default category
                  </p>
                  <select
                    value={profile.default_category || "pokemon"}
                    disabled={savingDefaults}
                    onChange={(e) => saveDefaults({ default_category: e.target.value })}
                    className="w-full rounded-lg bg-input px-3 py-2.5 text-sm outline-none"
                  >
                    {LISTING_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.emoji} {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    TCG tags
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {TCG_TAGS.map((t) => {
                      const on = (profile.default_tcg_tags || []).includes(t.value);
                      return (
                        <button
                          key={t.value}
                          disabled={savingDefaults}
                          type="button"
                          onClick={() => {
                            const next = on
                              ? profile.default_tcg_tags.filter((x) => x !== t.value)
                              : [...(profile.default_tcg_tags || []), t.value as TcgTag];
                            saveDefaults({ default_tcg_tags: next });
                          }}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${on ? "bg-primary text-primary-foreground" : "bg-muted"}`}
                        >
                          {t.emoji} {t.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Stream type
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { v: "auction", label: "🏷️ Auction" },
                      { v: "break", label: "📦 Break" },
                      { v: "rip_ship", label: "✂️ Rip & Ship" },
                      { v: "showcase", label: "🏆 Showcase" },
                    ].map((s) => (
                      <button
                        key={s.v}
                        disabled={savingDefaults}
                        onClick={() => saveDefaults({ default_stream_type: s.v })}
                        className={`rounded-lg px-2 py-2 text-xs font-bold ${profile.default_stream_type === s.v ? "bg-primary text-primary-foreground" : "bg-muted"}`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Step 4: go live */}
              <div className="rounded-2xl border border-live/30 bg-live/5 p-4">
                <p className="text-sm font-bold">Step 4 · Go Live with OBS</p>
                <p className="mb-3 text-[11px] text-muted-foreground">
                  Once OBS says it is streaming, tap below. We poll Cloudflare with bounded retries and open the public room only after confirmed ingest.
                </p>

                {/* Pre-flight checklist */}
                <ul className="mb-3 space-y-1 rounded-xl bg-background/40 p-3 text-[11px]">
                  <PreflightItem ok={preflight.streamKey} label="Stream key generated" />
                  <PreflightItem ok={preflight.rtmpUrl} label="RTMP URL ready" />
                  <PreflightItem ok={true} label="Title can auto-fill" optional />
                  <PreflightItem ok={true} label="TCG tag can auto-fill" optional />
                  <PreflightItem ok={connectionState === 'connected'} label={connectionState === 'connected' ? 'OBS ingest confirmed' : 'OBS connection required before public LIVE'} />
                </ul>

                <div className="mb-3"><ObsEvidenceNotice id="obs-evidence-ack-preflight" acknowledged={obsEvidenceAck} onAcknowledge={setObsEvidenceAck} /></div>

                <button
                  onClick={goLiveWithObs}
                  disabled={launching || !preflightReady || !obsEvidenceAck}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-live py-3 text-sm font-bold text-live-foreground disabled:opacity-50"
                >
                  {launching ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  {checkingObs ? 'Checking Cloudflare ingest…' : connectionState === 'error' || connectionState === 'disconnected' || connectionState === 'provider_unavailable' ? 'Retry OBS Connection' : '🔴 Check OBS & Go Live'}
                </button>
                {!preflightReady && (
                  <p className="mt-2 text-[10px] text-amber-500">
                    Finish the items above first — then this button unlocks.
                  </p>
                )}
                <p className="mt-2 text-[10px] text-muted-foreground">
                  Prefer mobile?{" "}
                  <Link to="/sell" className="text-primary underline">
                    Use mobile camera instead →
                  </Link>
                </p>
              </div>

              {/* Beginner mode */}
              <Link
                to="/sell"
                className="block rounded-2xl border border-fuchsia-500/30 bg-fuchsia-500/5 p-4 hover:bg-fuchsia-500/10"
              >
                <p className="mb-1 flex items-center gap-1.5 text-sm font-bold">
                  <Smartphone className="h-4 w-4 text-fuchsia-400" /> Beginner mode — no OBS needed
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Stream straight from your phone or laptop camera. Tap here to use the guided
                  6-step setup — go live in under 2 minutes.
                </p>
                <span className="mt-2 inline-block rounded-full bg-fuchsia-500 px-2.5 py-1 text-[10px] font-bold text-white">
                  Start with phone camera →
                </span>
              </Link>

              {/* Method picker */}
              <div className="rounded-2xl bg-card p-4">
                <p className="mb-2 text-sm font-bold">Streaming method</p>
                <div className="grid grid-cols-2 gap-2">
                  <MethodTile
                    active={profile.preferred_method === "obs"}
                    icon={<Monitor className="h-4 w-4" />}
                    label="OBS desktop"
                    hint="Pro encoder, overlays"
                    onClick={() => saveDefaults({ preferred_method: "obs" })}
                  />
                  <MethodTile
                    active={profile.preferred_method === "mobile"}
                    icon={<Smartphone className="h-4 w-4" />}
                    label="Mobile camera"
                    hint="Tap-and-go from your phone"
                    onClick={async () => {
                      if (await saveDefaults({ preferred_method: 'mobile' })) nav({ to: '/sell' });
                    }}
                  />
                </div>
              </div>

              {/* Future / coming-soon section */}
              <div className="rounded-2xl bg-card p-4">
                <p className="mb-2 text-sm font-bold">Coming soon</p>
                <ul className="grid grid-cols-2 gap-1.5 text-[11px] text-muted-foreground">
                  <li className="rounded-lg bg-muted px-2 py-1.5">🪄 Overlays & alerts</li>
                  <li className="rounded-lg bg-muted px-2 py-1.5">🎥 Multi-camera</li>
                  <li className="rounded-lg bg-muted px-2 py-1.5">🤝 Collab guests</li>
                  <li className="rounded-lg bg-muted px-2 py-1.5">✨ Flex Live integration</li>
                  <li className="rounded-lg bg-muted px-2 py-1.5">🎬 Scene switching</li>
                  <li className="rounded-lg bg-muted px-2 py-1.5">📊 Stream analytics</li>
                </ul>
              </div>
            </>
          )}
        </div>
      </AppShell>
    </SellerAgreementGate>
  );
}

function StatusPill({ state }: { state: ObsConnectionState }) {
  const connected = state === 'connected';
  const failed = state === 'error' || state === 'disconnected' || state === 'provider_unavailable';
  return (
    <div role="status" aria-live="polite" className={`flex items-center justify-between rounded-xl px-3 py-2 ${connected ? 'bg-primary/20 text-primary' : failed ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}>
      <span className="flex items-center gap-1.5 text-xs font-bold">
        <Wifi className="h-3.5 w-3.5" /> {OBS_CONNECTION_LABELS[state]}
      </span>
    </div>
  );
}

function KeyRow({
  label,
  value,
  onCopy,
  rightSlot,
}: {
  label: string;
  value: string;
  onCopy: () => void;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div className="mb-2">
      <p className="mb-0.5 text-[10px] font-semibold text-muted-foreground">{label}</p>
      <div className="flex items-center gap-1.5">
        <code className="flex-1 truncate rounded bg-muted px-2 py-1.5 text-[10px]">{value}</code>
        <button onClick={onCopy} className="rounded bg-muted px-2 py-1.5">
          <Copy className="h-3 w-3" />
        </button>
        {rightSlot}
      </div>
    </div>
  );
}

function PreflightItem({
  ok,
  label,
  optional,
}: {
  ok: boolean;
  label: string;
  optional?: boolean;
}) {
  return (
    <li className="flex items-center gap-2">
      {ok ? (
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
      ) : (
        <AlertCircle
          className={`h-3.5 w-3.5 shrink-0 ${optional ? "text-muted-foreground" : "text-amber-500"}`}
        />
      )}
      <span className={ok ? "text-foreground" : "text-muted-foreground"}>
        {label}
        {optional && !ok ? " — optional" : ""}
      </span>
    </li>
  );
}

function MethodTile({
  active,
  icon,
  label,
  hint,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left ${active ? "border-primary bg-primary/10" : "border-border bg-muted/30"}`}
    >
      <div className="flex items-center gap-1.5 text-xs font-bold">
        {icon} {label}
      </div>
      <p className="text-[10px] text-muted-foreground">{hint}</p>
      {active && (
        <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-primary/20 px-1.5 py-0.5 text-[9px] font-bold text-primary">
          <CheckCircle2 className="h-2.5 w-2.5" /> Selected
        </span>
      )}
    </button>
  );
}
