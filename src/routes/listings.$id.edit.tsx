import { useCallback, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { AppShell } from "@/components/AppShell";
import { EmptyPanel } from "@/components/PageKit";
import { Button } from "@/components/ui/button";
import { ListingEditor } from "@/components/listing-editor/ListingEditor";
import type { ListingRow } from "@/lib/listingEditor";

export const Route = createFileRoute("/listings/$id/edit")({
  component: EditListing,
  head: () => ({ meta: [{ title: "Edit listing — PullBid Live" }, { name: "robots", content: "noindex" }] }),
});

function EditListing() {
  const { id } = Route.useParams();
  const { user, profile } = useAuth();
  const [state, setState] = useState<{ listing: ListingRow | null; failed: boolean } | null>(null);
  // Only the seller's own Marketplace listing is ever loaded; the same id and its history, photos and activity are kept.
  const load = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase.from("listings").select("*").eq("id", id).eq("seller_id", user.id).eq("channel", "marketplace").maybeSingle();
    setState({ listing: (data as unknown as ListingRow | null) ?? null, failed: !!error });
  }, [id, user?.id]);
  useEffect(() => { setState(null); void load(); }, [load]);
  const back = <Button asChild variant="outline"><Link to="/my-listings">Back to My Listings</Link></Button>;
  if (!user) return <AppShell><div className="mx-auto max-w-md p-6"><EmptyPanel title="Sign in to edit your listing" actions={<Button asChild><Link to="/auth" search={{ returnTo: `/listings/${id}/edit` }}>Sign In</Link></Button>} /></div></AppShell>;
  if (!state) return <AppShell><p role="status" className="p-8 text-center text-sm text-muted-foreground">Loading your listing…</p></AppShell>;
  if (state.failed) return <AppShell><div className="mx-auto max-w-md p-6"><EmptyPanel role="alert" tone="error" title="Your listing couldn't be loaded" actions={<><Button onClick={() => void load()}>Try again</Button>{back}</>} /></div></AppShell>;
  if (!state.listing) return <AppShell><div className="mx-auto max-w-md p-6"><EmptyPanel title="Listing not found" actions={back}>It may have been removed, or it belongs to another account.</EmptyPanel></div></AppShell>;
  return <AppShell><ListingEditor key={state.listing.id} mode="edit" listing={state.listing} userId={user.id} isSeller={!!profile?.is_seller} onSaved={() => void load()} /></AppShell>;
}
