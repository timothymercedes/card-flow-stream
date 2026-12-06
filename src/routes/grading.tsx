import { createFileRoute, Link } from '@tanstack/react-router';
import { AppShell } from '@/components/AppShell';
import { CertificateVerification } from '@/components/CertificateVerification';
import { BadgeCheck as HeroIcon } from "lucide-react";
import { PageTitle } from "@/components/PageKit";
export const Route = createFileRoute('/grading')({
  head: () => ({ meta: [
    { title: 'Grading Verification — PullBid Live' },
    { name: 'description', content: 'Check PSA, CGC, Beckett and SGC card certificates on PullBid Live.' },
    { property: 'og:title', content: 'Grading Verification — PullBid Live' },
    { property: 'og:description', content: 'Check card grading certificates with confirmed provider records.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
  ] }),
  component: Grading,
});
function Grading() {
  return <AppShell><main className="mx-auto max-w-xl space-y-4 px-4 py-6"><div className="pb-hero p-4 sm:p-5"><PageTitle icon={HeroIcon} tone="primary" title={<>Grading Verification</>} subtitle={<>Check a graded card certificate.</>} /></div><CertificateVerification /><Link to="/vault" className="text-sm text-primary underline">Back to Vault</Link></main></AppShell>;
}