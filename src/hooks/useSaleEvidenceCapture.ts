import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { OBS_EVIDENCE_SHORT } from "@/lib/obsEvidenceNotice";
import { DEFAULT_CAPTURE_PHRASE, FAILURE_TEXT, isTypingTarget, validateCapturePhrase, type PhotoSource } from "@/lib/saleEvidence";
import { RollingClipRecorder, cameraStreamOf, fetchEvidenceBlob, grabPhoto, sha256OfBlob, uploadEvidence, verifyPlayable, type Shot } from "@/lib/saleEvidenceCapture";
import { confirmVideoPlayback, reportEvidenceFailure } from "@/lib/saleEvidence.functions";

type Step = "working" | "verified" | "failed";
export type EvidenceHud = {
  /** Photo waiting for the item now on camera. */
  ready: PhotoSource | null;
  last: { orderId: string; photo: Step; photoSource: PhotoSource | null; video: Step; note: string | null } | null;
};
type Round = { manual?: { shot: Shot; source: PhotoSource }; auto?: Shot };

/**
 * Seller-side evidence capture for a live show: F8, voice phrase, camera button and automatic backup
 * all take a picture of the item on camera; when the sale's order appears, the round's pictures and a
 * short clip are sent for server verification against that one order. A capture problem never blocks a sale.
 */
export function useSaleEvidenceCapture(o: { enabled: boolean; streamId: string; userId: string | undefined; videoRef: RefObject<HTMLVideoElement | null>; reservedPhrases: readonly string[]; /** OBS or another outside encoder: the camera never reaches this page. */ externalEncoder?: boolean }) {
  const { enabled, streamId, userId, videoRef } = o;
  const external = !!o.externalEncoder;
  const [phrase, setPhrase] = useState(DEFAULT_CAPTURE_PHRASE);
  const [voiceOn, setVoiceOnState] = useState(true);
  const [hud, setHud] = useState<EvidenceHud>({ ready: null, last: null });
  const [recording, setRecording] = useState(false);
  const round = useRef<Round>({});
  const seen = useRef(new Set<string>());
  const recorder = useRef<RollingClipRecorder | null>(null);
  const reportFailure = useServerFn(reportEvidenceFailure);
  const confirmPlayback = useServerFn(confirmVideoPlayback);

  useEffect(() => {
    if (!enabled || !userId) return;
    let alive = true;
    (supabase.from("live_capture_settings" as never) as any).select("capture_phrase,voice_capture_enabled").eq("seller_id", userId).maybeSingle()
      .then(({ data }: { data: { capture_phrase: string; voice_capture_enabled: boolean } | null }) => { if (alive && data) { setPhrase(data.capture_phrase); setVoiceOnState(data.voice_capture_enabled); } });
    return () => { alive = false; };
  }, [enabled, userId]);

  const persist = useCallback(async (next: { capture_phrase: string; voice_capture_enabled: boolean }) => {
    if (!userId) return false;
    const { error } = await (supabase.from("live_capture_settings" as never) as any).upsert({ seller_id: userId, ...next, updated_at: new Date().toISOString() });
    return !error;
  }, [userId]);

  /** Change the phrase at any time, including mid-show: only the listener's word list changes, the stream is untouched. */
  const savePhrase = useCallback(async (raw: string): Promise<string | null> => {
    const v = validateCapturePhrase(raw, o.reservedPhrases);
    if (!v.ok) return v.error;
    if (!(await persist({ capture_phrase: v.phrase, voice_capture_enabled: voiceOn }))) return "Couldn't save the phrase. Please try again.";
    setPhrase(v.phrase);
    return null;
  }, [o.reservedPhrases, persist, voiceOn]);
  const setVoiceOn = useCallback(async (on: boolean) => { setVoiceOnState(on); await persist({ capture_phrase: phrase, voice_capture_enabled: on }); }, [persist, phrase]);

  const takePhoto = useCallback(async (source: PhotoSource): Promise<boolean> => {
    if (!enabled) return false;
    const manual = source !== "auto_backup";
    if (external) { if (manual) toast.error(OBS_EVIDENCE_SHORT); return false; }
    const shot = await grabPhoto(videoRef.current);
    if (!shot) { if (manual) toast.error("The camera picture isn't ready yet. Try again in a moment."); return false; }
    if (shot.blank) { if (manual) toast.error("That picture looks blank. Check the camera and hold the item up again."); return false; }
    if (manual) { round.current.manual = { shot, source }; setHud((h) => ({ ...h, ready: source })); toast.success("Item photo taken"); }
    else { round.current.auto = shot; setHud((h) => ({ ...h, ready: h.ready ?? "auto_backup" })); }
    return true;
  }, [enabled, videoRef, external]);

  const attachToOrder = useCallback(async (orderId: string) => {
    if (!enabled || !orderId || seen.current.has(orderId)) return;
    seen.current.add(orderId);
    const r = round.current; round.current = {};
    const clipPromise = recorder.current?.cut(1500) ?? Promise.resolve(null);
    const photos: { shot: Shot; source: PhotoSource }[] = [];
    if (r.manual) photos.push(r.manual);
    if (r.auto) photos.push({ shot: r.auto, source: "auto_backup" });
    if (!photos.length) { const now = await grabPhoto(videoRef.current); if (now && !now.blank) photos.push({ shot: now, source: "auto_backup" }); }
    setHud({ ready: null, last: { orderId, photo: "working", photoSource: null, video: "working", note: null } });
    const patch = (p: Partial<NonNullable<EvidenceHud["last"]>>) => setHud((h) => (h.last?.orderId === orderId ? { ...h, last: { ...h.last, ...p } } : h));
    const fail = (kind: "photo" | "video", source: PhotoSource | "auto_clip", reason: string, final: boolean) =>
      reportFailure({ data: { orderId, kind, source, reason: reason.slice(0, 200), final } }).catch(() => undefined);

    // Photos: every one is stored, read back and tied to this order by the server before the green check shows.
    let verified: PhotoSource | null = null; let why = external ? "outside encoder (OBS): the camera does not pass through the show page" : "camera picture unavailable";
    for (const p of photos) {
      const up = await uploadEvidence({ orderId, kind: "photo", source: p.source, blob: p.shot.blob, capturedAt: p.shot.capturedAt });
      if (up.ok && up.status === "verified") verified = verified ?? p.source;
      else { why = up.ok ? "not verified" : up.reason; await fail("photo", p.source, why, false); }
    }
    if (verified) patch({ photo: "verified", photoSource: verified });
    else { await fail("photo", "auto_backup", why, true); patch({ photo: "failed", note: FAILURE_TEXT[why] ?? "No item photo could be saved for this sale. Staff have been told." }); }

    // Clip: must play locally, be stored, then play again from storage with matching bytes.
    const videoFail = async (reason: string) => { await fail("video", "auto_clip", reason, true); patch({ video: "failed" }); };
    const clip = await clipPromise;
    if (!clip) return videoFail(external ? "outside encoder (OBS): no camera feed to record on the show page" : "no camera recording was running");
    const local = await verifyPlayable(clip.blob);
    if (!local.ok) return videoFail(local.reason);
    const up = await uploadEvidence({ orderId, kind: "video", source: "auto_clip", blob: clip.blob, capturedAt: clip.capturedAt, durationMs: clip.durationMs, flags: local.flags });
    if (!up.ok) return videoFail(up.reason);
    const stored = await fetchEvidenceBlob(up.id);
    if (!stored) return videoFail("stored clip could not be read back");
    const replay = await verifyPlayable(stored);
    if (!replay.ok) return videoFail(`stored clip: ${replay.reason}`);
    const done = await confirmPlayback({ data: { evidenceId: up.id, sha256: await sha256OfBlob(stored), flags: replay.flags } }).catch(() => ({ ok: false as const, reason: "unavailable" }));
    if (!done.ok) return videoFail(done.reason ?? "playback check refused");
    patch({ video: "verified" });
  }, [enabled, videoRef, reportFailure, confirmPlayback, external]);

  /** A round that ended without a sale: its pictures must never be carried over to the next item's order. */
  const clearRound = useCallback(() => { round.current = {}; setHud((x) => ({ ...x, ready: null })); }, []);

  // F8 anywhere on the page, except while typing.
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F8" || e.repeat || isTypingTarget(e.target as Element | null) || isTypingTarget(document.activeElement)) return;
      e.preventDefault();
      void takePhoto("manual_f8");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled, takePhoto]);

  // Rolling camera recording, restarted if the camera feed changes.
  useEffect(() => {
    if (!enabled) return;
    const rec = new RollingClipRecorder(); recorder.current = rec;
    let trackId: string | null = null;
    const tick = () => {
      const s = cameraStreamOf(videoRef.current); const id = s?.getVideoTracks()[0]?.id ?? null;
      if (s && (id !== trackId || !rec.running)) { trackId = id; rec.start(s); }
      setRecording(rec.running);
    };
    tick(); const t = setInterval(tick, 2000);
    return () => { clearInterval(t); rec.stop(); recorder.current = null; setRecording(false); };
  }, [enabled, videoRef]);

  // Every new order from this show (auction win, instant win, offer) gets its own evidence.
  useEffect(() => {
    if (!enabled || !userId || !streamId) return;
    const ch = supabase.channel(`sale-evidence-${streamId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "orders", filter: `stream_id=eq.${streamId}` }, (p) => {
        const row = p.new as { id?: string; seller_id?: string };
        if (row.id && row.seller_id === userId) void attachToOrder(row.id);
      }).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [enabled, userId, streamId, attachToOrder]);

  const voiceCommands = useMemo(() => (enabled && voiceOn ? [{ phrase, cooldownMs: 2500, action: () => { void takePhoto("manual_voice"); } }] : []), [enabled, voiceOn, phrase, takePhoto]);
  return { phrase, voiceOn, setVoiceOn, savePhrase, takePhoto, attachToOrder, clearRound, hud, recording, voiceCommands };
}
