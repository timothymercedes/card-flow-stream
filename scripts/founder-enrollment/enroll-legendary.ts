// One-off, run once on Dec 16 2026 on the Owner's written instruction: enrolls the three approved Legendary Founders, in the
// stated order, each with a $1,000 monthly limit. Safe to rerun: an existing Founder is left untouched. Not imported by the app.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { personIdentity } from "@/lib/accountSecurity.server";
const db = supabaseAdmin as any;
const NAMES = ["MeekM", "TheOnePieceShop", "timmy013120"];
const owner = (await db.from("user_roles").select("user_id").eq("role", "owner").single()).data.user_id as string;
for (const name of NAMES) {
  const p = (await db.from("profiles").select("id").eq("username", name).single()).data;
  let id: { keys: string[]; linked: string[] };
  try { id = await personIdentity(p.id); } catch { console.log(name, "identity keys unavailable here"); process.exit(1); }
  const r = await db.rpc("founder_enroll", { _user: p.id, _keys: id.keys, _linked: id.linked, _classification: "legendary", _cap: 100_000, _agreement_version: null, _evidence: { via: "owner_directive" }, _approved_by: owner, _application: null, _at: new Date().toISOString() });
  if (r.error) { console.log(name, "error", r.error.message); process.exit(1); }
  if (r.data?.ok) await db.rpc("founder_log", { _actor: owner, _action: "owner_directive_legendary", _target: p.id, _details: { reason: "Owner's written instruction of Dec 16 2026: approved Legendary Founder, $1,000 monthly limit. Recorded through the build assistant.", founder_no: r.data.founder_no } });
  console.log(name, JSON.stringify({ ok: r.data?.ok, reason: r.data?.reason ?? null, no: r.data?.founder_no ?? null, keys: id.keys.length }));
}
