import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { SellerAgreementGate } from "@/components/SellerAgreementGate";
import { SellerVerificationGate } from "@/components/SellerVerificationGate";
import { SellerReadyGate } from "@/components/listing-editor/SellerReadyGate";
import { ListingEditor } from "@/components/listing-editor/ListingEditor";

export const Route = createFileRoute("/listings/new")({
  component: NewListing,
  head: () => ({ meta: [{ title: "Create listing — PullBid Live" }, { name: "description", content: "List a product or collectible on the PullBid Live Marketplace." }, { name: "robots", content: "noindex" }] }),
});

function NewListing() {
  return (
    <SellerReadyGate returnTo="/listings/new">
      {({ userId, isSeller }) => (
        <SellerAgreementGate><SellerVerificationGate>
          <AppShell><ListingEditor mode="create" userId={userId} isSeller={isSeller} /></AppShell>
        </SellerVerificationGate></SellerAgreementGate>
      )}
    </SellerReadyGate>
  );
}
