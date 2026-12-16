import { tx } from "@/lib/phase2Text";

// Every line below was checked against what the website's own code stores or loads (Dec 16 2026). When a cookie,
// stored setting or outside service is added or removed, update this list in the same change: this page must only
// say what the website really does.
const STORED: readonly [string, string][] = [
  ["Sign-in", "Keeps you signed in on this browser. It is kept in the browser's own storage for this website."],
  ["Device recognition (cookie “pb_did”)", "A random identifier kept for up to one year after you sign in, so a new or unfamiliar device can be noticed and your account protected. We keep only a scrambled form of it."],
  ["Early-access admission (cookie “pbl_beta_t”)", "Remembers that this browser was admitted with an invitation or access code during early access."],
  ["Your settings", "Language, layout, sound and similar choices, and unfinished drafts or uploads, are kept on this device so they are still there when you come back."],
];
const SERVICES: readonly [string, string][] = [
  ["Stripe", "Used when you pay, save a card or set up seller payouts."],
  ["Cloudflare", "Used for a security check on some forms and to deliver live and recorded video."],
  ["Google and Apple", "Used only if you choose to sign in with them."],
  ["GIPHY", "Used when you browse or view GIFs."],
];

/** What the website keeps in the visitor's browser. It lists facts only; there is no optional cookie to switch off. */
export function CookieDetails() {
  const list = (rows: readonly [string, string][]) => (
    <dl className="mt-3 divide-y divide-border">
      {rows.map(([name, detail]) => <div key={name} className="grid gap-1 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-4"><dt className="text-sm font-semibold">{tx(name)}</dt><dd className="text-sm text-muted-foreground">{tx(detail)}</dd></div>)}
    </dl>
  );
  const box = "rounded-xl border border-border bg-card p-4 sm:p-5";
  return (
    <div className="space-y-4" data-testid="cookie-details">
      <section className={box} aria-label={tx("What this website stores")}>
        <h2 className="text-base font-bold">{tx("What this website stores")}</h2>
        {list(STORED)}
      </section>
      <section className={box} aria-label={tx("Other services this website uses")}>
        <h2 className="text-base font-bold">{tx("Other services this website uses")}</h2>
        {list(SERVICES)}
        <p className="mt-3 text-xs text-muted-foreground">{tx("These services may keep their own cookies or data in your browser while you use them. Their own privacy notices explain what they keep.")}</p>
      </section>
      <section className={box} aria-label={tx("Advertising and visit statistics")}>
        <h2 className="text-base font-bold">{tx("Advertising and visit statistics")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{tx("This website does not load advertising scripts or advertising cookies.")}</p>
        <p className="mt-2 text-sm text-muted-foreground">{tx("Our hosting service records which pages are visited and what is clicked, so we can see how the website is used and fix problems.")}</p>
      </section>
      <section className={box} aria-label={tx("Your choices")}>
        <h2 className="text-base font-bold">{tx("Your choices")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{tx("Everything this website stores itself is needed for it to work, so there is nothing optional to switch off. You can clear cookies and website data in your browser settings at any time; you will be signed out and settings kept only on this device will be reset.")}</p>
      </section>
    </div>
  );
}
