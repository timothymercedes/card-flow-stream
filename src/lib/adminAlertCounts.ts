import { supabase } from "@/integrations/supabase/client";
import { recentRead } from "@/lib/recentRead";

type Count = { count: number | null };
const one = (index: number) => recentRead("admin-alert-core", 15_000, () => Promise.all([
  supabase.from("user_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
  supabase.from("disputes").select("id", { count: "exact", head: true }).in("status", ["open", "investigating"]),
  supabase.from("profiles").select("id", { count: "exact", head: true }).in("verification_status", ["pending", "reverify_required"]),
])).then((all) => all[index] as Count);

/** Open reports, open disputes and pending verifications: the top-bar badge and the staff banner share one read. */
export function coreAlertCounts(): [Promise<Count>, Promise<Count>, Promise<Count>] {
  return [one(0), one(1), one(2)];
}
