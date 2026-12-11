import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { PauseCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { getDeactivationStatusFn } from "@/lib/accountDeactivation.functions";
import { DEACTIVATION_TEXT } from "@/lib/accountDeactivation";
import { tx, useTxLanguage } from "@/lib/phase2Text";
import { deactivatedKey, deactivationKey, ReactivateForm } from "@/components/settings/DeactivateAccountSection";

const UNAVAILABLE = "pb.deactivation.unavailable";
/** The member's own row, read as the member. While the feature is not installed the answer is remembered for the
 *  tab, so pages do not ask again and again for something that is not there. */
async function readOwn(userId: string): Promise<boolean> {
  try { if (sessionStorage.getItem(UNAVAILABLE) === "1") return false; } catch { /* no storage */ }
  const { data, error } = await (supabase as any).from("account_deactivations").select("user_id").eq("user_id", userId).maybeSingle();
  if (error) { try { sessionStorage.setItem(UNAVAILABLE, "1"); } catch { /* no storage */ } return false; }
  return !!data;
}

/** A deactivated member who signs in sees only this: come back (after confirming it is them) or sign out. */
export function DeactivatedGate() {
  useTxLanguage();
  const { user, signOut } = useAuth();
  const userId = user?.id ?? "";
  const own = useQuery({ queryKey: deactivatedKey(userId), queryFn: () => readOwn(userId), enabled: !!userId, staleTime: Infinity, retry: false });
  const read = useServerFn(getDeactivationStatusFn);
  const status = useQuery({ queryKey: deactivationKey(userId), queryFn: () => read(), enabled: !!userId && own.data === true, staleTime: 0, retry: false });
  if (!userId || own.data !== true) return null;
  const s = status.data;
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="deactivated-title" className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-background p-4">
      <div className="pb-panel w-full max-w-md space-y-4 p-6">
        <div className="flex items-start gap-3"><PauseCircle className="mt-0.5 h-6 w-6 shrink-0 text-gold" aria-hidden="true" /><div><h1 id="deactivated-title" className="text-xl font-bold">{tx("Your account is deactivated")}</h1><p className="mt-1 text-sm text-muted-foreground">{tx("Your posts, Stories and items for sale are hidden. Your orders and records are kept.")}</p></div></div>
        {status.isPending && <p role="status" className="text-sm text-muted-foreground">{tx("Loading…")}</p>}
        {s?.installed && s.deactivated && <ReactivateForm userId={userId} confirm={s.confirm} />}
        {!status.isPending && !(s?.installed && s.deactivated) && <p role="alert" className="text-sm text-muted-foreground">{tx(DEACTIVATION_TEXT.failed)}</p>}
        <Button variant="outline" onClick={() => void signOut()}>{tx("Sign out")}</Button>
      </div>
    </div>
  );
}
