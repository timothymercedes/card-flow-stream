import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getPbHubPublicStatus } from "@/lib/pbHubLaunch.functions";

/** Whether the Owner has opened PB Store (the company trading card store). Closed, or unknown, is false: its tab and sections stay off. */
export function usePbStoreOpen(): boolean {
  const read = useServerFn(getPbHubPublicStatus);
  const q = useQuery({ queryKey: ["pb-hub-public"], queryFn: () => read(), retry: false, staleTime: 60_000 });
  return q.data?.enabled === true;
}
