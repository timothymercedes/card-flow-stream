import { useQuery } from "@tanstack/react-query";
import { PackageCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { tx } from "@/lib/phase2Text";

/**
 * Items the member bought that are still on their way. They are already in the Vault, private, and cannot be
 * shared, listed, offered or traded until delivery is confirmed; the database enforces that, this only explains it.
 */
export function VaultIncoming({ userId }: { userId: string }) {
  const q = useQuery({
    queryKey: ["vault-incoming", userId], staleTime: 60_000, retry: false,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { count, error } = await (supabase as any).from("vault_acquisitions").select("id", { count: "exact", head: true }).eq("buyer_id", userId).eq("state", "awaiting_delivery");
      if (error) throw new Error("unavailable");
      return Number(count ?? 0);
    },
  });
  if (!q.data) return null;
  return (
    <p role="status" data-testid="vault-incoming" className="mb-3 flex items-start gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
      <PackageCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span>{tx(q.data === 1 ? "1 purchased item is on its way to you." : "{{count}} purchased items are on their way to you.", { count: q.data })} {tx("They are already in your Vault, private, and can be shared, listed or traded once delivery is confirmed.")}</span>
    </p>
  );
}
