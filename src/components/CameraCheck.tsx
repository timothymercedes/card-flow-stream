import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Mic } from "lucide-react";
import { Button } from "@/components/ui/button";
import { micHelpText, micProblem, openCameraWithOptionalMic } from "@/lib/cameraOpen";
import { cameraHelp, cameraProblem } from "@/lib/liveCameraManager";

/**
 * Optional pre-live camera + mic check. It lets go of the camera when it is stopped, when the page is left and as
 * soon as anything else on the page asks for the camera ("pb:release-cameras"), so going live never finds it held.
 */
export function CameraCheck() {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [level, setLevel] = useState(0);
  const [err, setErr] = useState<{ title: string; steps: string[] } | null>(null);
  const [micNote, setMicNote] = useState("");
  const [starting, setStarting] = useState(false);
  // An answer that arrives after Stop, or after the page moved on to the show, must not keep the camera.
  const wanted = useRef(false);
  // The tracks are stopped in the same instant the camera is asked for elsewhere, not after the next screen update.
  const held = useRef<MediaStream | null>(null);
  const letGo = () => { held.current?.getTracks().forEach((t) => t.stop()); held.current = null; };
  useEffect(() => () => stream?.getTracks().forEach((t) => t.stop()), [stream]);
  useEffect(() => {
    const release = () => { wanted.current = false; letGo(); setStream(null); setLevel(0); };
    window.addEventListener("pb:release-cameras", release);
    window.addEventListener("pagehide", release);
    return () => { wanted.current = false; window.removeEventListener("pb:release-cameras", release); window.removeEventListener("pagehide", release); };
  }, []);
  useEffect(() => {
    if (!stream) return;
    if (video.current) video.current.srcObject = stream;
    if (!stream.getAudioTracks().length) return;
    const ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 256;
    ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.frequencyBinCount); let raf = 0;
    const tick = () => { an.getByteFrequencyData(buf); setLevel(Math.min(100, (buf.reduce((a, b) => a + b, 0) / buf.length) * 1.6)); raf = requestAnimationFrame(tick); };
    tick();
    return () => { cancelAnimationFrame(raf); void ctx.close(); };
  }, [stream]);
  async function start() {
    setErr(null); setMicNote(""); setStarting(true); wanted.current = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser doesn't support camera access.");
      if (window.isSecureContext === false) throw new Error("Camera access requires HTTPS.");
      const opened = await openCameraWithOptionalMic((c) => navigator.mediaDevices.getUserMedia(c), { facingMode: "user" }, true);
      if (!wanted.current) { opened.stream.getTracks().forEach((t) => t.stop()); return; }
      held.current = opened.stream;
      setStream(opened.stream);
      if (opened.micError) setMicNote(micHelpText(micProblem(opened.micError)));
    } catch (e) {
      setErr(cameraHelp(cameraProblem(e, { requestedDevice: false, embedded: window.self !== window.top })));
    } finally { setStarting(false); }
  }
  function stop() { wanted.current = false; letGo(); setStream(null); setLevel(0); }
  return (
    <div className="space-y-2 rounded-2xl bg-card p-4" data-testid="camera-check">
      <div className="flex items-center justify-between gap-2">
        <div><p className="text-sm font-bold">Camera & mic check</p><p className="text-[11px] text-muted-foreground">See how you look and sound before going live.</p></div>
        {stream ? <Button size="sm" variant="outline" onClick={stop}><CameraOff />Stop</Button> : <Button size="sm" disabled={starting} onClick={() => void start()}><Camera />Test camera</Button>}
      </div>
      {stream && (
        <>
          <video ref={video} autoPlay muted playsInline className="aspect-video w-full -scale-x-100 rounded-xl bg-muted object-cover" />
          {stream.getAudioTracks().length > 0 && <div className="flex items-center gap-2 text-[11px] text-muted-foreground"><Mic className="h-3.5 w-3.5" /><div className="h-2 flex-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary transition-[width]" style={{ width: `${level}%` }} /></div>{level > 8 ? "Mic working" : "Say something…"}</div>}
        </>
      )}
      {micNote && <p role="alert" className="text-xs text-amber-600 dark:text-amber-400">{micNote}</p>}
      {err && <div role="alert" className="text-xs text-destructive"><p className="font-bold">{err.title}</p><ul className="mt-1 list-disc space-y-0.5 pl-4">{err.steps.map((s) => <li key={s}>{s}</li>)}</ul></div>}
    </div>
  );
}
