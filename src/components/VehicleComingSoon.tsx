import { Car, Lock } from 'lucide-react';
import { VEHICLE_COMING_SOON } from '@/lib/vehicleLock';
import { tx, useTxLanguage } from '@/lib/phase2Text';

/** Small black-and-gold "Coming Soon" badge for locked vehicle categories. */
export function ComingSoonBadge({ className = '' }: { className?: string }) {
  useTxLanguage();
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-[#d4af37]/60 bg-black px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#e8c860] ${className}`}><Lock aria-hidden="true" className="h-3 w-3" />{tx(VEHICLE_COMING_SOON.badge)}</span>;
}

/** The premium announcement shown wherever vehicles would appear while vehicle sales are locked. */
export function VehicleComingSoon({ categories, className = '' }: { categories?: readonly string[]; className?: string }) {
  useTxLanguage();
  return <section aria-label={tx(VEHICLE_COMING_SOON.title)} className={`relative overflow-hidden rounded-2xl border border-[#d4af37]/50 bg-linear-to-br from-black via-[#14110a] to-black p-5 text-white shadow-lg sm:p-7 ${className}`}>
    <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-[#d4af37]/15 blur-3xl" />
    <div className="relative grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4">
      <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#d4af37]/60 bg-black text-[#e8c860]"><Car className="h-6 w-6" /></span>
      <div className="min-w-0">
        <ComingSoonBadge />
        <h2 className="mt-2 text-xl font-black leading-tight tracking-tight text-[#f3dc8a] sm:text-2xl">{tx(VEHICLE_COMING_SOON.title)}</h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85">{tx(VEHICLE_COMING_SOON.body)}</p>
        <p className="mt-2 text-xs text-white/60">{tx(VEHICLE_COMING_SOON.parts)}</p>
        {categories && categories.length > 0 && <ul className="mt-4 flex flex-wrap gap-2" aria-label="Vehicle categories coming soon">
          {categories.map(c => <li key={c} className="inline-flex items-center gap-2 rounded-full border border-[#d4af37]/30 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/90">{c}<ComingSoonBadge /></li>)}
        </ul>}
      </div>
    </div>
  </section>;
}
