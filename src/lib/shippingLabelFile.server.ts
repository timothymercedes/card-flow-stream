// Gives a seller the original label of their own order, byte for byte, through this site. The carrier's file address
// never reaches the browser, the caller is checked on every request, and nothing here can buy postage.
import { LABEL_MAX_BYTES, labelFileKind, labelFileName, labelSourceUrl } from "./shippingLabelFile";

export type ReleasedLabel = { ok: true; bytes: ArrayBuffer; type: string; name: string } | { ok: false; status: number; error: string };

export async function releaseSellerLabel(request: Request, orderId: string): Promise<ReleasedLabel> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)) return { ok: false, status: 404, error: "Label not found." };
  const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return { ok: false, status: 401, error: "Sign in again to open this label." };
  const { createClient } = await import("@supabase/supabase-js");
  const caller = createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, { auth: { persistSession: false, autoRefreshToken: false } });
  const verified = await caller.auth.getUser(token);
  if (verified.error || !verified.data.user) return { ok: false, status: 401, error: "Sign in again to open this label." };

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { sellerLabelSource } = await import("./shippingProviders.server");
  const source = await sellerLabelSource(supabaseAdmin, verified.data.user.id, orderId);
  if (!source.ok) return { ok: false, status: source.missing ? 404 : 502, error: source.error };
  const url = labelSourceUrl(source.url);
  if (!url) return { ok: false, status: 502, error: "This label is stored somewhere this site does not recognise, so it was not opened." };

  let response: Response;
  try { response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) }); }
  catch { return { ok: false, status: 502, error: "EasyPost did not send the label file. Nothing was bought. Please try again." }; }
  if (!response.ok) return { ok: false, status: 502, error: `EasyPost did not send the label file (${response.status}). Nothing was bought. Please try again.` };
  const bytes = await response.arrayBuffer();
  const kind = bytes.byteLength <= LABEL_MAX_BYTES ? labelFileKind(new Uint8Array(bytes.slice(0, 8))) : null;
  if (!kind) return { ok: false, status: 502, error: "The file EasyPost sent is not a label. Nothing was bought." };
  return { ok: true, bytes, type: kind.type, name: labelFileName(source.orderNumber, orderId, kind.ext) };
}
