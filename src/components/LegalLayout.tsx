import { AppShell } from "@/components/AppShell";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, ScrollText } from "lucide-react";
import { PageTitle } from "@/components/PageKit";
import { ReactNode } from "react";

const LEGAL_PAGES = [
  { to: "/legal/tos", label: "Terms of Service" },
  { to: "/legal/privacy", label: "Privacy Policy" },
  { to: "/legal/buyer-terms", label: "Buyer Terms" },
  { to: "/legal/seller-agreement", label: "Seller Agreement" },
  { to: "/legal/seller-host-agreement", label: "Seller & Live Host Agreement" },
  { to: "/legal/community-guidelines", label: "Community Guidelines" },
  { to: "/legal/important-notice", label: "Important Notice" },
  { to: "/legal/account-deletion", label: "Delete Your Account" },
] as const;

/** Reading layout for policies: a document list beside the text on wide screens, a scrolling row above it on phones. */
export function LegalLayout({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <AppShell>
    <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-4">
      <Link to="/profile" className="mb-3 inline-flex min-h-11 items-center gap-1 text-xs text-muted-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> Back
      </Link>
      <div className="pb-hero p-4 sm:p-6">
        <PageTitle icon={ScrollText} tone="highlight" title={title} subtitle={<>Last updated: {updated}</>} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <nav aria-label="Policies" className="min-w-0 lg:sticky lg:top-[calc(var(--app-header-h,5rem)_+_0.75rem)] lg:self-start">
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:block lg:space-y-1 lg:px-0 lg:pb-0">
            {LEGAL_PAGES.map((p) => <Link key={p.to} to={p.to} activeProps={{ "aria-current": "page", className: "border-primary text-primary" }} className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-border bg-card px-4 text-xs font-bold lg:flex lg:rounded-xl">{p.label}</Link>)}
          </div>
        </nav>
        <article className="pb-panel min-w-0 p-5 sm:p-8">
      <div className="prose prose-invert max-w-none space-y-4 text-sm leading-relaxed text-foreground/90 [&_h2]:mt-6 [&_h2]:text-base [&_h2]:font-bold [&_h2]:text-foreground [&_ul]:list-disc [&_ul]:pl-5 [&_li]:mt-1">
        {children}
      </div>
        </article>
      </div>
    </div>
    </AppShell>
  );
}
