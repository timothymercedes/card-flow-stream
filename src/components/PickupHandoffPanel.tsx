import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { HandHelping } from "lucide-react";
import { confirmPickupHandoffFn, getPickupHandoffsFn } from "@/lib/pickupHandoff.functions";
import { cleanPickupCode, pickupCodeProblem, type PickupInfo } from "@/lib/pickupHandoff";
import { memberErrorText, tx, useTxLanguage } from "@/lib/phase2Text";
import { CAMERA_HOW_TO_ALLOW, CAMERA_PROBLEM_TEXT, cameraErrorDetail, cameraProblem, confirmMissing, deviceKind, SCAN_CONSTRAINTS, videoInputIds, type CameraProblem } from "@/lib/selfieCamera";

/** Loads pickup details for the member's own orders. Empty until local pickup is switched on. */
export function usePickupHandoffs(orderIds: string[], refreshKey = 0): Record<string, PickupInfo> {
  const read = useServerFn(getPickupHandoffsFn);
  const [map, setMap] = useState<Record<string, PickupInfo>>({});
  const key = orderIds.join(",");
  useEffect(() => {
    let live = true;
    if (!key) { setMap({}); return; }
    read({ data: { orderIds: key.split(",").slice(0, 500) } })
      .then((rows) => { if (live) setMap(Object.fromEntries(rows.map((r) => [r.orderId, r]))); })
      .catch(() => { if (live) setMap({}); });
    return () => { live = false; };
  }, [key, refreshKey, read]);
  return map;
}

export function PickupHandoffPanel({ info, paid, onDone }: { info: PickupInfo | undefined; paid: boolean; onDone: () => void }) {
  useTxLanguage();
  const confirm = useServerFn(confirmPickupHandoffFn);
  const [typed, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  if (!info) return null;
  const box = "mt-2 rounded-lg border border-border bg-muted/40 p-3 text-[11px]";
  if (info.pickedUpAt) {
    return <div className={box}><p className="font-semibold text-emerald-400">✓ {tx("Picked up in person on {{date}}", { date: new Date(info.pickedUpAt).toLocaleDateString() })}</p></div>;
  }
  if (info.role === "buyer") {
    return (
      <div className={box}>
        <p className="flex items-center gap-1.5 font-semibold text-foreground"><HandHelping className="h-3.5 w-3.5" /> {tx("Local pickup")}</p>
        {info.code ? (
          <>
            <HandoverQr orderId={info.orderId} code={info.code} />
            <p className="mt-2 text-center font-mono text-2xl font-bold tracking-[0.4em] text-primary" aria-label={tx("Your pickup code")}>{info.code}</p>
            <p className="mt-2 text-muted-foreground">{tx("Show this code to the seller only when you have the item in your hands. Giving the code completes the order and releases your payment to the seller.")}</p>
          </>
        ) : (
          <p className="mt-1 text-muted-foreground">{tx("Your pickup code appears here once the order is paid.")}</p>
        )}
      </div>
    );
  }
  if (!paid) return <div className={box}><p className="text-muted-foreground">{tx("Local pickup — waiting for the buyer's payment.")}</p></div>;
  async function submit(override?: string) {
    const code = override ?? typed;
    const problem = pickupCodeProblem(code);
    if (problem) return toast.error(memberErrorText(problem));
    if (!info) return;
    setBusy(true);
    const r = await confirm({ data: { orderId: info.orderId, code } }).catch(() => ({ ok: false as const, unavailable: false as const, error: "Couldn't confirm the pickup. Please try again." }));
    setBusy(false);
    if (r.ok) { toast.success(tx(r.already ? "This pickup was already confirmed" : "Pickup confirmed")); setCode(""); onDone(); return; }
    toast.error(tx(r.unavailable ? "Local pickup isn't switched on yet." : r.error || "Couldn't confirm the pickup. Please try again."));
    setCode("");
  }
  return (
    <div className={box}>
      <p className="flex items-center gap-1.5 font-semibold text-foreground"><HandHelping className="h-3.5 w-3.5" /> {tx("Local pickup")}</p>
      <p className="mt-1 text-muted-foreground">{tx("Hand over the item, then ask the buyer for their 6-digit code. Entering it completes the order.")}</p>
      <QrScanner orderId={info.orderId} onCode={(c) => { setCode(c); void submit(c); }} />
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2">
        <input
          value={typed} onChange={(e) => setCode(cleanPickupCode(e.target.value))}
          inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder={tx("6-digit code")} aria-label={tx("Buyer's pickup code")}
          className="min-w-0 rounded-md border border-border bg-background px-3 py-2 text-center font-mono text-sm tracking-[0.3em]"
        />
        <button onClick={() => submit()} disabled={busy || typed.length !== 6} className="shrink-0 rounded-md bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
          {tx(busy ? "Checking…" : "Confirm pickup")}
        </button>
      </div>
    </div>
  );
}

/** Transaction handover QR (not the personal Safe Exit code). Generated on the device; nothing is sent elsewhere. */
const qrPayload = (orderId: string, code: string) => `PBPICKUP:${orderId}:${code}`;
function HandoverQr({ orderId, code }: { orderId: string; code: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void import("qrcode").then((Q) => Q.default.toDataURL(qrPayload(orderId, code), { width: 360, margin: 2, errorCorrectionLevel: "M" })).then((u) => { if (live) setSrc(u); }).catch(() => {});
    return () => { live = false; };
  }, [orderId, code]);
  return src ? <img src={src} alt={tx("Handover QR code for the seller to scan")} className="mx-auto mt-2 h-44 w-44 rounded-md bg-white p-1" /> : null;
}
function QrScanner({ orderId, onCode }: { orderId: string; onCode: (code: string) => void }) {
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (!on || !video.current) return;
    let stop: (() => void) | null = null, done = false;
    let embedded = false; try { embedded = window.self !== window.top; } catch { embedded = true; }
    void import("@zxing/browser").then(async ({ BrowserQRCodeReader }) => {
      const reader = new BrowserQRCodeReader();
      const onResult = (res: { getText(): string } | undefined) => {
        if (!res || done) return;
        const m = /^PBPICKUP:([0-9a-f-]{36}):(\d{6})$/i.exec(res.getText());
        if (!m) return;
        if (m[1] !== orderId) { toast.error(tx("That QR code belongs to a different order.")); return; }
        done = true; stop?.(); setOn(false); onCode(m[2] ?? "");
      };
      let lastError: unknown = null;
      for (const c of SCAN_CONSTRAINTS) {
        try { const controls = await reader.decodeFromConstraints(c, video.current!, onResult); stop = () => controls.stop(); return; }
        catch (e) { lastError = e; const p = cameraProblem(e, embedded); if (p !== "missing" && p !== "failed") break; }
      }
      throw lastError;
    }).catch(async (e: unknown) => {
      if (done) return;
      const base = !window.isSecureContext ? "insecure" : !navigator.mediaDevices?.getUserMedia ? (embedded ? "embedded" : "unsupported") : cameraProblem(e, embedded);
      const p = base === "missing" ? confirmMissing(base, await videoInputIds()) : base;
      console.warn("[handover scan] camera did not open", { problem: p, error: cameraErrorDetail(e) });
      if (done) return;
      setProblem(p); setOn(false);
    });
    return () => { done = true; stop?.(); };
  }, [on, orderId, onCode]);
  const device = typeof navigator === "undefined" ? "desktop" : deviceKind(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  return (
    <div className="mt-2">
      {problem && !on && (
        <div role="alert" className="mb-2 space-y-1 rounded-md border border-destructive/40 p-2 text-xs" data-testid="scan-camera-problem">
          <p className="font-semibold text-destructive">{tx(CAMERA_PROBLEM_TEXT[problem])}</p>
          {(problem === "denied" || problem === "listed_unavailable") && <p>{tx(CAMERA_HOW_TO_ALLOW[device])}</p>}
          {problem === "embedded" && <p>{tx("Open this order in its own browser tab. Your pickup stays exactly where it is.")}</p>}
          <p className="text-muted-foreground">{tx("You can also type the buyer's 6-digit code instead.")}</p>
        </div>
      )}
      {on ? <><video ref={video} className="w-full rounded-md bg-black" autoPlay muted playsInline /><button type="button" onClick={() => setOn(false)} className="mt-1 text-[11px] font-semibold underline">{tx("Stop scanning")}</button></>
        : <button type="button" onClick={() => { setProblem(null); setOn(true); }} className="rounded-md bg-primary px-3 py-2 text-xs font-bold text-primary-foreground">{tx(problem ? "Try again" : "Scan buyer's QR code")}</button>}
    </div>
  );
}
