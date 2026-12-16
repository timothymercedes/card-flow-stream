// One-off, run only after the Owner's approval of Dec 16 2026: records the accounts the Owner confirmed as internal, demonstration,
// test or official, then opens the Early Member Collection so existing members are numbered by registration date.
// Safe to rerun: exclusions are kept once, and an opened collection answers "already_open". Not imported by the app.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
const db = supabaseAdmin as any;
const LEFT_OUT: [string, string, string][] = [
  ["demo_alex_cards", "demo", "Sample account"], ["demo_pokestore", "demo", "Sample account"], ["demo_sportsvault", "demo", "Sample account"], ["demo_topdeck", "demo", "Sample account"],
  ["reviewer_buyer", "internal_test", "App review account"], ["reviewer_seller", "internal_test", "App review account"],
  ["signupcheck47b02575d6bb", "bot", "Automated sign-up check"], ["emailtest1794451248", "internal_test", "Owner confirmed as a test, Dec 16 2026"],
  ["pullbidlive", "official_account", "Official company account"],
];
const owner = (await db.from("user_roles").select("user_id").eq("role", "owner").single()).data.user_id as string;
for (const [username, reason, note] of LEFT_OUT) {
  const p = (await db.from("profiles").select("id").eq("username", username).maybeSingle()).data;
  if (!p) { console.log(username, "not found"); process.exit(1); }
  const r = await db.rpc("early_member_exclude", { _actor: owner, _user: p.id, _reason: reason, _note: note });
  if (r.error || r.data?.ok !== true) { console.log(username, "could not be left out", r.error?.message ?? r.data?.reason); process.exit(1); }
}
const opened = await db.rpc("early_member_open", { _actor: owner });
console.log("open:", JSON.stringify(opened.data ?? opened.error?.message));
const rows = (await db.from("early_members").select("member_no,tier,user_id").order("member_no")).data ?? [];
const names = new Map(((await db.from("profiles").select("id,username").in("id", rows.map((r: any) => r.user_id))).data ?? []).map((p: any) => [p.id, p.username]));
for (const r of rows) console.log(`#${r.member_no}`, r.tier, names.get(r.user_id));
