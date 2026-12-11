import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";

function Notice({ title, text, to, cta, search }: { title: string; text: string; to: "/auth" | "/profile" | "/payouts"; cta: string; search?: { returnTo: string } }) {
  return (
    <AppShell>
      <div className="pb-hero mx-auto my-10 w-[calc(100%-2rem)] max-w-md px-6 py-10 text-center">
        <h1 className="text-xl font-bold">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{text}</p>
        <Link to={to} {...(search ? { search } : {})} className="mt-6 inline-block rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground">{cta}</Link>
      </div>
    </AppShell>
  );
}

/**
 * The same four conditions the Sell page asks for before a member can list: signed in, approved seller,
 * payouts connected and a shop name. The database repeats the seller check on every listing.
 */
export function SellerReadyGate({ returnTo, children }: { returnTo: string; children: (ready: { userId: string; isSeller: boolean }) => ReactNode }) {
  const { user, profile, loading } = useAuth() as ReturnType<typeof useAuth> & { loading?: boolean };
  const [state, setState] = useState<{ status: string; shop: string | null; stripe: boolean } | null>(null);
  useEffect(() => {
    setState(null);
    if (!user) return;
    let live = true;
    void Promise.all([
      supabase.from("profiles").select("seller_status, shop_name").eq("id", user.id).maybeSingle(),
      supabase.from("stripe_accounts" as never).select("charges_enabled").eq("seller_id", user.id).maybeSingle(),
    ]).then(([p, s]) => { if (live) setState({ status: (p.data as any)?.seller_status || "none", shop: (p.data as any)?.shop_name ?? null, stripe: !!(s.data as any)?.charges_enabled }); });
    return () => { live = false; };
  }, [user?.id]);
  if (!user) return loading ? <AppShell><p role="status" className="p-8 text-center text-sm text-muted-foreground">Loading…</p></AppShell>
    : <Notice title="Sign in to sell" text="Sign in to create and manage your listings." to="/auth" search={{ returnTo }} cta="Sign In" />;
  if (!state) return <AppShell><p role="status" className="p-8 text-center text-sm text-muted-foreground">Loading…</p></AppShell>;
  if (state.status !== "approved") return <Notice title="Seller application required" text={state.status === "pending" ? "Your application is awaiting admin approval." : "Apply to sell from your profile (verified ID + mailing address required)."} to="/profile" cta="Go to Profile" />;
  if (!state.stripe) return <Notice title="Connect payouts to start selling" text="You need to connect your Stripe account to receive payments before you can list." to="/payouts" cta="Connect Stripe" />;
  if (state.shop === null) return <Notice title="Claim your shop name" text="Pick a unique shop name so buyers know who they're purchasing from. You can do this in your profile." to="/profile" cta="Go to Profile" />;
  return <>{children({ userId: user.id, isSeller: !!profile?.is_seller })}</>;
}
