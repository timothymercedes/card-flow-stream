import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Camera, CheckCircle2, ExternalLink, Loader2, RotateCcw, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { submitSafetySelfieFn } from "@/lib/pickupCenter.functions";
import { tx } from "@/lib/phase2Text";
import { CAMERA_HOW_TO_ALLOW as HOW_TO_ALLOW, CAMERA_PROBLEM_TEXT as PROBLEM_TEXT, cameraErrorDetail, cameraProblem, confirmMissing, deviceKind, SELFIE_CONSTRAINTS, videoInputIds, type CameraProblem } from "@/lib/selfieCamera";

export type LiveCheckFrom = "orders" | "store" | "pickup_buyer" | "pickup_seller";
type Phase = "idle" | "starting" | "camera" | "saving" | "done";

/**
 * Safety selfie for this appointment, taken live with the front camera right on the order screen. There is no file
 * picker, so saved gallery photos can't be used. It is not another ID check: the one-time ID check stays as it is.
 * A refused or failed camera only shows instructions and Try again; the pickup's progress is never reset.
 */
export function LiveCheck({ orderId, onVerified }: { orderId: string; from?: LiveCheckFrom; onVerified: () => void }) {
  const submit = useServerFn(submitSafetySelfieFn);
  const [phase, setPhase] = useState<Phase>("idle");
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [device, setDevice] = useState<ReturnType<typeof deviceKind>>("desktop");
  const [embedded, setEmbedded] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; setReady(false); };
  useEffect(() => {
    setDevice(deviceKind(navigator.userAgent, navigator.maxTouchPoints ?? 0));
    try { setEmbedded(window.self !== window.top); } catch { setEmbedded(true); }
    return stop;
  }, []);

  // Attach the camera once the preview is on screen; autoPlay + playsInline + muted is what iPhone Safari needs.
  useEffect(() => {
    const v = video.current;
    if (phase !== "camera" || !v || !stream.current) return;
    v.srcObject = stream.current;
    v.play().catch(() => undefined);
  }, [phase]);

  async function openCamera() {
    if (phase === "starting") return; // one camera request at a time; a second tap must not compete with the first
    setError(null); setProblem(null); setDetail(null);
    if (!window.isSecureContext) { setProblem("insecure"); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setProblem(embedded ? "embedded" : "unsupported"); return; }
    setPhase("starting");
    stop();
    let lastError: unknown = null;
    const tryOpen = async (constraints: MediaStreamConstraints) => {
      try { stream.current = await navigator.mediaDevices.getUserMedia(constraints); return true; }
      catch (e) { lastError = e; return false; }
    };
    const retryable = () => { const p = cameraProblem(lastError, embedded); return p === "missing" || p === "failed"; };
    for (const constraints of SELFIE_CONSTRAINTS) {
      if (await tryOpen(constraints)) break;
      if (!retryable()) break; // permission/embedding problems won't be fixed by a looser request
    }
    // A camera the browser lists by itself is asked for directly, one at a time, before anything is reported.
    const listed = stream.current ? [] : await videoInputIds();
    if (!stream.current && retryable() && listed) {
      for (const id of listed.filter(Boolean)) {
        if (await tryOpen({ video: { deviceId: { exact: id } }, audio: false })) break;
        if (!retryable()) break;
      }
    }
    if (!stream.current) {
      const p = confirmMissing(cameraProblem(lastError, embedded), listed);
      const d = cameraErrorDetail(lastError);
      console.warn("[safety selfie] camera did not open", { problem: p, error: d, camerasListed: listed?.length ?? "unknown" });
      setPhase("idle"); setProblem(p); setDetail(d); return;
    }
    setPhase("camera");
  }

  async function capture() {
    const v = video.current;
    if (!v || !v.videoWidth) { setError("The camera isn't ready yet. Try again in a second."); return; }
    const c = document.createElement("canvas");
    const scale = Math.min(1, 960 / v.videoWidth);
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    const image = c.toDataURL("image/jpeg", 0.85);
    stop(); setPhase("saving");
    const r = await submit({ data: { orderId, image } }).catch(() => null);
    if (r?.ok) { setPhase("done"); onVerified(); return; }
    setPhase("idle"); setError(r && !r.ok ? r.error : "The selfie couldn't be saved. Please try again.");
  }

  if (phase === "done") return <p role="status" className="flex items-center gap-1 text-xs font-semibold text-primary"><CheckCircle2 className="h-4 w-4" />{tx("Safety selfie saved. Updating your pickup…")}</p>;
  return (
    <div className="space-y-2" data-testid="live-check">
      <p className="text-xs">{tx("Before the address is shown, each of you takes a quick safety selfie with your camera for this appointment. No ID upload is needed — your ID check is already done.")}</p>
      <p className="text-[11px] text-muted-foreground">{tx("Why: it's a private safety record for this meeting, used only if there's a safety report, fraud review or dispute. Only authorised PullBid Live safety staff can see it (every view is logged); the other person never can. It's deleted after 30 days unless an open case needs it.")}</p>
      {phase === "camera" && (
        <div className="overflow-hidden rounded-md border bg-black">
          <video ref={video} autoPlay playsInline muted onLoadedMetadata={() => setReady(true)} onPlaying={() => setReady(true)} className="mx-auto max-h-72 w-full -scale-x-100 object-contain" aria-label={tx("Camera preview")} />
        </div>
      )}
      {problem && (
        <div role="alert" className="space-y-2 rounded-md border border-destructive/40 p-2 text-xs" data-testid="camera-problem">
          <p className="flex items-start gap-1 font-semibold text-destructive"><ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{tx(PROBLEM_TEXT[problem])}</span></p>
          {(problem === "denied" || problem === "listed_unavailable") && <p>{tx(HOW_TO_ALLOW[device])}</p>}
          {problem === "embedded" && <p>{tx("Open this order in its own browser tab. Your pickup stays exactly where it is.")}</p>}
          <p className="text-muted-foreground">{tx("Your payment, appointment and progress are kept. Photos from your gallery can't be used.")}</p>
          {detail && <p className="font-mono text-[10px] text-muted-foreground" data-testid="camera-error-detail">{tx("Browser said")}: {detail}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void openCamera()}><RotateCcw className="mr-1 h-3.5 w-3.5" />{tx("Try again")}</Button>
            {(problem === "embedded" || (embedded && problem !== "missing")) && (
              <Button size="sm" variant="outline" asChild><a href={typeof window === "undefined" ? "#" : window.location.href} target="_blank" rel="noopener"><ExternalLink className="mr-1 h-3.5 w-3.5" />{tx("Open in its own tab")}</a></Button>
            )}
          </div>
        </div>
      )}
      {error && <p role="alert" className="flex items-start gap-1 text-xs text-destructive"><ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /><span>{tx(error)}</span></p>}
      {phase === "idle" && !problem && <Button size="sm" onClick={() => void openCamera()}><Camera className="mr-1 h-3.5 w-3.5" />{tx("Take safety selfie")}</Button>}
      {phase === "idle" && !problem && <p className="text-[11px] text-muted-foreground">{tx("Your browser will ask to use the camera — tap Allow. The front camera opens here on this screen.")}</p>}
      {phase === "starting" && <p role="status" className="flex items-center gap-1 text-xs"><Loader2 className="h-3.5 w-3.5 animate-spin" />{tx("Opening your front camera…")}</p>}
      {phase === "camera" && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={!ready} onClick={() => void capture()}>{tx("Take photo")}</Button>
          <Button size="sm" variant="outline" onClick={() => { stop(); setPhase("idle"); }}>{tx("Cancel")}</Button>
        </div>
      )}
      {phase === "saving" && <p role="status" className="flex items-center gap-1 text-xs"><Loader2 className="h-3.5 w-3.5 animate-spin" />{tx("Saving your selfie…")}</p>}
    </div>
  );
}
