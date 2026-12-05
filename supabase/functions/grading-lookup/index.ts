// Graded card cert lookup (PSA / CGC / BGS).
// Phase 1: returns `not_configured` until API keys are added.
// POST { grader: 'psa'|'cgc'|'bgs', cert_number: string, vault_card_id: uuid }
// A lookup only ever runs to register a certificate on a Vault card the caller owns.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { safeFetch } from "../_shared/cards/sources.ts";
import { certProblem, GRADING_LOOKUP_EVENT, isFreshOwnRecord, isVaultCardId, isGrader, lookupQuotaProblem, registerCertificate, type CertStore } from "./policy.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

interface GradingResult {
  grader: string;
  cert_number: string;
  grade: string | null;
  pop_data: Record<string, unknown>;
  slab_image_url: string | null;
  raw: unknown;
}

async function lookupPsa(cert: string): Promise<GradingResult | null> {
  const token = Deno.env.get("PSA_API_TOKEN");
  if (!token) return null;
  const res = await safeFetch("psa",
    `https://api.psacard.com/publicapi/cert/GetByCertNumber/${encodeURIComponent(cert)}`,
    { headers: { Authorization: `bearer ${token}` } },
  );
  if (!res) return null;
  try {
    const j = await res.json();
    const c = j?.PSACert ?? j;
    return {
      grader: "psa",
      cert_number: cert,
      grade: c?.CardGrade ?? c?.GradeDescription ?? null,
      pop_data: { total: c?.TotalPopulation, higher: c?.PopulationHigher },
      slab_image_url: null,
      raw: j,
    };
  } catch { return null; }
}

async function lookupCgc(cert: string): Promise<GradingResult | null> {
  const key = Deno.env.get("CGC_API_KEY");
  if (!key) return null;
  // Placeholder — CGC API is by partnership; wire when keys arrive.
  return null;
}

async function lookupBgs(cert: string): Promise<GradingResult | null> {
  // BGS does not currently expose a public API; placeholder.
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: req.headers.get("Authorization") || "" } },
      auth: { persistSession: false },
    });
    const { data: u } = await userClient.auth.getUser();
    if (!u?.user) return new Response(JSON.stringify({ error: "Sign in required" }), {
      status: 401, headers: { ...corsHeaders, "content-type": "application/json" },
    });

    const json = (payload: unknown, status = 200) => new Response(JSON.stringify(payload), {
      status, headers: { ...corsHeaders, "content-type": "application/json" },
    });
    const body = await req.json().catch(() => ({}));
    const grader = String(body?.grader || "").toLowerCase();
    const cert = String(body?.cert_number || "").trim();
    const vault_card_id = String(body?.vault_card_id || "");
    if (!isGrader(grader) || !cert) return json({ error: "grader (psa|cgc|bgs) and cert_number required" }, 400);
    const badCert = certProblem(grader, cert);
    if (badCert) return json({ error: badCert }, 400);
    // No free-standing lookups: the certificate must be for a Vault card of the caller's own.
    if (!isVaultCardId(vault_card_id)) return json({ error: "Choose the Vault card this certificate belongs to." }, 400);

    const configured = grader === "psa" ? !!Deno.env.get("PSA_API_TOKEN") : false;
    const notConfigured = () => json({
      ok: false,
      code: "not_configured",
      message: `${grader.toUpperCase()} lookup is not yet enabled. Add the API key to enable cert verification.`,
    });
    if (!configured) return notConfigured();

    const admin = createClient(SUPABASE_URL, SR, { auth: { persistSession: false } });
    const userId = u.user.id;

    // Ownership is settled before any paid lookup: the card must be the caller's, and a
    // certificate registered to someone else is refused without spending a lookup.
    {
      const { data: owned } = await admin.from("vault_cards").select("id").eq("id", vault_card_id).eq("user_id", userId).maybeSingle();
      if (!owned) return json({ error: "Card not found" }, 404);
      const { data: existing, error: existingError } = await admin.from("graded_cards").select("user_id, grade, pop_data, slab_image_url, verified_at").eq("grader", grader).eq("cert_number", cert).maybeSingle();
      if (existingError) return json({ error: "Certificate lookups are temporarily unavailable." }, 503);
      if (existing && existing.user_id !== userId) return json({ error: "This certificate is already registered to another collector." }, 409);
      // The caller's own recently checked certificate is answered from the saved record, with no paid lookup.
      if (existing && isFreshOwnRecord(existing.verified_at, Date.now())) {
        return json({ ok: true, grader, cert_number: cert, grade: existing.grade, pop_data: existing.pop_data ?? {}, slab_image_url: existing.slab_image_url, saved: true });
      }
    }

    // Per-member quota: record this attempt first, then count. Counting after the write means
    // simultaneous requests cannot slip past the limit, and a failed write refuses the lookup.
    const claim = await admin.from("audit_log").insert({ event_type: GRADING_LOOKUP_EVENT, actor_id: userId, metadata: { grader } });
    if (claim.error) return json({ error: "Certificate lookups are temporarily unavailable." }, 503);
    const since = (ms: number) => new Date(Date.now() - ms).toISOString();
    const countSince = (iso: string) => admin.from("audit_log").select("id", { count: "exact", head: true })
      .eq("event_type", GRADING_LOOKUP_EVENT).eq("actor_id", userId).gte("created_at", iso);
    const [hour, day] = await Promise.all([countSince(since(3600_000)), countSince(since(24 * 3600_000))]);
    const overQuota = lookupQuotaProblem({
      lastHour: hour.error ? Number.NaN : hour.count ?? Number.NaN,
      lastDay: day.error ? Number.NaN : day.count ?? Number.NaN,
    });
    if (overQuota) return json({ error: overQuota, code: "lookup_limit" }, 429);

    const result =
      grader === "psa" ? await lookupPsa(cert) :
      grader === "cgc" ? await lookupCgc(cert) :
      await lookupBgs(cert);
    if (!result) return notConfigured();

    {
      const store: CertStore = {
        ownerOf: async (g, c) => {
          const { data } = await admin.from("graded_cards").select("user_id").eq("grader", g).eq("cert_number", c).maybeSingle();
          return data?.user_id ?? null;
        },
        // Plain insert: the unique (grader, cert_number) rule decides the winner, never an overwrite.
        insert: async (row) => {
          const { error } = await admin.from("graded_cards").insert(row);
          return !error ? "inserted" : error.code === "23505" ? "conflict" : "error";
        },
        refreshOwn: async (owner, g, c, fields) => {
          const { data, error } = await admin.from("graded_cards").update(fields)
            .eq("grader", g).eq("cert_number", c).eq("user_id", owner).select("id");
          return error ? 0 : data?.length ?? 0;
        },
      };
      const outcome = await registerCertificate(store, {
        vault_card_id, user_id: userId, grader, cert_number: cert, grade: result.grade,
        pop_data: result.pop_data, slab_image_url: result.slab_image_url,
        verified_at: new Date().toISOString(), raw: result.raw,
      });
      if (outcome === "taken") return json({ error: "This certificate is already registered to another collector." }, 409);
      if (outcome === "failed") return json({ error: "The certificate could not be saved. Please try again." }, 500);
    }

    // Only the summary goes back to the browser; the grader's full record stays on the server.
    return json({ ok: true, grader, cert_number: cert, grade: result.grade, pop_data: result.pop_data, slab_image_url: result.slab_image_url });
  } catch (e) {
    console.error("grading-lookup", e);
    return new Response(JSON.stringify({ error: "Certificate lookup failed. Please try again." }), {
      status: 500, headers: { ...corsHeaders, "content-type": "application/json" },
    });
  }
});
