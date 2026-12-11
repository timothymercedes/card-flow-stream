import { Link } from "@tanstack/react-router";
import { useEffect, useState, useCallback } from "react";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { memberRoles } from "@/lib/memberRoles";
import { useRealtimeChannel } from "@/lib/realtime";
import { forgetRecent, recentRead } from "@/lib/recentRead";

export function AdminAlertBadge() {
  const { user } = useAuth();
  const [show, setShow] = useState(false);
  const [count, setCount] = useState(0);

  const refresh = useCallback(async (fresh = true) => {
    if (fresh) forgetRecent("admin-alert-badge");
    // Opening another page redraws this badge; the counts read a moment ago are reused, live updates always re-read.
    const [{ count: r }, { count: d }, { count: v }] = await recentRead("admin-alert-badge", 15_000, () => Promise.all([
      supabase.from("user_reports").select("id", { count: "exact", head: true }).eq("status", "open"),
      supabase.from("disputes").select("id", { count: "exact", head: true }).in("status", ["open", "investigating"]),
      supabase.from("profiles").select("id", { count: "exact", head: true }).in("verification_status", ["pending", "reverify_required"]),
    ]));
    setCount((r || 0) + (d || 0) + (v || 0));
  }, []);

  useEffect(() => {
    if (!user) { setShow(false); return; }
    let cancelled = false;
    (async () => {
      const set = new Set(await memberRoles(user.id));
      const isStaff = set.has("admin") || set.has("owner") || set.has("moderator") || set.has("support");
      if (!isStaff || cancelled) return;
      setShow(true);
      refresh(false);
    })();
    return () => { cancelled = true; };
  }, [user?.id, refresh]);

  useRealtimeChannel({ name: "admin-alerts", enabled: show }, (ch) => ch
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "user_reports" } as any, () => refresh())
    .on("postgres_changes" as any, { event: "*", schema: "public", table: "disputes" } as any, () => refresh()));

  if (!show) return null;
  return (
    <Link to="/admin" title="Admin alerts" className="relative flex h-8 w-8 items-center justify-center rounded-full bg-muted">
      <ShieldAlert className="h-4 w-4 text-amber-500" />
      {count > 0 && (
        <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-live px-1 text-[9px] font-bold text-live-foreground">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
