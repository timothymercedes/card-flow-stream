/**
 * Saving, sharing and printing files inside the phone apps.
 *
 * The app's web view cannot download a file or open one in a new tab the way a browser does, so a "Download" or
 * "Print" button there did nothing. Inside the app the file is written to the app's temporary folder and handed to
 * the phone's own share sheet, where the member picks Print, Save to files, or another app. On the website nothing
 * here runs and downloads behave as before.
 */
import { isNative, nativePluginAvailable } from "@/lib/capacitor";

export const NEEDS_APP_UPDATE = "Saving and printing files needs the newest version of the app. Until you update, open pullbidlive.com in your phone's browser to save or print this.";

export function safeFileName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._ -]+/g, "_").replace(/^\.+/, "").trim().slice(0, 80);
  return cleaned || "PullBidLive-file";
}

/** True for the addresses a download link points at when the file was made in the page itself. */
export function isInPageFile(href: string): boolean {
  return /^(blob:|data:)/i.test(href);
}

export function nativeFilesReady(): boolean {
  return nativePluginAvailable("Filesystem") && nativePluginAvailable("Share");
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export type NativeFileResult = "shared" | "needs-update" | "failed";

/** Hands a file to the phone's share sheet (Print, Save to files, ...). Only meaningful inside the app. */
export async function shareFileNatively(blob: Blob, name: string, title = "Save or print"): Promise<NativeFileResult> {
  if (!nativeFilesReady()) return "needs-update";
  try {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");
    const written = await Filesystem.writeFile({ path: `shared/${safeFileName(name)}`, data: await toBase64(blob), directory: Directory.Cache, recursive: true });
    try {
      await Share.share({ files: [written.uri], dialogTitle: title });
    } catch (e: any) {
      // Closing the sheet without choosing is the member's choice, not a failure.
      if (!/cancel/i.test(String(e?.message ?? ""))) throw e;
    }
    return "shared";
  } catch (e) {
    console.warn("[native-files] could not hand over the file", e);
    return "failed";
  }
}

let installed = false;
/**
 * Inside the app, every existing download link or button (reports, QR codes, calendar files, labels) goes through
 * the share sheet instead of a download the web view would silently drop.
 */
export function installNativeDownloads(notify: (message: string) => void): void {
  if (installed || !isNative() || typeof document === "undefined") return;
  installed = true;
  const handle = (anchor: HTMLAnchorElement): boolean => {
    if (!anchor.hasAttribute("download") || !isInPageFile(anchor.href)) return false;
    const name = anchor.getAttribute("download") || "PullBidLive-file";
    void fetch(anchor.href).then((r) => r.blob()).then((blob) => shareFileNatively(blob, name)).then((result) => {
      if (result === "needs-update") notify(NEEDS_APP_UPDATE);
      else if (result === "failed") notify("The file could not be saved. Please try again.");
    }).catch(() => notify("The file could not be saved. Please try again."));
    return true;
  };
  document.addEventListener("click", (event) => {
    const anchor = (event.target as Element | null)?.closest?.("a[download]") as HTMLAnchorElement | null;
    if (anchor && handle(anchor)) event.preventDefault();
  }, true);
  // Buttons that build a link and click it from code never reach the page, so the click itself is covered too.
  const original = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
    if (!this.isConnected && handle(this)) return;
    return original.call(this);
  };
}
