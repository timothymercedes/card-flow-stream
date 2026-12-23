import { LiveShowCover } from "@/components/LiveShowCover";
import { useDiscoveryPreferences } from "@/hooks/useDiscoveryPreferences";
import { discoveryAllowed } from "@/lib/discoveryPreferences";
import { PageTitle } from "@/components/PageKit";
import { Sparkles as HeroIcon } from "lucide-react";
import { FlexCameraPicker } from '@/components/flex/FlexCameraPicker';
import { prepareFlexCameras } from '@/lib/flexCameraSetup';
import { rememberBroadcastDevice } from '@/lib/liveCompanion';
import { releaseStudioCameraStreams, stashStudioCameraStreams, type StudioCameraHandoff } from '@/lib/studioCameraHandoff';
import { cameraHelp, cameraProblem } from '@/lib/liveCameraManager';
import { CameraCheck } from "@/components/CameraCheck";
import { useServerFn } from "@tanstack/react-start";
import { notifyActivityFn } from "@/lib/activityNotify.functions";
import { createShow } from "@/lib/liveCreate";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { normalizeFlex } from "@/lib/flexPreferences";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { Sparkles, Lock, Globe, X, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { TCG_TAGS, MATURE_TAG, isMatureStream, type TcgTag } from "@/lib/streamTaxonomy";
import { useTour } from "@/components/MascotGuide";
import { useTutorialMode } from "@/lib/tutorialMode";
import { connectingStreamFields } from '@/lib/liveIngest';
import { disableProvisionedInput, invokeProvisionedInput, privateCredentialRow, publicPlaybackFields, rollbackProvisionedStream, type ProvisionedLiveInput } from '@/lib/liveProvisioning';
import { backendInvoke } from '@/lib/backendInvoke';
import { cancelUnstartedStreamSafe } from '@/lib/liveCancel';

export const Route = createFileRoute("/showoff")({
  head: () => ({ meta: [{ title: "Flex Live — PullBid Live" },{name:'description',content:'Discover public Flex Live collecting shows on PullBid Live.'},{property:'og:title',content:'Flex Live — PullBid Live'},{property:'og:description',content:'Public collecting shows and community broadcasts.'},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}] }),
  component: ShowOff,
});

type ShowStream = {
  id: string;
  seller_id: string;
  title: string;
  thumbnail_url: string | null;
  is_private: boolean;
  tcg_tags?: string[] | null;
};

function ShowOff() {
  const { user, profile } = useAuth();
  const { preferences, history: accountHistory, ready: accountReady } = useDiscoveryPreferences();
  const notifyActivity = useServerFn(notifyActivityFn);
  const tutorial = useTutorialMode();
  const nav = useNavigate();
  const [verified, setVerified] = useState<boolean | null>(null);
  const [title, setTitle] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [tagQ, setTagQ] = useState("");
  const [tagRes, setTagRes] = useState<any[]>([]);
  const [tagged, setTagged] = useState<{ id: string; username: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [selectedCameraIds, setSelectedCameraIds] = useState<string[]>([]);
  const [cameraScanning, setCameraScanning] = useState(false);
  const starting = useRef(false);
  const mounted = useRef(false);
  const heldCameras = useRef<StudioCameraHandoff[]>([]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; releaseStudioCameraStreams(heldCameras.current); heldCameras.current = []; };
  }, []);
  const [mature, setMature] = useState(false);
  const [streams, setStreams] = useState<ShowStream[]>([]);
  const [streamsLoading, setStreamsLoading] = useState(false);
  const [streamsError, setStreamsError] = useState(false);
  // category is selected inline via TCG tag chips below — no separate popup
  const [tcgTags, setTcgTags] = useState<TcgTag[]>([]);
  const { triggerOnce } = useTour();
  // The member's saved Flex Live preferences fill in the start screen until they change something themselves.
  const formTouched = useRef(false);
  useEffect(() => {
    if (!accountReady || formTouched.current || !accountHistory.flex) return;
    const saved = normalizeFlex(accountHistory.flex);
    setIsPrivate(saved.audience === "private"); setTcgTags(saved.categories); setMature(saved.matureWarning);
  }, [accountReady, accountHistory.flex]);
  useEffect(() => { triggerOnce("flex-welcome"); }, [triggerOnce]);

  useEffect(() => {
    if (tutorial) {
      setStreamsLoading(false);
      setStreamsError(false);
      setVerified(true);
      setStreams([{ id: "demo-flex", seller_id: user?.id ?? "tour-demo-user", title: "Flex Live: PSA reveal room", thumbnail_url: null, is_private: false }]);
      return;
    }
    if (!user) { setVerified(false); return; }
    supabase.from("profiles").select("live_verified, verification_status").eq("id", user.id).maybeSingle()
      .then(({ data }) => {
        const d: any = data || {};
        setVerified(!!d.live_verified || d.verification_status === "approved");
      });
    supabase.from("live_streams").select("id, seller_id, title, thumbnail_url, is_private, tcg_tags")
      .eq("status", "live").eq('is_demo',false).eq('is_private',false).eq("mode", "show_off").order("created_at", { ascending: false })
      .then(({ data, error }) => {setStreams((data as any[]) || []);setStreamsError(!!error);setStreamsLoading(false);});
    setStreamsLoading(true);
  }, [user, tutorial]);

  async function searchUsers(q: string) {
    setTagQ(q);
    if (!q.trim()) return setTagRes([]);
    const { data } = await supabase.rpc("search_public_profiles", { _query: q.trim(), _limit: 8 });
    setTagRes(((data as any[]) || []).filter((u) => u.id !== user?.id && !tagged.find((t) => t.id === u.id)));
  }

  async function startShowOff(overrideTags?: TcgTag[]) {
    if (starting.current || cameraScanning) return;
    if (!user || !profile) return toast.error("Sign in first");
    if (!title.trim()) return toast.error("Add a title");
    if (!tutorial && !verified) return toast.error("Get verified by an admin to host live");
    const tags = overrideTags ?? tcgTags;
    if (!tags || tags.length === 0) return toast.error("Pick at least one category");
    starting.current = true;
    setBusy(true);
    let handedOff = false;
    try {
      // Block if host already has an open stream
      const { data: openStream, error: openStreamError } = await supabase.from("live_streams")
        .select("id, mode").eq("seller_id", user.id).in("status", ["live", "paused"]).maybeSingle();
      if (openStreamError) return toast.error("Could not check for an existing stream. No new stream was created.");
      if (openStream) {
        toast.error(`You already have an open ${openStream.mode === "show_off" ? "Flex" : "auction"} — end it first`);
        return;
      }
      // The camera check on this page lets go of the camera before the Flex room takes it.
      try { window.dispatchEvent(new CustomEvent("pb:release-cameras")); } catch { /* older browsers */ }

      // Open cameras before provider work, reusing the selected live tracks in the room.
      try {
        heldCameras.current = await prepareFlexCameras(selectedCameraIds, {
          getUserMedia: c => navigator.mediaDevices.getUserMedia(c),
          enumerateDevices: () => navigator.mediaDevices.enumerateDevices(),
        }, () => mounted.current);
      } catch (e) {
        if (mounted.current) {
          const help = cameraHelp(cameraProblem(e, { requestedDevice: selectedCameraIds.length > 0, embedded: window.self !== window.top }));
          toast.error([help.title, ...help.steps].join(' '));
        }
        return;
      }

      // Provision Cloudflare Stream input (HLS + WHIP) so Flex Live gets the same
      // multi-camera browser compositor as auction live. Do not silently fall
      // back to a non-camera Flex stream — that hides the camera panel from hosts.
      let cf: ProvisionedLiveInput;
      try {
        cf = await invokeProvisionedInput(backendInvoke, title.trim(), isPrivate);
      } catch (e: any) {
        setBusy(false);
        return toast.error(e?.message || "Could not set up Flex cameras");
      }
      if (!mounted.current) { await disableProvisionedInput(cf.live_input_id, backendInvoke); return; }
      const cfPublic = publicPlaybackFields(cf);
      const cleanupFailedSetup = async (streamId?: string) => rollbackProvisionedStream({
        inputId: cf.live_input_id,
        ...(streamId ? { streamId } : {}),
        deleteStream: async id => {
          await cancelUnstartedStreamSafe((fn, args) => supabase.rpc(fn as any, args), id);
        },
        disableInput: id => disableProvisionedInput(id, backendInvoke),
      });

      const { data, error } = await createShow((row) => supabase.from("live_streams").insert(row as any), {
        seller_id: user.id,
        title: title.trim(),
        mode: "show_off",
        stream_type: "show_off",
        tcg_tags: mature ? [...tags, MATURE_TAG] : tags,
        is_private: isPrivate,
        allow_collab_requests: !isPrivate,
        max_collab_count: 6,
        listing_type: "auction",
        ...connectingStreamFields(),
        ...cfPublic,
      });
      if (error) {
        setBusy(false);
        try { await cleanupFailedSetup(); } catch (cleanupError) { return toast.error(cleanupError instanceof Error ? cleanupError.message : error.message); }
        return toast.error(error.message);
      }

      const { error: credentialError } = await supabase.from("live_stream_credentials" as any).insert(privateCredentialRow(data.id, cf)).select('stream_id').single();
      if (credentialError) {
        setBusy(false);
        try { await cleanupFailedSetup(data.id); } catch (cleanupError) { return toast.error(cleanupError instanceof Error ? cleanupError.message : credentialError.message); }
        return toast.error(`Flex setup was rolled back because private credentials could not be saved: ${credentialError.message}`);
      }

      if (!mounted.current) { await cleanupFailedSetup(data.id); return; }
      // Pre-invite tagged users as collab participants
      if (tagged.length) {
        const invites = tagged.map((t) => ({
          stream_id: data.id, host_id: user.id, host_username: profile.username,
          invitee_id: t.id, invitee_username: t.username,
        }));
        await supabase.from("stream_collab_invites").insert(invites);
        await Promise.all(tagged.map((t) =>
          notifyActivity({ data: { event: "collab_invite", streamId: data.id, inviteeId: t.id, variant: "flex" } }).catch(() => null)));
      }
      if (!mounted.current) { await cleanupFailedSetup(data.id); return; }
      // Reuse the exact Auction Live handoff; no camera reopening or competing publisher in the room.
      stashStudioCameraStreams(data.id, heldCameras.current);
      heldCameras.current = [];
      try { rememberBroadcastDevice(data.id, window.localStorage); } catch { /* room checks the provider if storage is unavailable */ }
      handedOff = true;
      nav({ to: "/live/$id", params: { id: data.id } });
    } catch (error) {
      if (mounted.current) toast.error(error instanceof Error ? error.message : 'Could not start Flex Live.');
    } finally {
      releaseStudioCameraStreams(heldCameras.current);
      heldCameras.current = [];
      if (!handedOff) { starting.current = false; if (mounted.current) setBusy(false); }
    }
  }

  const shownStreams = streams.filter(s => s.seller_id === user?.id || discoveryAllowed(preferences, s.title, s.tcg_tags ?? []));
  if (!user) {
    return (
      <AppShell>
        <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
          <h1 className="text-xl font-bold">Flex Live your collection</h1>
          <p className="mt-2 text-sm text-muted-foreground">Show off your collection and hang out — no selling or bidding. Sign in to start.</p>
          <Link to="/auth" search={{ returnTo: "/showoff" }} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">Sign In</Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="px-4 py-4">
        <div className="pb-hero mb-4 flex items-center gap-2 p-4 sm:p-5">
          <PageTitle icon={HeroIcon} tone="highlight" title={<>Flex Live <span className="text-base font-semibold text-muted-foreground">· Hangout lounge</span></>} />
        </div>
        <p className="mb-4 text-xs text-muted-foreground">Not an auction: no selling or bidding here. Casual collector hangouts — just vibes. Talk cards, show pulls, collab with friends.</p>

        {!tutorial && verified === false && (
          <div className="mb-4 rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 p-3 text-xs">
            <p className="font-bold text-amber-300">Verification required</p>
            <p className="mt-1 text-muted-foreground">An admin needs to verify your account before you can host or join Flex Lives.</p>
            <button
              onClick={async () => {
                const { error } = await (supabase.rpc as any)("request_verification", { _kind: "live_host", _note: null });
                if (error) return toast.error(error.message);
                toast.success("Verification requested — admins have been notified");
              }}
              className="mt-2 rounded-lg bg-amber-500/20 px-3 py-1.5 text-[11px] font-bold text-amber-400"
            >
              Request verification
            </button>
          </div>
        )}

        <div className="mb-3"><CameraCheck /></div>
        <FlexCameraPicker selected={selectedCameraIds} onChange={setSelectedCameraIds} disabled={busy} onScanningChange={setCameraScanning} />

        {/* ── Section 1: Title ── */}
        <div className="mb-3 space-y-2 pb-panel p-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Stream title</p>
            <p className="text-[10px] text-muted-foreground">Be specific — viewers see this in the live feed.</p>
          </div>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. 'Friday night PSA reveal'"
            maxLength={80}
            className="w-full rounded-lg bg-input px-3 py-2.5 text-sm outline-none"
          />
        </div>

        {/* ── Section 2: TCG tags ── */}
        <div className="mb-3 space-y-2 pb-panel p-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Category <span className="text-destructive">*</span> <span className="font-normal">(pick 1+)</span>
            </p>
            <p className="text-[10px] text-muted-foreground">Cards, sneakers, tech, toys — flex anything you love.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {TCG_TAGS.map((t) => {
              const on = tcgTags.includes(t.value);
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => { formTouched.current = true; setTcgTags((cur) => on ? cur.filter((x) => x !== t.value) : [...cur, t.value]); }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${on ? "bg-primary text-primary-foreground" : "bg-muted"}`}
                >
                  {t.emoji} {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── Section 3: Privacy + collab ── */}
        <div className="mb-5 space-y-3 pb-panel p-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => { formTouched.current = true; setIsPrivate(false); }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-bold ${!isPrivate ? "bg-primary text-primary-foreground" : "bg-muted"}`}
            >
              <Globe className="h-3.5 w-3.5" /> Public
            </button>
            <button
              type="button"
              onClick={() => { formTouched.current = true; setIsPrivate(true); }}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 text-xs font-bold ${isPrivate ? "bg-primary text-primary-foreground" : "bg-muted"}`}
            >
              <Lock className="h-3.5 w-3.5" /> Private
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {isPrivate
              ? "Private — only invited friends can watch, chat, or join the video collab."
              : "Public — anyone can watch & chat. Only approved friends can join the video collab."}
          </p>

          <div>
            <p className="mb-1 text-[11px] font-semibold text-muted-foreground">Invite friends to collab</p>
            <input
              value={tagQ}
              onChange={(e) => searchUsers(e.target.value)}
              placeholder="Search by username"
              className="w-full rounded-lg bg-input px-3 py-2 text-xs outline-none"
            />
            {tagRes.length > 0 && (
              <div className="mt-1 max-h-40 overflow-y-auto rounded-lg border border-border">
                {tagRes.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => { setTagged([...tagged, { id: u.id, username: u.username }]); setTagQ(""); setTagRes([]); }}
                    className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-muted"
                  >
                    <span>@{u.username}</span>
                    <UserPlus className="h-3.5 w-3.5 text-primary" />
                  </button>
                ))}
              </div>
            )}
            {tagged.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tagged.map((t) => (
                  <span key={t.id} className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px]">
                    @{t.username}
                    <button onClick={() => setTagged(tagged.filter((x) => x.id !== t.id))} className="opacity-60 hover:opacity-100">
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-3 text-xs">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--destructive)]" checked={mature} onChange={(e) => { formTouched.current = true; setMature(e.target.checked); }} />
            <span><span className="font-bold">Mature language warning (18+)</span><br /><span className="text-muted-foreground">Turn on if you might curse or talk about adult topics. Viewers see a warning before they join.</span></span>
          </label>

          <button
            onClick={() => startShowOff()}
            disabled={busy || cameraScanning || !title.trim() || !verified || tcgTags.length === 0}
            className="w-full rounded-xl bg-gradient-to-r from-fuchsia-500 to-violet-500 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? "Starting…" : "🎉 Go Flex Live"}
          </button>
        </div>

        <h2 className="mb-2 text-sm font-bold">Live now</h2>
        {streamsLoading && <p role="status" className="py-8 text-center text-xs text-muted-foreground">Checking Flex Lives…</p>}
        {!streamsLoading && shownStreams.length === 0 && <p role={streamsError ? 'alert' : undefined} className="py-8 text-center text-xs text-muted-foreground">{streamsError ? 'Flex Lives are unavailable right now.' : 'No Flex Lives right now.'}</p>}
        <div className="grid grid-cols-2 gap-3">
          {shownStreams.map((s) => (
            <Link key={s.id} to="/live/$id" params={{ id: s.id }}>
              <div className="relative aspect-[3/4] overflow-hidden rounded-xl bg-gradient-to-br from-fuchsia-500/30 to-violet-500/30">
                {s.is_private ? (s.thumbnail_url && <img src={s.thumbnail_url} className="h-full w-full object-cover" alt={s.title} />) : <LiveShowCover sellerId={s.seller_id} cover={s.thumbnail_url} title={s.title} />}
                <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-fuchsia-500 px-2 py-0.5 text-[10px] font-bold text-white">
                  <Sparkles className="h-2.5 w-2.5" /> FLEX
                </div>
                {isMatureStream((s as any).tcg_tags) && (
                  <div className="absolute bottom-2 left-2 rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold text-destructive-foreground">18+ · Mature</div>
                )}
                {s.is_private && (
                  <div className="absolute right-2 top-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-white">
                    <Lock className="inline h-2.5 w-2.5" />
                  </div>
                )}
              </div>
              <p className="mt-2 line-clamp-1 text-sm font-semibold">{s.title}</p>
            </Link>
          ))}
        </div>
      </div>
    </AppShell>
  );
}
