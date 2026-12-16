import { decodeRgba, type DecodeMode } from "./barcodeDecode";

/** Runs PB Smart Scan decoding off the main thread so the camera preview and buttons stay responsive. */
type Job = { id: number; buffer: ArrayBuffer; width: number; height: number; modes: DecodeMode[] | "still" };
const scope = self as unknown as { onmessage: ((e: MessageEvent<Job>) => void) | null; postMessage: (m: unknown) => void };
scope.onmessage = (event) => {
  const { id, buffer, width, height, modes } = event.data;
  try {
    scope.postMessage({ id, ...decodeRgba(new Uint8ClampedArray(buffer), width, height, modes) });
  } catch (e) {
    scope.postMessage({ id, hit: null, tried: 0, ms: 0, error: e instanceof Error ? e.message : "worker error" });
  }
};
scope.postMessage({ id: 0, ready: true });
