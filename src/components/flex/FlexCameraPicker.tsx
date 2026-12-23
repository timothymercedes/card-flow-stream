import { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { sellerCameraName } from '@/lib/liveCompanion';
import { cameraHelp, cameraProblem } from '@/lib/liveCameraManager';
import { openCameraWithOptionalMic } from '@/lib/cameraOpen';

/** Same three-camera selection as Auction Live; this picker is mounted only on the Flex start page. */
export function FlexCameraPicker({ selected, onChange, disabled, onScanningChange }: {
  selected: string[]; onChange: (ids: string[]) => void; disabled: boolean; onScanningChange: (scanning: boolean) => void;
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const chosen = useRef(selected); chosen.current = selected;
  // When the browser already allows the camera, every connected camera is listed without a tap and the list follows
  // cameras being plugged in or removed. No camera is opened and no permission is asked for here.
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    const list = async () => {
      try {
        const status = await navigator.permissions?.query({ name: 'camera' as PermissionName });
        if (status?.state !== 'granted') return;
        const next = (await media.enumerateDevices()).filter(d => d.kind === 'videoinput' && d.deviceId);
        if (!alive.current) return;
        setDevices(next); setScanned(true);
        const kept = chosen.current.filter(id => next.some(d => d.deviceId === id));
        if (kept.length !== chosen.current.length) onChange(kept);
      } catch { /* the Scan button remains */ }
    };
    void list();
    media.addEventListener?.('devicechange', list);
    return () => media.removeEventListener?.('devicechange', list);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function scan() {
    setScanning(true); onScanningChange(true); setError(null);
    let probe: MediaStream | null = null;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable in this browser.');
      window.dispatchEvent(new CustomEvent('pb:release-cameras'));
      probe = (await openCameraWithOptionalMic(c => navigator.mediaDevices.getUserMedia(c), true, false)).stream;
      const next = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      if (!alive.current) return;
      setDevices(next); setScanned(true);
      onChange(selected.filter(id => next.some(d => d.deviceId === id)));
    } catch (e) {
      if (alive.current) {
        const help = cameraHelp(cameraProblem(e, { requestedDevice: false, embedded: window.self !== window.top }));
        setError([help.title, ...help.steps].join(' '));
      }
    } finally {
      probe?.getTracks().forEach(t => t.stop());
      if (alive.current) { setScanning(false); onScanningChange(false); }
    }
  }
  return <section aria-label="Flex camera sources" className="pb-panel mb-3 space-y-3 p-4">
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0"><p className="text-sm font-bold">Camera sources</p><p className="text-xs text-muted-foreground">Choose up to 3 cameras. Change cameras, Solo, Split, Grid and positioning in the live room.</p></div>
      <Button type="button" variant="outline" disabled={disabled || scanning} onClick={() => void scan()}><RefreshCw className={scanning ? 'animate-spin' : ''} />{scanning ? 'Scanning…' : 'Scan cameras'}</Button>
    </div>
    {devices.map((d, i) => <label key={d.deviceId || i} className="flex min-h-11 items-center gap-2 rounded-xl bg-muted p-3 text-sm">
      <input type="checkbox" checked={selected.includes(d.deviceId)} disabled={disabled || scanning || !d.deviceId || (!selected.includes(d.deviceId) && selected.length >= 3)} onChange={() => onChange(selected.includes(d.deviceId) ? selected.filter(id => id !== d.deviceId) : [...selected, d.deviceId].slice(0, 3))} />
      <Camera className="h-4 w-4 shrink-0" /><span className="min-w-0 break-words">{sellerCameraName(d.label, i + 1)}</span>
    </label>)}
    {devices.length > 1 && <p data-testid="flex-cameras-found" className="rounded-lg border border-primary/40 bg-primary/10 p-2 text-xs font-semibold">{devices.length} cameras found. Tick each camera you want in your Flex Live{selected.length === 0 ? '; with none ticked, only your default camera starts' : ''}. You can add the others later from Cameras in the room.</p>}
    <p className="text-xs text-muted-foreground">{scanned && devices.length === 0 ? 'No cameras found. Connect a camera and scan again.' : selected.length ? `${selected.length} selected. These cameras stay connected when you enter your Flex Live.` : 'No selection: Go Flex Live starts your default camera. Scan cameras to choose another.'} Fit keeps the whole picture; Fill is optional in camera controls.</p>
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
  </section>;
}
