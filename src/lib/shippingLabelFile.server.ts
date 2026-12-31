// Gives a seller the original label of their own order, byte for byte, through this site. The carrier's file address
// never reaches the browser, the caller is checked on every request, and nothing here can buy postage.
import { LABEL_MAX_BYTES, labelFileKind, labelFileName, labelSourceUrl } from "./shippingLabelFile";

export type ReleasedLabel = { ok: true; bytes: ArrayBuffer; type: string; name: string } | { ok: false; status: number; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGN_IN: ReleasedLabel = { ok: false, status: 401, error: "Sign in again to open this label." };

/** The signed-in member behind this request, or null. */
async function callerId(request: Request): Promise<string | null> {
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  const { createClient } = await import("@supabase/supabase-js");
  const caller = createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { persistSession: false, autoRefreshToken: false } });
  const verified = await caller.auth.getUser(token);
  return verified.error || !verified.data.user ? null : verified.data.user.id;
}

/** Fetches the label from a recognised carrier label store and passes it on unchanged. */
export async function passOn(source: string, reference: string | null, id: string): Promise<ReleasedLabel> {
  let url = labelSourceUrl(source);
  if (!url) return { ok: false, status: 502, error: "This label is stored somewhere this site does not recognise, so it was not opened." };
  const signal = AbortSignal.timeout(20_000);
  for (let redirects = 0; redirects <= 3; redirects++) {
    let response: Response;
    try { response = await fetch(url, { redirect: "manual", signal }); }
    catch (error) {
      const timeout = signal.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name));
      return { ok: false, status: 502, error: timeout
        ? "The label download timed out. Your existing postage was not changed or bought again. Please retry."
        : "Could not connect to the carrier's label store. Your existing postage was not changed or bought again. Please retry." };
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      let next: URL | null = null;
      try { next = location ? labelSourceUrl(new URL(location, url).href) : null; } catch { /* invalid redirect */ }
      if (!next || redirects === 3) return { ok: false, status: 502, error: "The carrier's label redirect could not be followed safely. Your existing postage was not changed. Please retry or contact support." };
      url = next;
      continue;
    }
    if (!response.ok) return { ok: false, status: 502, error: `The carrier's label store answered HTTP ${response.status}. Your existing postage was not changed or bought again. Please retry.` };
    let bytes: ArrayBuffer;
    try { bytes = await response.arrayBuffer(); }
    catch { return { ok: false, status: 502, error: "The label download was interrupted. Your existing postage was not changed. Please retry." }; }
    const kind = bytes.byteLength <= LABEL_MAX_BYTES ? labelFileKind(new Uint8Array(bytes.slice(0, 8))) : null;
    if (!kind) return { ok: false, status: 502, error: "The carrier returned an invalid label file. Your existing postage was not changed. Please retry." };
    return { ok: true, bytes, type: kind.type, name: labelFileName(reference, id, kind.ext) };
  }
  return { ok: false, status: 502, error: "The carrier redirected too many times. Your existing postage was not changed." };
}

export async function releaseSellerLabel(request: Request, orderId: string): Promise<ReleasedLabel> {
  if (!UUID.test(orderId)) return { ok: false, status: 404, error: "Label not found." };
  const userId = await callerId(request);
  if (!userId) return SIGN_IN;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { sellerLabelSource, closeLabelReprint, recordLabelOpened } = await import("./shippingProviders.server");
  const source = await sellerLabelSource(supabaseAdmin, userId, orderId);
  if (!source.ok) return { ok: false, status: source.forbidden ? 403 : source.missing ? 404 : 502, error: source.error };
  const file = await passOn(source.url, source.orderNumber, orderId);
  // A staff-authorized reprint is used up by the first file handed over.
  if (file.ok && source.reprintId && !await closeLabelReprint(supabaseAdmin, source.reprintId)) return { ok: false, status: 403, error: "This reprint authorization expired or was already used. Ask support for another authorization." };
  // Evidence for the "Print & Attach Label" step. A preview works on the real records and writes nothing.
  if (file.ok && !(await import("./paymentClients.server")).previewOnLiveRecords()) await recordLabelOpened(supabaseAdmin, orderId);
  return file;
}

/** A trader's own PB Trade label: only the label of the side the caller ships, never the other trader's. */
export async function releaseTradeLabel(request: Request, tradeId: string): Promise<ReleasedLabel> {
  if (!UUID.test(tradeId)) return { ok: false, status: 404, error: "Label not found." };
  const userId = await callerId(request);
  if (!userId) return SIGN_IN;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: trade, error } = await supabaseAdmin.from("trades").select("id,from_user,to_user,from_label_url,to_label_url").eq("id", tradeId).maybeSingle();
  if (error) return { ok: false, status: 502, error: "The trade could not be read right now. Nothing was bought. Please try again." };
  const url = !trade ? null : trade.from_user === userId ? trade.from_label_url : trade.to_user === userId ? trade.to_label_url : null;
  if (!url) return { ok: false, status: 404, error: "Label not found." };
  return passOn(url, `trade-${tradeId.slice(0, 8)}`, tradeId);
}
