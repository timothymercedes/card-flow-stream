import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/**
 * The seller's own orders that staff authorized one label reprint for (unused and not yet expired).
 * It carries no label address; the file is still handed over only by the server, which rechecks the authorization.
 */
export function useOpenLabelReprints(): Set<string> {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ["label-reprints", user?.id ?? null],
    enabled: !!user,
    refetchInterval: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = await (supabase as any).from("order_label_reprints").select("order_id").eq("seller_id", user!.id).is("used_at", null).gt("expires_at", new Date().toISOString()).limit(200);
      return r.error ? [] : ((r.data ?? []) as { order_id: string }[]).map((x) => x.order_id);
    },
  });
  return new Set(data ?? []);
}
