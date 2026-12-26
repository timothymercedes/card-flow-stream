// The original carrier label file, passed to the seller unchanged. Nothing here buys postage or alters the file.

const EASYPOST_FILES = /^easypost-files\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/;
// Labels bought before EasyPost became the only provider are still reprinted from where they were issued.
const EARLIER_LABEL_HOSTS = new Set(["deliver.goshippo.com", "shippo-delivery.s3.amazonaws.com", "shippo-delivery.s3.us-west-2.amazonaws.com", "shippo-delivery-east.s3.amazonaws.com"]);

/** The label's address when it is a carrier label store this app buys from; null for anything else, so the server never fetches an arbitrary address. */
export function labelSourceUrl(raw: string | null | undefined): URL | null {
  let url: URL;
  try { url = new URL(String(raw ?? "")); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
  const host = url.hostname.toLowerCase();
  if (EASYPOST_FILES.test(host) || host === "easypost.com" || host.endsWith(".easypost.com") || EARLIER_LABEL_HOSTS.has(host)) return url;
  return null;
}

export type LabelFileKind = { type: "application/pdf" | "image/png"; ext: "pdf" | "png" };
/** What the file really is, read from its first bytes. Only the two formats carriers issue labels in are passed on. */
export function labelFileKind(bytes: Uint8Array): LabelFileKind | null {
  const starts = (sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts([0x25, 0x50, 0x44, 0x46, 0x2d])) return { type: "application/pdf", ext: "pdf" };
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { type: "image/png", ext: "png" };
  return null;
}

/** A safe file name for the saved label, e.g. PullBidLive-label-PB-001083.pdf */
export function labelFileName(orderNumber: string | null | undefined, orderId: string, ext: string): string {
  const ref = String(orderNumber ?? "").replace(/[^A-Za-z0-9-]/g, "") || orderId.slice(0, 8);
  return `PullBidLive-label-${ref}.${ext}`;
}

export const LABEL_MAX_BYTES = 8 * 1024 * 1024;
