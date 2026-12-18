import { tx, useTxLanguage, memberErrorText } from "@/lib/phase2Text";
import { createFileRoute, Link, useHydrated } from '@tanstack/react-router';
import { Wallet } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PageTitle } from '@/components/PageKit';
import { SellerAgreementGate } from '@/components/SellerAgreementGate';
import { SellerVerificationGate } from '@/components/SellerVerificationGate';
import { UnifiedFinancialCenter } from '@/components/UnifiedFinancialCenter';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute('/payouts')({
  head: () => ({ meta: [
    { title: 'Sales & Wallet — PullBid Live' },
    { name: 'description', content: 'Review seller earnings, itemized fees, availability, withdrawal history, statements and bank settings in one PullBid Live financial dashboard.' },
    { property: 'og:title', content: 'Sales & Wallet — PullBid Live' },
    { property: 'og:description', content: 'Your unified seller financial dashboard on PullBid Live.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
  component: PayoutsPage,
});

function PayoutsPage() {
  useTxLanguage();
  const { user, loading } = useAuth();
  const hydrated = useHydrated();
  if (!hydrated) return <p role="status" lang="en" className="p-6 text-sm text-muted-foreground">Loading financial center…</p>;
  return <AppShell><SellerAgreementGate mode="notice"><SellerVerificationGate setupPage>
    <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:py-8">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3"><PageTitle icon={Wallet} tone="primary" title={<>{tx("Sales & Wallet")}</>} subtitle={<>{tx("Your unified seller financial center")}</>} /><Button variant="outline" asChild><Link to="/store">{tx("Back to Seller Hub")}</Link></Button></div>
      {!user && !loading ? <div className="pb-hero p-8 text-center"><h1 className="text-xl font-bold">{tx("Sign in to Sales & Wallet")}</h1><p className="mt-2 text-sm text-muted-foreground">{tx("Your balances and financial records are visible only to you.")}</p><Button className="mt-5" asChild><Link to="/auth" search={{ returnTo: '/payouts' }}>{tx("Sign in")}</Link></Button></div> : <UnifiedFinancialCenter />}
    </main>
  </SellerVerificationGate></SellerAgreementGate></AppShell>;
}
