import { useOwnerSellerInspection, refuseSellerInspectionWrite } from "@/lib/ownerSellerPreview";
import { useTutorialMode } from "@/lib/tutorialMode";
import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { useEffect, useRef, useState } from "react";
import { Camera, X, ScanLine, CheckCircle2, AlertTriangle, Loader2, Flashlight, FlashlightOff, Aperture, SwitchCamera, ZoomIn, RefreshCw } from "lucide-react";
import { getSmartScanPreflight, matchSmartScan, reportSmartScanDiagnostics, verifySmartScan } from "@/lib/smartScan.functions";
import { useServerFn } from "@tanstack/react-start";
import {
  barcodeKind, captureProblem, clearEnough, describeDecode, looksLikeTracking, maskedTail, measureFrame, mosaicResidual, normalizeBarcode,
  REDACTION_MOSAIC_COLUMNS, SMART_SCAN_VERSION, type CaptureQuality, type RedactionRegion,
} from "@/lib/smartScan";
import { playSfx } from "@/lib/sfx";
import { haptic } from "@/lib/motion";
import { toast } from "sonner";
import { WholePackageCapture } from "./WholePackageCapture";
import type { DecodeMode, DecodeOutcome } from "@/lib/barcodeDecode";

type Decoder = "native" | "zxing";
type Saved = { id: string; reference: string; already?: boolean; orderIds?: string[] };
type Box = { x: number; y: number; width: number; height: number };
type Frame = { dataUrl: string; quality: Omit<CaptureQuality, "decoder" | "labelInFrame" | "source"> };
type Phase = "scanning" | "still" | "matching" | "saving";
type FrameDecoder = { kind: "worker" | "main"; run: (img: ImageData, modes: DecodeMode[] | "still") => Promise<DecodeOutcome>; stop: () => void };

const STAMP_HEIGHT = 92;

/** Evidence photo from a live camera source (video frame or camera still; never the gallery, never EXIF). */
function frameFrom(source: CanvasImageSource, sw: number, sh: number): Frame | null {
  if (sw < 640 && sh < 640) return null;
  const scale = Math.min(1, 1600 / Math.max(sw, sh));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const sample = document.createElement("canvas"); sample.width = 160; sample.height = 120;
  const sctx = sample.getContext("2d", { willReadFrequently: true });
  if (!sctx) return null;
  sctx.drawImage(canvas, 0, 0, 160, 120);
  const measured = measureFrame(sctx.getImageData(0, 0, 160, 120).data);
  const width = Math.max(canvas.width, 640), height = Math.max(canvas.height, 360);
  const clear = clearEnough({ clear: true, ...measured });
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.9), quality: { width, height, ...measured, clear } };
}

/** Off-main-thread decoder when the browser allows module workers; otherwise the same code on the page. */
async function createFrameDecoder(): Promise<FrameDecoder> {
  try {
    const worker = new Worker(new URL("../lib/barcodeWorker.ts", import.meta.url), { type: "module" });
    await new Promise<void>((resolve, reject) => {
      const t = window.setTimeout(() => reject(new Error("worker timeout")), 6000);
      worker.onmessage = (e: MessageEvent<{ ready?: boolean }>) => { if (e.data?.ready) { clearTimeout(t); resolve(); } };
      worker.onerror = () => { clearTimeout(t); reject(new Error("worker failed")); };
    });
    let seq = 0;
    const pending = new Map<number, (o: DecodeOutcome) => void>();
    worker.onmessage = (e: MessageEvent<DecodeOutcome & { id: number }>) => { pending.get(e.data.id)?.(e.data); pending.delete(e.data.id); };
    return {
      kind: "worker",
      run: (img, modes) => new Promise(resolve => {
        const id = ++seq; pending.set(id, resolve);
        worker.postMessage({ id, buffer: img.data.buffer, width: img.width, height: img.height, modes }, [img.data.buffer]);
      }),
      stop: () => worker.terminate(),
    };
  } catch {
    const lib = await import("@/lib/barcodeDecode");
    return { kind: "main", run: async (img, modes) => lib.decodeRgba(img.data, img.width, img.height, modes), stop: () => undefined };
  }
}

/**
 * Automatic buyer copy: the whole frame becomes a coarse mosaic (no label text, address or barcode can survive),
 * the barcode area is blacked out, and the PB Smart Scan stamp is added. The result is re-measured; any block
 * that still varies fails closed and nothing is saved.
 */
async function buyerDerivative(original: string, evidenceId: string, capturedAt: string, box: Box | null) {
  const image = new Image();
  image.src = original;
  await image.decode();
  const W = image.naturalWidth, H = image.naturalHeight;
  const block = Math.ceil(W / REDACTION_MOSAIC_COLUMNS);
  const small = document.createElement("canvas");
  small.width = Math.ceil(W / block); small.height = Math.ceil(H / block);
  const sctx = small.getContext("2d", { alpha: false });
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!sctx || !ctx) throw new Error("Privacy redaction is unavailable on this device. Nothing was saved.");
  sctx.imageSmoothingEnabled = true; sctx.imageSmoothingQuality = "high";
  sctx.drawImage(image, 0, 0, small.width, small.height);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, small.width * block, small.height * block);
  const regions: RedactionRegion[] = [{ x: 0, y: 0, width: 1, height: 1 }];
  if (box) {
    const snap = (v: number) => Math.floor(v / block) * block;
    const x0 = snap(Math.max(0, (box.x - box.width * 0.25) * W)), y0 = snap(Math.max(0, (box.y - box.height * 0.6) * H));
    const x1 = Math.min(W, snap((box.x + box.width * 1.25) * W) + block), y1 = Math.min(H, snap((box.y + box.height * 1.6) * H) + block);
    ctx.fillStyle = "rgb(12,12,12)"; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    regions.push({ x: x0 / W, y: y0 / H, width: Math.min(1 - x0 / W, (x1 - x0) / W), height: Math.min(1 - y0 / H, (y1 - y0) / H) });
  }
  const residualDetail = mosaicResidual(ctx.getImageData(0, 0, W, H).data, W, H, block, STAMP_HEIGHT + block);
  ctx.fillStyle = "#d7b65a"; ctx.fillRect(0, H - STAMP_HEIGHT, W, STAMP_HEIGHT);
  ctx.fillStyle = "#111111"; ctx.font = `bold ${Math.max(22, Math.round(W / 38))}px sans-serif`;
  ctx.fillText("PB SMART SCAN VERIFIED", 24, H - 54);
  ctx.font = `${Math.max(16, Math.round(W / 55))}px monospace`;
  ctx.fillText(`PBS-${evidenceId.replaceAll("-", "").slice(0, 12).toUpperCase()} · ${new Date(capturedAt).toISOString()}`, 24, H - 22);
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.85), regions, residualDetail };
}

const NATIVE_FORMATS = ["code_128", "code_39", "data_matrix", "qr_code", "pdf417"];
const NO_READ_HINT_MS = 8000;

type Diag = { frames: number; totalMs: number; reads: number; nonTracking: number; stills: number; lastFormat: string; lastLength: number; outcome: string };

/** One live camera session: read the actual shipping barcode, match it on the server, then auto-capture and save. */
export function PackageScanner({ open, onClose, onScanned, bulk = false, orderId = null, captureMode = "tracked" }: {
  open: boolean; onClose: () => void; onScanned?: (r: Saved) => void; bulk?: boolean;
  orderId?: string | null; captureMode?: "tracked" | "untracked";
}) {
  const inspection = useOwnerSellerInspection();
  useTxLanguage();
  const tutorial = useTutorialMode();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const decoderRef = useRef<FrameDecoder | null>(null);
  const timers = useRef<number[]>([]);
  const busyRef = useRef(false);
  const stableRef = useRef(new Map<string, { count: number; first: number }>());
  const refusedRef = useRef({ raw: "", at: 0 });
  const savedRawRef = useRef(new Set<string>());
  const lastReadAt = useRef(0);
  const diag = useRef<Diag>({ frames: 0, totalMs: 0, reads: 0, nonTracking: 0, stills: 0, lastFormat: "", lastLength: 0, outcome: "" });
  const lastReport = useRef(0);
  const [cameraIndex, setCameraIndex] = useState(0);
  const [cameras, setCameras] = useState<string[]>([]);
  const [cameraLabel, setCameraLabel] = useState("");
  const [cameraState, setCameraState] = useState<"starting" | "active" | "stopped">("starting");
  const [decoderName, setDecoderName] = useState("");
  const [resolution, setResolution] = useState("");
  const [lastRead, setLastRead] = useState("");
  const [matchState, setMatchState] = useState("Waiting for a shipping barcode");
  const [decoderIssue, setDecoderIssue] = useState("");
  const [cameraError, setCameraError] = useState("");
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [phase, setPhase] = useState<Phase>("scanning");
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);
  const [recent, setRecent] = useState<Saved[]>([]);
  const [packageEvidence, setPackageEvidence] = useState<Saved | null>(null);
  const [torch, setTorch] = useState(false);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [zoomRange, setZoomRange] = useState<{ min: number; max: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [serverVersion, setServerVersion] = useState("");
  const [account, setAccount] = useState<{ ready: boolean; reason: string | null } | null>(null);
  const [, setTick] = useState(0);
  const verify = useServerFn(verifySmartScan);
  const match = useServerFn(matchSmartScan);
  const preflight = useServerFn(getSmartScanPreflight);
  const report = useServerFn(reportSmartScanDiagnostics);

  // Read by diagnostics sent from long-lived camera callbacks, which would otherwise see the first render's values.
  const meta = useRef({ cameraLabel: "", resolution: "", decoderName: "", cameraError: "" });
  meta.current = { cameraLabel, resolution, decoderName, cameraError };

  function later(fn: () => void, ms: number) { timers.current.push(window.setTimeout(fn, ms)); }

  function sendDiagnostics(outcome: string, force = false) {
    if (inspection) return;
    diag.current.outcome = outcome;
    if (!force && Date.now() - lastReport.current < 20_000) return;
    lastReport.current = Date.now();
    const d = diag.current, m = meta.current;
    void report({ data: {
      orderId, clientVersion: SMART_SCAN_VERSION, userAgent: navigator.userAgent.slice(0, 300), camera: m.cameraLabel.slice(0, 120),
      resolution: m.resolution.slice(0, 40), decoder: m.decoderName.slice(0, 80), frames: d.frames, avgFrameMs: d.frames ? Math.round(d.totalMs / d.frames) : 0,
      reads: d.reads, lastFormat: d.lastFormat.slice(0, 60), lastLength: d.lastLength, stillAttempts: d.stills, outcome: outcome.slice(0, 200), cameraError: m.cameraError.slice(0, 200),
    } }).catch(() => undefined);
  }

  function resume(message = "") {
    busyRef.current = false; stableRef.current.clear(); lastReadAt.current = Date.now();
    setPhase("scanning"); setCapturedPreview(null); setError(message);
  }

  async function saveCapture(frame: Frame, raw: string | null, decoder: Decoder | "photo_only", box: Box | null, source: "live" | "still") {
    refuseSellerInspectionWrite(inspection);
    const evidenceId = crypto.randomUUID(), capturedAt = new Date().toISOString();
    setPhase("saving"); setCapturedPreview(frame.dataUrl);
    try {
      const buyer = await buyerDerivative(frame.dataUrl, evidenceId, capturedAt, box);
      const input = {
        evidenceId, orderId, code: raw, captureMode,
        original: frame.dataUrl, derivative: buyer.dataUrl,
        quality: { ...frame.quality, labelInFrame: true as const, decoder, source },
        redaction: { complete: true as const, regions: buyer.regions, stamped: true as const, locationMetadataStripped: true as const, method: "full_frame_mosaic" as const, residualDetail: buyer.residualDetail },
      };
      const problem = captureProblem(input); if (problem) throw new Error(problem);
      const result = await verify({ data: input }) as unknown as Saved;
      if (raw) savedRawRef.current.add(normalizeBarcode(raw));
      setRecent(r => [result, ...r].slice(0, 6));
      setMatchState(tx("Saved {{reference}}", { reference: result.reference }));
      sendDiagnostics(result.already ? "saved_duplicate" : `saved_${source}`, true);
      playSfx("sold"); haptic([20, 40, 20]);
      toast.success(result.already ? tx("{{reference}} was already saved — no duplicate evidence.", { reference: result.reference }) : tx("{{reference}} verified. Ready for carrier drop-off.", { reference: result.reference }));
      setPackageEvidence(result);
    } catch (reason) {
      haptic(80);
      const message = reason instanceof Error ? reason.message : "Saving failed. Nothing changed; aim at the barcode again to retry.";
      setMatchState(tx("Not saved: {{reason}}", { reason: memberErrorText(message) }));
      sendDiagnostics(`save_failed: ${message}`, true);
      resume(message);
    }
  }

  /** Server match first (no photo leaves the phone for a wrong label), then automatic capture and save. */
  async function matchAndSave(raw: string, decoder: Decoder, box: Box | null, frame: Frame, source: "live" | "still") {
    busyRef.current = true; setPhase("matching"); setError(""); setMatchState(tx("Matching {{tracking}}…", { tracking: maskedTail(raw) }));
    try {
      const res = await match({ data: { orderId, raw } });
      if (!res.ok) {
        refusedRef.current = { raw: normalizeBarcode(raw), at: Date.now() }; haptic(80);
        setMatchState(tx("Refused: {{reason}}", { reason: memberErrorText(res.reason) })); sendDiagnostics(`refused: ${res.reason}`, true);
        resume(res.reason); return;
      }
      setMatchState(tx("Matched {{tracking}} · saving", { tracking: maskedTail(raw) }));
      await saveCapture(frame, raw, decoder, box, source);
    } catch {
      setMatchState("Could not reach the server");
      resume("Could not reach PB Smart Scan to match this label. Check your connection; scanning continues.");
    }
  }

  function noteRead(raw: string, format: string) {
    diag.current.reads++; diag.current.lastFormat = `${format} ${barcodeKind(raw)}`.trim(); diag.current.lastLength = raw.length;
    lastReadAt.current = Date.now(); setHint("");
    setLastRead(`${format ? `${format} · ` : ""}${describeDecode(raw)}`);
  }

  function detected(raw: string, decoder: Decoder, box: Box | null, format: string) {
    if (busyRef.current || !raw) return;
    noteRead(raw, format);
    if (raw.length < 6 || !looksLikeTracking(raw)) {
      diag.current.nonTracking++;
      setHint("That code is not a tracking number. Aim at the long barcode under “TRACKING #”.");
      return;
    }
    const key = normalizeBarcode(raw);
    if (savedRawRef.current.has(key)) { setError("This label was already saved in this session. Aim at the next package."); return; }
    if (refusedRef.current.raw === key && Date.now() - refusedRef.current.at < 4000) return;
    // Two identical reads (any decoder, any preparation) within 4 s filter out a rare misread before the server is asked.
    const seen = stableRef.current, now = Date.now();
    for (const [k, v] of seen) if (now - v.first > 4000) seen.delete(k);
    const entry = seen.get(key) ?? { count: 0, first: now };
    entry.count++; seen.set(key, entry);
    if (entry.count < 2) { setMatchState(tx("Read {{tracking}} · confirming", { tracking: maskedTail(raw) })); return; }
    const video = videoRef.current;
    const frame = video && frameFrom(video, video.videoWidth, video.videoHeight);
    if (!frame) { setError("The camera image is too small. Close and reopen PB Smart Scan."); return; }
    if (!frame.quality.clear) { setError("Barcode read, but the photo is too dark or washed out. Turn on Flash or move to brighter, even light."); seen.delete(key); return; }
    void matchAndSave(raw, decoder, box, frame, "live");
  }

  useEffect(() => {
    if (!open || inspection) return;
    let cancelled = false;
    resume(); setCameraError(""); setLastRead(""); setDecoderIssue(""); setDecoderName(""); setHint(""); setCameraState("starting");
    setMatchState("Waiting for a shipping barcode");
    diag.current = { frames: 0, totalMs: 0, reads: 0, nonTracking: 0, stills: 0, lastFormat: "", lastLength: 0, outcome: "" };
    void preflight({ data: { orderId } }).then(r => { if (!cancelled) { setServerVersion(r.version); setAccount({ ready: r.ready, reason: r.reason }); } }).catch(() => undefined);
    const refresh = window.setInterval(() => {
      setTick(t => t + 1);
      const d = diag.current;
      if (!busyRef.current && d.frames > 5 && Date.now() - lastReadAt.current > NO_READ_HINT_MS) {
        setHint("No barcode read yet. Move back until BOTH ends of the barcode are inside the box (about 8–12 in / 20–30 cm), keep it level, turn on Flash if dim — or tap “Capture still”.");
      }
    }, 700);

    async function runZxing(video: HTMLVideoElement, alongsideNative: boolean) {
      const decoder = await createFrameDecoder();
      if (cancelled) { decoder.stop(); return; }
      decoderRef.current = decoder;
      const { ROTATING_MODES } = await import("@/lib/barcodeDecode");
      setDecoderName(n => [n, decoder.kind === "worker" ? tx("PB decoder (background)") : tx("PB decoder (page)")].filter(Boolean).join(" + "));
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) { setDecoderIssue("This browser cannot read camera frames."); return; }
      let tick = 0;
      const loop = async () => {
        if (cancelled) return;
        try {
          if (!busyRef.current && video.readyState >= 2 && video.videoWidth) {
            const scale = Math.min(1, 1920 / Math.max(video.videoWidth, video.videoHeight));
            const W = Math.round(video.videoWidth * scale), H = Math.round(video.videoHeight * scale);
            if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
            ctx.drawImage(video, 0, 0, W, H);
            const n = ROTATING_MODES.length, t = tick++;
            const modes: DecodeMode[] = ["raw", ROTATING_MODES[t % n]!, ROTATING_MODES[(t + 3) % n]!];
            const out = await decoder.run(ctx.getImageData(0, 0, W, H), modes);
            diag.current.frames++; diag.current.totalMs += out.ms;
            if (out.error) setDecoderIssue(tx("Decoder note: {{reason}}; still scanning.", { reason: String(out.error) }));
            if (out.hit && !cancelled) detected(out.hit.text, "zxing", out.hit.box, out.hit.format);
          }
        } catch { /* frame unavailable; try the next one */ }
        if (!cancelled) later(() => void loop(), alongsideNative ? 300 : 30);
      };
      void loop();
    }

    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Camera unavailable");
        const chosen = cameras[cameraIndex];
        const stream = await navigator.mediaDevices.getUserMedia({
          video: chosen ? { deviceId: { exact: chosen }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach(t => t.stop()); return; }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        setCameraLabel(track?.label ?? "");
        track?.addEventListener("ended", () => setCameraState("stopped"));
        const caps = (track?.getCapabilities?.() ?? {}) as Record<string, unknown>;
        setTorchAvailable("torch" in caps); setTorch(false);
        const z = caps["zoom"] as { min?: number; max?: number } | undefined;
        setZoomRange(z && typeof z.max === "number" && z.max > 1 ? { min: z.min ?? 1, max: z.max } : null); setZoom(1);
        if (Array.isArray(caps["focusMode"]) && (caps["focusMode"] as string[]).includes("continuous")) {
          await track?.applyConstraints({ advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet] }).catch(() => undefined);
        }
        if (!cameras.length) {
          const list = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === "videoinput");
          const back = list.filter(d => !/front|user|facetime/i.test(d.label));
          if (!cancelled && back.length > 1) setCameras(back.map(d => d.deviceId));
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream; await video.play();
        setResolution(`${video.videoWidth}×${video.videoHeight}`); setCameraState("active");
        lastReadAt.current = Date.now();
        if (captureMode === "untracked") return;
        const Native = (window as unknown as { BarcodeDetector?: any }).BarcodeDetector;
        const supported: string[] = Native?.getSupportedFormats ? await Native.getSupportedFormats().catch(() => []) : [];
        // The cross-browser decoder always runs; a device decoder, where present, runs alongside it.
        void runZxing(video, !!(Native && supported.includes("code_128")));
        if (Native && supported.includes("code_128")) {
          const detector = new Native({ formats: NATIVE_FORMATS.filter(f => supported.includes(f)) });
          setDecoderName(n => ["Device decoder", n].filter(Boolean).join(" + "));
          let failures = 0;
          const loop = async () => {
            if (cancelled) return;
            try {
              if (!busyRef.current && video.readyState >= 2) {
                const codes: Array<{ rawValue?: string; format?: string; boundingBox?: DOMRectReadOnly }> = await detector.detect(video);
                failures = 0;
                const ordered = [...(codes ?? [])].sort((a, b) => Number(looksLikeTracking(b.rawValue ?? "")) - Number(looksLikeTracking(a.rawValue ?? "")));
                for (const c of ordered) {
                  if (!c.rawValue || busyRef.current) continue;
                  const bb = c.boundingBox;
                  const box = bb && video.videoWidth ? { x: bb.x / video.videoWidth, y: bb.y / video.videoHeight, width: bb.width / video.videoWidth, height: bb.height / video.videoHeight } : null;
                  detected(String(c.rawValue), "native", box, (c.format ?? "").toUpperCase());
                }
              }
            } catch {
              if (++failures > 15) { setDecoderIssue("Device decoder stopped; the PB decoder continues."); return; }
            }
            if (!cancelled) later(() => void loop(), 120);
          };
          void loop();
        }
      } catch (reason) {
        if (cancelled) return;
        const name = reason instanceof Error ? reason.name : "";
        setCameraState("stopped");
        setCameraError(name === "NotAllowedError"
          ? "Camera permission was denied. On iPhone: Settings → Safari → Camera → Allow (or tap “aA” → Website Settings → Camera). On Android Chrome: tap the lock icon → Permissions → Camera → Allow. Then reopen PB Smart Scan."
          : name === "NotReadableError" ? "Another app is using the camera. Close it and reopen PB Smart Scan."
          : name === "OverconstrainedError" ? "That camera is unavailable. Close and reopen PB Smart Scan."
          : "The camera could not start. Use Safari on iPhone or Chrome on Android, allow camera access, then reopen PB Smart Scan. Gallery uploads and typed tracking cannot satisfy verification.");
      }
    })();
    return () => {
      cancelled = true;
      clearInterval(refresh);
      timers.current.forEach(t => clearTimeout(t)); timers.current = [];
      decoderRef.current?.stop(); decoderRef.current = null;
      streamRef.current?.getTracks().forEach(t => t.stop()); streamRef.current = null;
      busyRef.current = false;
      if (diag.current.frames || diag.current.stills || meta.current.cameraError) sendDiagnostics(diag.current.outcome || (diag.current.reads ? "closed_after_reads" : "closed_no_read"), true);
    };
    // The camera is intentionally continuous across successful bulk captures; switching camera restarts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, captureMode, cameraIndex, inspection]);

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torch;
    try { await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] }); setTorch(next); }
    catch { setError("This camera does not support flash control. Use brighter, even lighting."); }
  }

  async function cycleZoom() {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !zoomRange) return;
    const steps = [1, 1.5, 2, 3].filter(v => v >= zoomRange.min && v <= zoomRange.max);
    const next = steps[(steps.indexOf(zoom) + 1) % steps.length] ?? 1;
    try { await track.applyConstraints({ advanced: [{ zoom: next } as MediaTrackConstraintSet] }); setZoom(next); }
    catch { setError("This camera does not allow zoom here."); }
  }

  /** One tap: take a still from the live camera, decode the barcode in it, and save only if it matches this shipment. */
  async function captureStill() {
    refuseSellerInspectionWrite(inspection);
    const video = videoRef.current, decoder = decoderRef.current;
    if (busyRef.current || !video || !video.videoWidth) return;
    if (!decoder) { setError("The decoder is still starting. Try again in a moment."); return; }
    busyRef.current = true; setPhase("still"); setError(""); diag.current.stills++;
    try {
      let source: CanvasImageSource = video, sw = video.videoWidth, sh = video.videoHeight;
      const track = streamRef.current?.getVideoTracks()[0];
      const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto: () => Promise<Blob> } }).ImageCapture;
      if (IC && track) {
        try {
          const blob = await Promise.race([new IC(track).takePhoto(), new Promise<never>((_, r) => window.setTimeout(() => r(new Error("timeout")), 5000))]);
          const bitmap = await createImageBitmap(blob);
          source = bitmap; sw = bitmap.width; sh = bitmap.height;
        } catch { /* fall back to the current video frame */ }
      }
      const scale = Math.min(1, 2400 / Math.max(sw, sh));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      setCapturedPreview(canvas.toDataURL("image/jpeg", 0.7));
      const out = await decoder.run(ctx.getImageData(0, 0, canvas.width, canvas.height), "still");
      diag.current.totalMs += out.ms;
      const raw = out.hit?.text ?? "";
      if (!raw) {
        setMatchState("Still: no barcode found"); sendDiagnostics("still_no_read", true);
        resume("No barcode could be read in that still. Fit both ends of the tracking barcode inside the box, hold steady 8–12 in (20–30 cm) away, then tap Capture still again.");
        return;
      }
      noteRead(raw, out.hit?.format ?? "");
      if (!looksLikeTracking(raw)) { sendDiagnostics("still_non_tracking", true); resume("That still shows a code that is not a tracking number. Aim at the long barcode under “TRACKING #”."); return; }
      const frame = frameFrom(canvas, canvas.width, canvas.height);
      if (!frame?.quality.clear) { resume("Barcode read, but the photo is too dark or washed out. Turn on Flash and try again."); return; }
      await matchAndSave(raw, "zxing", out.hit?.box ?? null, frame, "still");
    } catch {
      resume("The still could not be taken. Scanning continues; try again.");
    }
  }

  function captureEnvelope() {
    refuseSellerInspectionWrite(inspection);
    if (busyRef.current) return;
    const v = videoRef.current;
    const frame = v && frameFrom(v, v.videoWidth, v.videoHeight);
    if (!frame?.quality.clear) { setError("Improve lighting and hold steady with the sealed envelope in view, then capture again."); return; }
    busyRef.current = true;
    void saveCapture(frame, null, "photo_only", null, "live");
  }

  if (!open) return null;
  const packageStep = packageEvidence ? <WholePackageCapture evidence={packageEvidence} source={() => videoRef.current} onDone={() => { const saved = packageEvidence; setPackageEvidence(null); onScanned?.(saved); if (bulk) resume("Saved. Aim at the next package's shipping barcode."); else onClose(); }} /> : null;
  const working = phase !== "scanning";
  const d = diag.current;
  const outdated = !!serverVersion && serverVersion !== SMART_SCAN_VERSION;
  const rows: Array<[string, string]> = [
    ["Version", `${SMART_SCAN_VERSION}${serverVersion ? (outdated ? ` · ${tx("OUTDATED, reload")}` : ` · ${tx("current")}`) : ""}`],
    ["Camera", inspection ? "Disabled for read-only inspection" : cameraError ? "error" : cameraState === "active" ? `${tx("active")} · ${resolution}${cameraLabel ? ` · ${cameraLabel.slice(0, 40)}` : ""}${zoom !== 1 ? ` · ${zoom}×` : ""}` : cameraState],
    ...(captureMode === "tracked" ? [
      ["Decoder", inspection ? "Disabled for read-only inspection" : decoderName ? `${tx("ready")} · ${decoderName}` : "starting…"],
      ["Frames", `${tx("{{count}} processed", { count: d.frames })}${d.frames ? ` · ${tx("{{ms}} ms each", { ms: Math.round(d.totalMs / d.frames) })}` : ""}`],
      ["Last read", lastRead || "none yet"],
      ["Match", matchState],
    ] as Array<[string, string]> : []),
    ...(account ? [["Account", account.ready ? "ready to prepare this shipment" : (account.reason ?? "not ready")]] as Array<[string, string]> : []),
    ...(decoderIssue ? [["Note", decoderIssue]] as Array<[string, string]> : []),
  ];
  return <><div style={tutorial ? { top: "3rem" } : undefined} className="fixed inset-0 z-[80] flex flex-col bg-background text-foreground" role="dialog" aria-modal="true" aria-label={tx("PB Smart Scan")}>
    <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
      <div className="min-w-0"><p className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-widest"><ScanLine className="h-4 w-4 shrink-0 text-primary" /> {tx("PB Smart Scan")} {bulk && <span className="rounded-full bg-primary/15 px-2 text-[9px] text-primary">{tx("Bulk")}</span>}</p><p className="mt-0.5 text-[10px] text-muted-foreground">{tx("Live camera · preparation evidence only")}</p></div>
      <button data-inspection-safe onClick={onClose} aria-label={tx("Close PB Smart Scan")} className="min-h-11 min-w-11 shrink-0 rounded-full bg-muted p-2"><X className="h-5 w-5" /></button>
    </header>
    {inspection && <p role="status" className="border-b border-primary/40 bg-card p-3 text-sm">Read-only scanner inspection. Camera, matching, automatic capture, diagnostic writes and saving are disabled. Review the existing package photographs in Shipping Center.</p>}
    {outdated && <div role="alert" className="flex items-center justify-between gap-2 bg-primary px-3 py-2 text-xs font-bold text-primary-foreground"><span className="min-w-0">{tx("This page is an older scanner version. Reload to get the latest fix.")}</span><button onClick={() => window.location.reload()} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md bg-background px-2 text-foreground"><RefreshCw className="h-3.5 w-3.5" /> {tx("Reload")}</button></div>}
    {account && !account.ready && <p role="alert" className="bg-destructive/15 px-3 py-2 text-xs font-semibold">{account.reason ?? "This account cannot prepare this shipment."}</p>}
    <div className="relative min-h-[38dvh] flex-1 overflow-hidden bg-muted">
      <video ref={videoRef} muted playsInline autoPlay className="h-full w-full object-contain bg-black" aria-label={tx("Live rear camera view")} />
      {!capturedPreview && !cameraError && <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-3"><div className="flex h-[30%] w-[96%] items-end justify-center rounded-2xl border-2 border-primary/80 p-2 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]"><span className="rounded bg-background/90 px-3 py-1 text-center text-[11px] font-semibold">{captureMode === "tracked" ? tx("Fit the WHOLE tracking barcode inside the box · both ends · 8–12 in (20–30 cm)") : tx("Show the sealed individual-card envelope")}</span></div></div>}
      {capturedPreview && <img src={capturedPreview} alt={tx("Captured shipping label")} className="absolute inset-0 h-full w-full object-contain bg-background/80" />}
      {working && <div className="absolute inset-x-0 top-3 flex justify-center"><span role="status" className="inline-flex items-center gap-2 rounded-full bg-background/95 px-3 py-1.5 text-xs font-bold"><Loader2 className="h-4 w-4 animate-spin text-primary" />{phase === "still" ? tx("Reading the barcode in the still…") : phase === "matching" ? tx("Barcode read · matching this shipment…") : tx("Matched · saving private evidence…")}</span></div>}
      {cameraError && <div className="absolute inset-0 flex items-center justify-center bg-background p-6 text-center"><div><Camera className="mx-auto mb-3 h-9 w-9 text-muted-foreground" /><p role="alert" className="text-sm font-semibold">{tx(cameraError)}</p></div></div>}
    </div>
    <footer className="max-h-[50dvh] space-y-2 overflow-y-auto border-t border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        {captureMode === "tracked" && <button disabled={!!inspection || !!cameraError || working || cameraState !== "active"} onClick={() => void captureStill()} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-extrabold text-primary-foreground disabled:opacity-40"><Aperture className="h-4 w-4" /> {tx("Capture still")}</button>}
        {captureMode === "untracked" && <button disabled={!!inspection || !!cameraError || working} onClick={captureEnvelope} className="min-h-11 flex-1 rounded-lg bg-primary px-3 text-xs font-extrabold text-primary-foreground disabled:opacity-40">{tx("Capture sealed envelope")}</button>}
        {torchAvailable && <button onClick={() => void toggleTorch()} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-muted px-3 text-xs font-bold">{torch ? <FlashlightOff className="h-4 w-4" /> : <Flashlight className="h-4 w-4" />}{tx(torch ? "Flash off" : "Flash")}</button>}
        {zoomRange && <button onClick={() => void cycleZoom()} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-muted px-3 text-xs font-bold"><ZoomIn className="h-4 w-4" />{zoom}×</button>}
        {cameras.length > 1 && <button onClick={() => setCameraIndex(i => (i + 1) % cameras.length)} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-muted px-3 text-xs font-bold"><SwitchCamera className="h-4 w-4" /> {tx("Switch camera")}</button>}
      </div>
      {error && <p role="status" className="rounded-lg bg-primary/10 p-2 text-xs text-foreground">{memberErrorText(error)}</p>}
      {hint && !error && !working && <p role="status" className="rounded-lg bg-muted p-2 text-xs text-foreground">{tx(hint)}</p>}
      {!cameraError && <p className="text-center text-[11px] text-muted-foreground">{captureMode === "tracked"
        ? tx("Saves automatically once the barcode matches this shipment · Capture still reads a live photo · no gallery upload or typed tracking")
        : tx("Live photo-only workflow · no invented barcode · no gallery upload")}</p>}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 rounded-lg bg-muted/60 p-2 font-mono text-[10px]" data-testid="smart-scan-diagnostics" aria-label={tx("Scanner status")}>
        {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{tx(k)}</dt><dd className="min-w-0 break-words">{tx(v)}</dd></div>)}
      </dl>
      {recent.length > 0 && <ul className="space-y-1 text-[11px]" aria-live="polite">{recent.map((r, i) => <li key={`${r.id}-${i}`} className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-primary" /><span>{tx("{{reference}} saved", { reference: r.reference })}{bulk ? ` · ${tx("camera ready for next package")}` : ""}</span></li>)}</ul>}
      <p className="flex items-start gap-1.5 text-[10px] text-muted-foreground"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" /> {tx("A saved scan proves preparation only—not package contents, carrier acceptance, delivery or payout eligibility. The buyer sees only a privacy-protected copy.")}</p>
    </footer>
  </div>{packageStep}</>;
}
