import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Progress = {
  delivered: number; required_delivered: number; fulfillment_rate: number; required_fulfillment: number;
  cancellation_rate: number; max_cancellation: number; open_disputes: number; suspended: boolean;
  eligible: boolean; active: boolean; admin_state: string;
};

export function TrustedSellerProgress() {
  const { data } = useQuery({
    queryKey: ["trusted-progress"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_trusted_progress");
      if (error) throw error;
      return data as unknown as Progress;
    },
  });
  if (!data) return null;
  const rows: [string, boolean][] = [
    [`Delivered orders: ${data.delivered} / ${data.required_delivered}`, data.delivered >= data.required_delivered],
    [`Fulfillment rate: ${data.fulfillment_rate}% (needs ${data.required_fulfillment}%+)`, data.fulfillment_rate >= data.required_fulfillment],
    [`Seller cancellations: ${data.cancellation_rate}% (max ${data.max_cancellation}%)`, data.cancellation_rate <= data.max_cancellation],
    [`Open disputes: ${data.open_disputes}`, data.open_disputes === 0],
    ["Account in good standing", !data.suspended],
  ];
  return (
    <section className="rounded-xl bg-card p-3 ring-1 ring-border">
      <h2 className="flex items-center gap-1.5 text-sm font-bold"><Star className="h-4 w-4 text-yellow-500" /> Trusted Seller</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {data.active ? "You've earned the Trusted Seller badge. Keep these up to keep it."
          : data.admin_state !== "none" ? `Your badge is ${data.admin_state} by PullBid Live staff.`
          : "Earned through performance only — verification or approval alone doesn't grant it."}
      </p>
      <ul className="mt-2 space-y-1 text-xs">
        {rows.map(([label, ok]) => (
          <li key={label} className="flex items-center gap-1.5">
            {ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" /> : <Circle className="h-3.5 w-3.5 text-muted-foreground" />} {label}
          </li>
        ))}
      </ul>
    </section>
  );
}
