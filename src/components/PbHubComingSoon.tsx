import { Link } from '@tanstack/react-router';
import { ArrowRight, Sparkles } from 'lucide-react';
import { Button } from './ui/button';
/** One Coming Soon page for two separate divisions: PB Hub (its own tab) and PB Store (the company card store, until the Owner opens it). */
export function PbHubComingSoon({ division = "PB Hub" }: { division?: "PB Hub" | "PB Store" } = {}) {
  return <main className="mx-auto max-w-6xl px-4 py-10 sm:py-16"><section className="relative overflow-hidden rounded-3xl border border-gold/40 bg-background px-6 py-20 text-center shadow-2xl sm:px-16 sm:py-28" data-testid={division === "PB Hub" ? "pb-hub-coming-soon" : "pb-store-coming-soon"}>
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 hero-gold-glow" />
    <div className="relative mx-auto max-w-2xl"><Sparkles aria-hidden="true" className="mx-auto mb-8 size-9 text-gold" />
      <p className="text-xs font-bold tracking-[0.28em] text-gold">{division.toUpperCase()} — COMING SOON</p>
      <h1 className="mt-6 font-serif text-5xl leading-tight text-foreground sm:text-7xl">Something Big <br /><span className="text-gold">Is Coming.</span></h1>
      <div aria-hidden="true" className="mx-auto my-9 h-px w-24 bg-gold" />
      <p className="text-base leading-8 text-muted-foreground sm:text-lg">We're working behind the scenes to bring you an exciting new shopping experience, exclusive products and incredible opportunities.</p>
      <p className="mt-6 text-base leading-8 text-foreground">{division} is currently under construction. Stay tuned for our official grand opening!</p>
      <p className="mt-8 text-sm font-semibold text-gold">The future of PullBid Live is just getting started.</p>
      <Button asChild variant="outline" className="mt-10 rounded-full border-gold/40"><Link to="/market">Explore Marketplace<ArrowRight /></Link></Button>
    </div>
  </section></main>;
}
