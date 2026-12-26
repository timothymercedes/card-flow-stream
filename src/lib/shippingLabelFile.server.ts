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
async function passOn(source: string, reference: string | null, id: string): Promise<ReleasedLabel> {
  const url = labelSourceUrl(source);
  if (!url) return { ok: false, status: 502, error: "This label is stored somewhere this site does not recognise, so it was not opened." };
  let response: Response;
  try { response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) }); }
  catch { return { ok: false, status: 502, error: "EasyPost did not send the label file. Nothing was bought. Please try again." }; }
  if (!response.ok) return { ok: false, status: 502, error: `EasyPost did not send the label file (${response.status}). Nothing was bought. Please try again.` };
  const bytes = await response.arrayBuffer();
  const kind = bytes.byteLength <= LABEL_MAX_BYTES ? labelFileKind(new Uint8Array(bytes.slice(0, 8))) : null;
  if (!kind) return { ok: false, status: 502, error: "The file EasyPost sent is not a label. Nothing was bought." };
  return { ok: true, bytes, type: kind.type, name: labelFileName(reference, id, kind.ext) };
}

export async function releaseSellerLabel(request: Request, orderId: string): Promise<ReleasedLabel> {
  if (!UUID.test(orderId)) return { ok: false, status: 404, error: "Label not found." };
  const userId = await callerId(request);
  if (!userId) return SIGN_IN;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { sellerLabelSource } = await import("./shippingProviders.server");
  const source = await sellerLabelSource(supabaseAdmin, userId, orderId);
  if (!source.ok) return { ok: false, status: source.missing ? 404 : 502, error: source.error };
  return passOn(source.url, source.orderNumber, orderId);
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
