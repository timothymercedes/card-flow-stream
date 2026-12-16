/** Arrival is proved only when the entire reported uncertainty fits within 300 feet. Never subtract accuracy. */
export function locationProvesArrival(distanceFt: number, accuracyM: number, radiusFt = 300): boolean {
  return Number.isFinite(distanceFt) && Number.isFinite(accuracyM) && distanceFt >= 0 && accuracyM >= 0 && accuracyM <= 100
    && distanceFt + accuracyM / 0.3048 <= Math.min(radiusFt, 300);
}
export type PickupReading = { latitude: number; longitude: number; accuracyM: number; readingAt: string };
/** Sample progressively, retaining the best fresh reading. A timeout never invents coordinates or lowers proof requirements. */
export function samplePickupPosition(onSample: (reading: PickupReading) => void, geo: Geolocation | undefined = navigator.geolocation): Promise<PickupReading> {
  return new Promise((resolve, reject) => {
    if (!geo) { reject(new Error("Location isn't supported by this browser. Use a phone with location enabled.")); return; }
    let best: PickupReading | null = null;
    let watch: number | undefined;
    let ended = false;
    const finish = (error?: Error) => {
      if (ended) return; ended = true;
      clearTimeout(timer); if (watch !== undefined) geo.clearWatch(watch);
      if (error) reject(error); else if (best) resolve(best); else reject(new Error("No fresh location was available. Move outdoors and try again."));
    };
    const timer = setTimeout(() => finish(), 30_000);
    watch = geo.watchPosition((p) => {
      if (ended || !Number.isFinite(p.coords.accuracy) || p.coords.accuracy < 0 || Math.abs(Date.now()-p.timestamp)>60_000) return;
      const r = { latitude: p.coords.latitude, longitude: p.coords.longitude, accuracyM: p.coords.accuracy, readingAt: new Date(p.timestamp).toISOString() };
      if (!best || r.accuracyM < best.accuracyM) { best = r; onSample(r); }
      if (r.accuracyM <= 15) finish();
    }, (e) => {
      if (e.code === 1) finish(new Error("Location permission is denied. Allow precise location for PullBid Live in your browser and phone settings, then try again."));
      // Temporary unavailable/timeout fixes may improve during the sampling window.
    }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 });
    if (ended) geo.clearWatch(watch);
  });
}
