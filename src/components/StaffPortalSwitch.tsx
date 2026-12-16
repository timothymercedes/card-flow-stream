import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { STAFF_PORTAL_TITLE, staffTier } from "@/lib/staffPortal";

/** In the Seller Hub, staff who also sell get one tap back to their management portal. Nothing shows for other sellers or while the role loads. */
export function StaffPortalSwitch() {
  const { user } = useAuth();
  const q = useQuery({
    queryKey: ["staff-portal-switch", user?.id], enabled: !!user, staleTime: 5 * 60_000,
    queryFn: async () => { const { data } = await supabase.from("user_roles").select("role").eq("user_id", user!.id); return ((data ?? []) as { role: string }[]).map((r) => r.role); },
  });
  const tier = staffTier(q.data ?? []);
  if (!tier) return null;
  return <Link to="/admin" data-testid="seller-hub-to-portal" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-[11px] font-bold hover:border-primary hover:text-primary"><ShieldCheck className="h-3.5 w-3.5" aria-hidden />{STAFF_PORTAL_TITLE[tier]}</Link>;
}
