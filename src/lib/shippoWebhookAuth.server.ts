// Who may post carrier updates: Shippo's documented HMAC header (Shippo-Auth-Signature: t=..,v1=.. over "{t}.{body}"),
// the older raw-body HMAC header this app accepted before, or Shippo's self-serve URL token. Fails closed with nothing configured.
import { createHmac, timingSafeEqual } from "crypto";

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function verifyShippoWebhook(input: {
  rawBody: string;
  authSignature: string | null; // Shippo-Auth-Signature
  legacySignature: string | null; // x-shippo-signature / shippo-signature
  urlToken: string | null; // ?token=
  secret: string | undefined; // SHIPPO_WEBHOOK_SECRET (HMAC key from Shippo)
  token: string | undefined; // SHIPPO_WEBHOOK_TOKEN (self-generated URL token)
}): boolean {
  const { rawBody, authSignature, legacySignature, urlToken, secret, token } = input;
  try {
    if (token && urlToken && same(urlToken, token)) return true;
    if (!secret) return false;
    if (authSignature) {
      const parts = authSignature.split(",").map((p) => { const i = p.indexOf("="); return i < 0 ? ["", ""] : [p.slice(0, i).trim(), p.slice(i + 1).trim()]; });
      const t = parts.find(([k]) => k === "t")?.[1];
      const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
      if (t && /^\d+$/.test(t)) {
        const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
        if (sigs.some((s) => same(s, expected))) return true;
      }
    }
    if (legacySignature) {
      const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
      if (same(legacySignature, expected)) return true;
    }
  } catch { return false; }
  return false;
}
