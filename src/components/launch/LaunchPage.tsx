import { Link } from "@tanstack/react-router";
import { Gavel, Layers, Radio, Search, Smartphone, Sparkles, Store, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { departmentPhotography, departmentDisplayLabel } from "@/lib/departmentPhotography";
import { MARKET_DEPARTMENTS } from "@/lib/marketplaceDepartments";
import { LAUNCH_CHECKLIST, LAUNCH_COPY, STORE_LABELS, storeCtas, storeLinksActive, type LaunchCampaign } from "@/lib/launchCampaign";
import { tx } from "@/lib/phase2Text";
import { CREATIVE_SIZES, LaunchCreative, type CreativeFormat } from "./LaunchCreative";

const PILLAR_ICONS = [Radio, Gavel, Search, Sparkles, Users, Layers] as const;
const DIVISION_LINKS = ["/market", "/store", "/bazaar"] as const;

export function StoreButtons({ campaign }: { campaign: LaunchCampaign }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      {storeCtas(campaign).map((c) => {
        const inner = (
          <>
            <Smartphone className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span className="min-w-0 text-left leading-tight">
              <span className={`block text-[11px] font-bold uppercase tracking-wider ${c.href ? "text-primary" : "text-warning"}`}>{c.note}</span>
              <span className="block text-base font-extrabold">{c.label}</span>
            </span>
          </>
        );
        const cls = "flex min-h-14 items-center gap-3 rounded-xl border border-border bg-card px-5 py-2.5 text-card-foreground";
        return c.href
          ? <a key={c.store} href={c.href} target="_blank" rel="noopener noreferrer" className={`${cls} transition hover:border-primary`} data-store-cta={c.store}>{inner}</a>
          : <button key={c.store} type="button" disabled aria-disabled="true" aria-label={`${c.label} for ${STORE_LABELS[c.store].device}: coming soon, not available yet`} className={`${cls} cursor-not-allowed opacity-80`} data-store-cta={c.store}>{inner}</button>;
      })}
    </div>
  );
}

export function LaunchPage({ campaign, review }: { campaign: LaunchCampaign; review: boolean }) {
  const active = storeLinksActive(campaign);
  return (
    <div className="mx-auto w-full max-w-6xl px-4 pb-20">
      {review && (
        <div role="status" className="mt-4 rounded-xl border border-warning/50 bg-warning/10 px-4 py-3 text-sm">
          <strong className="text-warning">Draft — owner review only.</strong> This campaign is not visible on pullbidlive.com. Status: <strong>{campaign.status}</strong>. Store links: <strong>{active ? "on" : "off (Coming soon)"}</strong>.
        </div>
      )}

      <section className="grid items-center gap-8 py-10 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] md:py-16">
        <div className="min-w-0">
          <Badge variant="outline" className="border-primary/60 text-primary"><span className="mr-2 inline-block h-2 w-2 rounded-full bg-live" />{LAUNCH_COPY.eyebrow}</Badge>
          <h1 className="mt-4 text-4xl font-black leading-[1.05] tracking-tight sm:text-5xl">{LAUNCH_COPY.headline}</h1>
          <p className="mt-4 max-w-xl text-lg text-muted-foreground">{LAUNCH_COPY.sub}</p>
          <div className="mt-6"><StoreButtons campaign={campaign} /></div>
          {!active && <p className="mt-3 text-sm text-muted-foreground">Download buttons will switch on when both apps are approved and public.</p>}
          <Button asChild variant="link" className="mt-2 px-0"><Link to="/">{LAUNCH_COPY.webCta} →</Link></Button>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-3" aria-hidden="true">
          {MARKET_DEPARTMENTS.slice(0, 9).map((d, i) => (
            <div key={d.value} className="relative aspect-[4/5] overflow-hidden rounded-xl border border-border shadow-lg">
              <img src={departmentPhotography[d.value]} alt="" className="h-full w-full object-cover" {...(i < 3 ? { fetchPriority: "high" as const } : { loading: "lazy" as const })} />
              <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-background to-transparent px-2 pb-1.5 pt-6 text-[11px] font-bold leading-tight sm:text-xs">{departmentDisplayLabel(d)}</span>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="launch-pillars" className="py-8">
        <h2 id="launch-pillars" className="text-2xl font-extrabold">Everything PullBid Live, on your phone</h2>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {LAUNCH_COPY.pillars.map((p, i) => { const Icon = PILLAR_ICONS[i] ?? Sparkles; return (
            <div key={p.title} className="rounded-xl border border-border bg-card p-5">
              <Icon className="h-6 w-6 text-primary" aria-hidden="true" />
              <h3 className="mt-3 font-bold">{p.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{p.body}</p>
            </div>
          ); })}
        </div>
      </section>

      <section aria-labelledby="launch-divisions" className="py-8">
        <h2 id="launch-divisions" className="text-2xl font-extrabold">Three ways to shop</h2>
        <div className="mt-5 grid gap-3 md:grid-cols-3">
          {LAUNCH_COPY.divisions.map((d, i) => (
            <Link key={d.name} to={DIVISION_LINKS[i] ?? "/"} className="rounded-xl border border-border bg-card p-5 transition hover:border-primary">
              <Store className="h-6 w-6 text-primary" aria-hidden="true" />
              <h3 className="mt-3 text-lg font-extrabold">{d.name}</h3>
              <p className="text-xs font-bold uppercase tracking-wider text-primary">{d.tag}</p>
              <p className="mt-2 text-sm text-muted-foreground">{d.body}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="my-8 rounded-2xl border border-border bg-card p-6 text-center sm:p-10">
        <p className="text-sm font-bold uppercase tracking-widest text-primary">{tx(LAUNCH_COPY.tagline)}</p>
        <h2 className="mt-2 text-3xl font-black">{LAUNCH_COPY.eyebrow}</h2>
        <div className="mt-6 flex justify-center"><StoreButtons campaign={campaign} /></div>
      </section>

      {review && <ReviewKit campaign={campaign} />}
    </div>
  );
}

function ReviewKit({ campaign }: { campaign: LaunchCampaign }) {
  const e = LAUNCH_COPY.email;
  return (
    <div className="mt-12 border-t border-border pt-10">
      <h2 className="text-2xl font-extrabold">Campaign kit (owner review)</h2>
      <p className="mt-1 text-sm text-muted-foreground">Everything below is shown only in this draft review and never on the public page.</p>

      <h3 className="mt-8 text-lg font-bold">Creatives</h3>
      <div className="mt-4 grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Creative format="hero" campaign={campaign} />
        <Creative format="story" campaign={campaign} />
        <div className="max-w-md"><Creative format="square" campaign={campaign} /></div>
        <div className="space-y-3 text-sm">
          <p><strong>Square caption:</strong> {LAUNCH_COPY.social.square.caption}</p>
          <p><strong>Story caption:</strong> {LAUNCH_COPY.social.story.caption}</p>
        </div>
      </div>

      <h3 className="mt-10 text-lg font-bold">Email announcement</h3>
      <div className="mt-4 max-w-xl rounded-xl border border-border bg-card p-6 text-sm">
        <p className="text-muted-foreground">Subject: <strong className="text-foreground">{e.subject}</strong></p>
        <p className="text-muted-foreground">Preview text: {e.preheader}</p>
        <hr className="my-4 border-border" />
        <p className="text-xl font-extrabold">{e.heading}</p>
        <p className="mt-3">{e.intro}</p>
        <ul className="mt-3 list-disc space-y-1 pl-5">{e.bullets.map((b) => <li key={b}>{b}</li>)}</ul>
        <p className="mt-3">{e.closing}</p>
        <p className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 font-bold text-primary-foreground">{e.cta}</p>
        <p className="mt-4 text-xs text-muted-foreground">App Store — Coming soon · Google Play — Coming soon</p>
      </div>

      <h3 className="mt-10 text-lg font-bold">Launch checklist — iOS and Android</h3>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {LAUNCH_CHECKLIST.map((g) => (
          <div key={g.title} className="rounded-xl border border-border bg-card p-5">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <h4 className="min-w-0 font-bold">{g.title}</h4>
              <Badge variant="outline" className="shrink-0">{g.platform}</Badge>
            </div>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              {g.items.map((it) => <li key={it} className="grid grid-cols-[auto_minmax(0,1fr)] gap-2"><span aria-hidden="true" className="mt-0.5 h-4 w-4 rounded border border-border" /><span className="break-words">{it}</span></li>)}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function Creative({ format, campaign }: { format: CreativeFormat; campaign: LaunchCampaign }) {
  const s = CREATIVE_SIZES[format];
  return (
    <figure className="min-w-0">
      <div className="overflow-hidden rounded-xl border border-border"><LaunchCreative format={format} campaign={campaign} /></div>
      <figcaption className="mt-2 text-xs text-muted-foreground">{s.name} · {s.w}×{s.h}</figcaption>
    </figure>
  );
}
