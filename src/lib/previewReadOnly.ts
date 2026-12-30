/**
 * Preview is view-only (Owner rule, Dec 30 2026). Lovable's preview and local runs use the same database as the live
 * site, so a save, a post or a new account made there would be real. Until a preview has its own database, anything
 * that is not positively a read is refused there. The published site and separate test copies are never affected.
 * Pure rules shared by the server gate, the browser guard and the tests.
 */
import { connectEnvForHost } from "./connectStatus";
import { isProductionBackend } from "./paymentMode";

export const PREVIEW_READ_ONLY_MESSAGE = "This is the preview, which is view-only because it shows the live site's real records. Nothing was saved. Make real changes on pullbidlive.com, or use the separate test copy to try things out.";

/** True only for a preview or local run that works on the live site's records. A separate test copy answers false. */
export function previewIsViewOnly(development: boolean, hostname: string | null, backendUrl: string | undefined): boolean {
  if (!isProductionBackend(backendUrl)) return false;
  if (development) return true;
  if (!hostname) return false; // unknown address: the live site's own work is never stopped by doubt
  try { return connectEnvForHost(false, hostname) === "test"; } catch { return false; }
}

const ROLE = /^(admin|owner|seller|buyer|staff|my|member|host|viewer|public)(?=[A-Z])/;
const READS = /^(get|list|read|load|search|quote|estimate|preview|check|identify|count|find|fetch|lookup|is|has|can|verify|inspect|describe|suggest|export|download)(?![a-z])/;
const NOT_READS = /^(getOrCreate|getOrStart|checkout|checkIn|checkAnd|checkWithdrawal)/;
/** Reads and sign-in steps whose names do not start with a reading word. Kept short and reviewed by the test. */
const ALSO_ALLOWED = new Set([
  "signInWithIdentifier", "startPasskeyLogin", "finishPasskeyLogin", "signPublicBazaarMedia", "authorizePrivateFlexPlayback", "managementSearchFn",
  "mutualFindFn", "myTesterStatus", "exploreNearbyFn", "envelopeBundleMatesFn", "envelopePackageDefaultsFn", "adminEvidenceDetail", "askHelpAssistant",
]);
/** Whether a server action only reads. Anything unrecognised counts as a change and is refused in the preview. */
export function isReadAction(name: string | null | undefined): boolean {
  if (!name) return false;
  if (ALSO_ALLOWED.has(name)) return true;
  const bare = name.replace(ROLE, "");
  const word = bare ? bare.charAt(0).toLowerCase() + bare.slice(1) : "";
  return !NOT_READS.test(word) && READS.test(word);
}
const READ_RPC = /^(get_|list_|read_|search_|is_|has_|can_|my_|public_|admin_list_|perf_|chat_group_(inbox|member_limit|receipts)$|following_stores_(feed|list|unread)$|private_call_(history|overview|status)$|(live_show_free_boost_status|live_stream_viewer_counts|order_addresses|saved_auction_ending_alerts_due|security_actor_active|security_current_staff|store_layout_rating)$)/;
export const isReadRpc = (name: string) => READ_RPC.test(name);

/** The message when a browser request to the backend would change something; null when it only reads or signs in. */
export function previewWriteProblem(url: string, method: string, backendUrl: string | undefined): string | null {
  const m = method.toUpperCase();
  if (!backendUrl || m === "GET" || m === "HEAD" || m === "OPTIONS") return null;
  let path: string;
  try { const u = new URL(url), b = new URL(backendUrl); if (u.host !== b.host) return null; path = u.pathname; } catch { return null; }
  if (path.startsWith("/auth/v1/")) return path.startsWith("/auth/v1/signup") || path === "/auth/v1/user" ? PREVIEW_READ_ONLY_MESSAGE : null; // signing in is allowed; new accounts are real
  if (path.startsWith("/rest/v1/rpc/")) return isReadRpc(path.slice("/rest/v1/rpc/".length)) ? null : PREVIEW_READ_ONLY_MESSAGE;
  if (path.startsWith("/rest/v1/")) return PREVIEW_READ_ONLY_MESSAGE;
  if (path.startsWith("/storage/v1/")) return /^\/storage\/v1\/object\/(sign|list|info)\b/.test(path) ? null : PREVIEW_READ_ONLY_MESSAGE;
  if (path.startsWith("/functions/v1/")) return PREVIEW_READ_ONLY_MESSAGE;
  return null;
}

/** Browser only: refuses changes sent straight to the backend from a view-only preview. A safety net, not the security boundary (the database rules are). */
export function installPreviewWriteGuard(): void {
  if (typeof window === "undefined") return;
  const w = window as Window & { __pbPreviewGuard?: boolean };
  const backendUrl = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
  if (w.__pbPreviewGuard || !previewIsViewOnly(import.meta.env.DEV === true, window.location.hostname, backendUrl)) return;
  w.__pbPreviewGuard = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
    const problem = previewWriteProblem(url, method, backendUrl);
    if (!problem) return original(input, init);
    return Promise.resolve(new Response(JSON.stringify({ message: problem, code: "PREVIEW_READ_ONLY", error: problem, error_description: problem, msg: problem }), { status: 403, headers: { "content-type": "application/json" } }));
  };
}
/** Whether this browser tab is a view-only preview (for the notice). False on the server. */
export function browserPreviewIsViewOnly(): boolean {
  return typeof window !== "undefined" && previewIsViewOnly(import.meta.env.DEV === true, window.location.hostname, import.meta.env["VITE_SUPABASE_URL"] as string | undefined);
}
