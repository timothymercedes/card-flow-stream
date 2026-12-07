import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { getHoursDaily, getLifetimeHours } from "@/lib/staffTimesheet.functions";

/** Recorded hours per day for an inclusive range of Eastern days. "team" answers only for the Owner; the server decides. */
export function useStaffHours(scope: "mine" | "team", from: string, to: string, enabled = true) {
  const { user, loading } = useAuth();
  const load = useServerFn(getHoursDaily);
  return useQuery({
    queryKey: ["staff-hours", scope, user?.id, from, to], enabled: enabled && !!user && !loading && from <= to,
    queryFn: () => load({ data: { scope, from, to } }), staleTime: 30_000, refetchInterval: 120_000, retry: false, placeholderData: (prev) => prev,
  });
}

/** Lifetime recorded hours for one account: the caller's own, or (Owner only, decided by the server) a team member's. */
export function useLifetimeHours(staffId: string | null) {
  const { user, loading } = useAuth();
  const load = useServerFn(getLifetimeHours);
  return useQuery({
    queryKey: ["staff-lifetime", user?.id, staffId], enabled: !!user && !loading, staleTime: 30_000, refetchInterval: 120_000, retry: false,
    queryFn: () => load({ data: staffId ? { staffId } : {} }),
  });
}
