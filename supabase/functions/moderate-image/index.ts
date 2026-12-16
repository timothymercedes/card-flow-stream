// Moderate an image (e.g. profile avatar) using Lovable AI vision.
// Returns { allowed: boolean, reason?: string, category?: string }.
import { verifyUser } from "../_shared/auth.ts";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SYSTEM = `You are a strict image safety moderator for a public marketplace's user profile pictures.
REJECT any image that contains: nudity, sexual content, gore, violence, hate symbols, illegal content,
self-harm, drugs, copyrighted/celebrity faces used to impersonate, harassment, or anything not suitable
for a general audience including minors. Avatars of real children are also REJECTED for safety.

ACCEPT: clear photos of an adult person, pets, scenery, abstract art, anime/cartoon characters,
trading cards, logos, and other safe-for-work imagery.

Return STRICT JSON: { "allowed": boolean, "category": string, "reason": string }
- "category" is a 1-3 word label like "selfie", "pet", "card", "nudity", "violence".
- "reason" is a short user-friendly sentence (only required when allowed=false).`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const auth = await verifyUser(req);
  if (!auth.ok) return new Response(JSON.stringify({ error: auth.error }), { status: auth.status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  try {
    const { image_url } = await req.json();
    if (!image_url || typeof image_url !== "string") {
      return new Response(JSON.stringify({ error: "Missing image_url" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Only the picture itself (inline image data) or a file in this app's own storage may be checked, so the
    // check can never be pointed at another website.
    const supaHost = new URL(Deno.env.get("SUPABASE_URL") ?? "https://invalid.local").host;
    const inline = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(image_url) && image_url.length <= 12_000_000;
    const ownStorage = (() => { try { const u = new URL(image_url); return u.protocol === "https:" && u.host === supaHost && u.pathname.startsWith("/storage/v1/object/"); } catch { return false; } })();
    if (!inline && !ownStorage) {
      return new Response(JSON.stringify({ error: "Unsupported image source" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const apiKey = Deno.env.get("LOVABLE_API_KEY");
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "AI not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: [
              { type: "text", text: "Moderate this profile picture and return strict JSON." },
              { type: "image_url", image_url: { url: image_url } },
            ],
          },
        ],
        response_format: { type: "json_object" },
      }),
    });

    if (!resp.ok) {
      const text = await resp.text();
      console.error("AI gateway error", resp.status, text);
      // Fail-open so the user isn't blocked by infrastructure problems.
      return new Response(JSON.stringify({ allowed: true, category: "unknown", reason: "moderation unavailable" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const data = await resp.json();
    const raw = data?.choices?.[0]?.message?.content || "{}";
    let parsed: any;
    try { parsed = JSON.parse(raw); } catch { parsed = { allowed: true, category: "unparsed" }; }
    return new Response(JSON.stringify({
      allowed: parsed.allowed !== false,
      category: parsed.category || "unknown",
      reason: parsed.reason || null,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("moderate-image error", e);
    // Fail-open on unexpected errors.
    return new Response(JSON.stringify({ allowed: true, category: "error", reason: String(e) }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
