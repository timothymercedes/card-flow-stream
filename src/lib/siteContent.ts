// Company presentation of the public website: footer, company pages, announcement and contact details (pure, client-safe).
// The Owner edits a copy of this content in "Customize PullBid Live"; everything read from the account or the database
// goes through normalizeSiteContent first, so a missing, old or tampered record can never remove a legal or safety link.
import { BRAND_SLOGAN } from "./brandSlogan";

export type FooterLink = { key: string; label: string; to: string; show: boolean };
export type FooterColumn = { key: string; title: string; show: boolean; links: FooterLink[] };
export type SitePage = { title: string; summary: string; body: string };
export const SOCIAL_PLATFORMS = ["instagram", "tiktok", "facebook", "x", "youtube", "threads", "linkedin", "discord"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
export type SocialLink = { platform: SocialPlatform; url: string };
export type SiteContent = {
  brand: { description: string; slogan: string; tagline: string; logoUrl: string | null };
  announcement: { show: boolean; text: string; to: string };
  footer: { columns: FooterColumn[]; connectShow: boolean; connectTitle: string; connectText: string; copyright: string };
  contact: { supportEmail: string; privacyEmail: string };
  social: SocialLink[];
  pages: Record<string, SitePage>;
};

export const SOCIAL_LABEL: Record<SocialPlatform, string> = { instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", x: "X", youtube: "YouTube", threads: "Threads", linkedin: "LinkedIn", discord: "Discord" };
const SOCIAL_HOSTS: Record<SocialPlatform, readonly string[]> = {
  instagram: ["instagram.com"], tiktok: ["tiktok.com"], facebook: ["facebook.com", "fb.com"], x: ["x.com", "twitter.com"], youtube: ["youtube.com", "youtu.be"],
  threads: ["threads.net", "threads.com"], linkedin: ["linkedin.com"], discord: ["discord.gg", "discord.com"],
};

/** Links that must always be visible in the footer: legal agreements and the ways to get help or report a problem. */
export const REQUIRED_LINK_KEYS: readonly string[] = ["terms-of-service", "privacy-policy", "community-guidelines", "refund-policy", "contact-us", "safety-center", "report-a-problem"];
export const pagePath = (slug: string) => `/info/${slug}`;

type Seed = { slug: string; title: string; summary: string; body: string };
const p = (slug: string, title: string, summary: string, body: string): Seed => ({ slug, title, summary, body: body.trim() });

// Body text: a blank line starts a new paragraph, "- " a list item, "## " a small heading, "> " a highlighted line.
const COLUMNS: readonly { key: string; title: string; pages: readonly Seed[] }[] = [
  { key: "company", title: "Our Company", pages: [
    p("about-us", "About Us", "Why PullBid Live was created and who it is for.", `
PullBid Live was created with a vision to bring people, businesses and opportunities together through one powerful digital ecosystem.

We believe online shopping should be more than just a transaction. It should be an experience where people can discover, connect, interact and grow.

From our interactive marketplace and live auctions to community engagement and seller tools, PullBid Live is designed to empower individuals, entrepreneurs, collectors and businesses of all sizes.

Whether you’re here to shop, sell, create content or build meaningful connections, there’s a place for you at PullBid Live.`),
    p("our-mission", "Our Mission", "An accessible, innovative and connected marketplace where everyone can succeed.", `
Our mission is to create an accessible, innovative and connected digital marketplace where everyone has the opportunity to succeed.

We strive to empower entrepreneurs, support independent businesses, encourage creativity and provide a welcoming environment where communities can thrive.

We are committed to continuously improving our technology, strengthening trust and creating meaningful opportunities for our members.`),
    p("why-pullbid-live", "Why PullBid Live?", "Shopping, selling, live entertainment and community in one platform.", `
PullBid Live brings multiple experiences together in one platform.

- Discover products across different categories.
- Participate in interactive live auctions.
- Build and customize your own seller store.
- Connect with creators, buyers and sellers.
- Share content and engage with your community.
- Discover rewards and new opportunities.
- Access tools designed to support business growth.

We are building more than a marketplace. We are building a connected ecosystem where commerce, creativity and community come together.`),
    p("careers", "Careers", "Help us shape the future of social commerce.", `
Help us shape the future of social commerce.

At PullBid Live, we value innovation, creativity, integrity and individuals who are passionate about making a difference.

As our company grows, we look forward to welcoming talented individuals who share our vision.

Explore available opportunities when positions become available.`),
    p("partnerships", "Partnerships", "Working with businesses, brands, suppliers and creators.", `
Great opportunities begin with meaningful partnerships.

PullBid Live welcomes collaboration with businesses, brands, distributors, suppliers, creators, entrepreneurs and organizations that share our commitment to innovation and growth.

Interested in working with us? Submit a partnership inquiry through our official contact page.`),
  ] },
  { key: "explore", title: "Explore", pages: [
    p("marketplace", "Marketplace", "Buy, sell and explore products across multiple categories.", `
Discover a dynamic marketplace where members can buy, sell and explore products across multiple categories.

Shop available listings, make offers or participate in auctions. Discover independent sellers and find products that match your interests.

> Your next great discovery starts here.`),
    p("live-auctions", "Live Auctions", "Shop in real time through interactive live shows.", `
Experience shopping in real time.

Connect directly with sellers, explore products, participate in live bidding and discover exciting opportunities through interactive live shows.

> Watch. Bid. Connect. Win.`),
    p("pb-bazaar", "PB Bazaar", "Our retail shopping destination.", `
Discover a world of possibilities through PB Bazaar, our retail shopping destination.

Explore products across categories including electronics, fashion, home essentials, beauty, automotive accessories, toys and more.

Find everyday essentials and exciting discoveries in one convenient shopping experience.`),
    p("community", "Community", "Share, follow, explore Reels and Stories, and connect.", `
More than shopping — it’s about connection.

Share your experiences, discover creators, post updates, explore Reels and Stories, follow your favorite members and engage with people who share your interests.

Express yourself, build connections and become part of the PullBid Live community.`),
    p("pb-hub", "PB Hub — Coming Soon", "PB Hub is under development. Stay tuned for the grand opening.", `
Something exciting is on the way.

PB Hub is currently under development as part of the next chapter of PullBid Live.

We’re working behind the scenes to introduce new shopping experiences, exclusive products and exciting opportunities.

Stay tuned for our official grand opening.

> The future of PullBid Live is just getting started.`),
  ] },
  { key: "buy-sell", title: "Buy & Sell", pages: [
    p("become-a-seller", "Become a Seller", "Turn your passion into opportunity.", `
Turn your passion into opportunity.

Whether you’re an independent seller, collector, entrepreneur or established business, PullBid Live provides tools to help you reach customers and grow your presence.

Create listings, customize your store, connect with buyers and participate in live selling.

Apply to become an approved seller and start building your business.`),
    p("seller-fees", "Seller Fees", "Clear and transparent pricing for sellers.", `
We believe sellers should have access to clear and transparent pricing.

PullBid Live offers seller programs, commission structures and promotional opportunities designed to support businesses at different stages of growth.

Review your current seller fee schedule, applicable processing fees and promotional eligibility before completing transactions.`),
    p("buyer-protection", "Buyer Protection", "Transaction support, order tracking and dispute resolution.", `
Shop with greater confidence.

PullBid Live provides transaction support, order tracking and dispute resolution tools designed to help protect eligible purchases.

If an issue occurs, members can submit a report or request assistance through the appropriate order support process.

Protection eligibility and coverage are subject to the applicable platform policies.`),
    p("seller-protection", "Seller Protection", "Tools that help sellers protect eligible sales.", `
Your business matters.

PullBid Live provides tools designed to help sellers manage transactions, document shipments, respond to disputes and protect eligible sales.

Sellers are encouraged to follow platform shipping requirements, maintain accurate listings and preserve relevant transaction records.

Protection is subject to applicable eligibility requirements and platform policies.`),
    p("shipping-information", "Shipping Information", "Shipping options, tracking and eligible local pickup.", `
Stay connected to your purchases from checkout to delivery.

PullBid Live supports shipping options, order tracking and eligible local pickup arrangements.

Shipping costs, estimated delivery dates and available fulfillment options may vary depending on the product, seller, destination and shipping method.

Visit your order details for the latest available shipping information.`),
    p("rewards", "Rewards", "Earn eligible rewards and unlock achievements.", `
Your participation deserves recognition.

Discover opportunities to earn eligible rewards, unlock achievements and receive recognition for participating in the PullBid Live ecosystem.

From shopping and selling to community engagement, explore the available opportunities through your Rewards Center.

Rewards are subject to program eligibility, availability and applicable terms.`),
  ] },
  { key: "help", title: "Help & Support", pages: [
    p("contact-us", "Contact Us", "We’re here to help.", `
We’re here to help.

Whether you have a question, need assistance with your account, want to discuss a business partnership or simply wish to learn more about PullBid Live, we’d love to hear from you.

## Contact categories

- General inquiries.
- Account assistance.
- Buyer support.
- Seller support.
- Business partnerships.
- Technical assistance.
- Safety and security.
- Feedback and suggestions.`),
    p("help-center", "Help Center", "Guides for accounts, shopping, selling, shipping and safety.", `
Find the information you need, when you need it.

Explore helpful guides covering account management, shopping, selling, live auctions, payments, shipping, local pickup, community features and platform safety.

If you cannot find an answer, contact our support team through the available assistance options.`),
    p("faq", "Frequently Asked Questions", "Quick answers to common questions.", `
## What is PullBid Live?

PullBid Live is a marketplace and social commerce platform that combines shopping, selling, live auctions and community engagement.

## How do I become a seller?

Create an account and complete the seller application process. Seller approval and applicable verification requirements must be satisfied before selling.

## Can I shop without becoming a seller?

Yes. Members can participate as buyers without applying to become sellers.

## How do I track my order?

Open your purchase history and select the appropriate order to view available shipping and tracking information.

## How do I report a problem?

Use the applicable reporting or support feature associated with your account, transaction, listing or community interaction.

## Is PB Hub available?

PB Hub is currently under development and will become available following its official launch.`),
    p("safety-center", "Safety Center", "Building a safer community is a shared responsibility.", `
Building a safer community is a shared responsibility.

PullBid Live encourages responsible transactions, respectful interactions and safe communication.

Keep payments within approved platform processes, protect your personal information and report suspicious activity.

For eligible local pickup transactions, follow the platform’s safety instructions and available Safe Exit Protection procedures.

> Platform safety features do not guarantee personal safety. In an emergency, contact local emergency services.`),
    p("report-a-problem", "Report a Problem", "Help us keep the platform trustworthy and welcoming.", `
Help us maintain a trustworthy and welcoming platform.

Report suspicious activity, inappropriate content, transaction concerns, harassment, fraudulent behavior or potential violations of our Community Guidelines.

Reports will be handled through the appropriate review process.

Provide relevant and accurate information when submitting a report.`),
    p("accessibility", "Accessibility", "Our commitment to an inclusive digital experience.", `
PullBid Live is committed to improving accessibility and creating an inclusive digital experience.

We aim to make our website and applications easier to navigate and use across different devices and accessibility needs.

We welcome feedback regarding accessibility barriers and opportunities for improvement.`),
  ] },
  { key: "legal", title: "Legal", pages: [
    p("terms-of-service", "Terms of Service", "The terms governing your use of PullBid Live.", `
Review the terms governing your access to and use of PullBid Live, including account responsibilities, transactions, platform services and applicable member obligations.`),
    p("privacy-policy", "Privacy Policy", "How personal information is collected, used and protected.", `
Learn how PullBid Live collects, uses, protects and manages personal information, along with available privacy rights and account controls.`),
    p("community-guidelines", "Community Guidelines", "Respect, integrity and responsible participation.", `
Our community is built on respect, integrity and responsible participation.

Review the standards governing member interactions, content, listings, live shows and acceptable platform behavior.`),
    p("refund-policy", "Refund Policy", "Cancellation, refund and dispute requirements.", `
Review the applicable cancellation, refund, dispute and purchase eligibility requirements for transactions completed through PullBid Live.`),
    p("cookie-preferences", "Cookie Preferences", "What this website keeps in your browser, and why.", `
This page lists what PullBid Live keeps in your browser, and why.`),
  ] },
];

/**
 * Footer links to full pages of the app that are not company text pages. A footer saved before one of these existed
 * gets it added beside its neighbour; after that the Owner may rename, move or hide it like any other link.
 */
export const ADDED_LINKS: readonly { key: string; label: string; to: string; after: string; column: string }[] = [
  { key: "seller-tiers", label: "Seller Tiers & Benefits", to: "/seller-tiers", after: "seller-fees", column: "buy-sell" },
];

/** Where each page's buttons lead. Buttons are fixed here, so an edit can never point a visitor at an unapproved place. */
export const PAGE_ACTIONS: Record<string, readonly { label: string; to: string }[]> = {
  "about-us": [{ label: "Our Mission", to: pagePath("our-mission") }, { label: "Why PullBid Live?", to: pagePath("why-pullbid-live") }],
  partnerships: [{ label: "Contact Us", to: pagePath("contact-us") }],
  marketplace: [{ label: "Browse the Marketplace", to: "/market" }],
  "live-auctions": [{ label: "See live shows", to: "/live" }],
  "pb-bazaar": [{ label: "Shop PB Bazaar", to: "/bazaar" }],
  community: [{ label: "Open the Community", to: "/feed" }],
  "pb-hub": [{ label: "PB Hub — Coming Soon", to: "/pb-hub" }],
  "become-a-seller": [{ label: "Start selling", to: "/sell" }, { label: "Seller Tiers & Benefits", to: "/seller-tiers" }, { label: "Seller Fees", to: pagePath("seller-fees") }],
  "buyer-protection": [{ label: "How protection works", to: "/protection" }, { label: "My orders", to: "/orders" }],
  "seller-protection": [{ label: "Seller Agreement", to: "/legal/seller-agreement" }],
  "shipping-information": [{ label: "My orders", to: "/orders" }],
  rewards: [{ label: "Open the Rewards Center", to: "/rewards" }],
  "contact-us": [{ label: "Send us a message", to: "/support" }],
  "help-center": [{ label: "Guides and tutorials", to: "/tutorials" }, { label: "Contact support", to: "/support" }],
  faq: [{ label: "Help Center", to: pagePath("help-center") }, { label: "Contact support", to: "/support" }],
  "safety-center": [{ label: "Report a Problem", to: pagePath("report-a-problem") }, { label: "Community Guidelines", to: "/legal/community-guidelines" }],
  "report-a-problem": [{ label: "Open a report", to: "/support" }],
  accessibility: [{ label: "Send accessibility feedback", to: "/support" }],
  "terms-of-service": [{ label: "Read the Terms of Service", to: "/legal/tos" }],
  "privacy-policy": [{ label: "Read the Privacy Policy", to: "/legal/privacy" }],
  "community-guidelines": [{ label: "Read the Community Guidelines", to: "/legal/community-guidelines" }],
  "refund-policy": [{ label: "Refunds in the Terms of Service", to: "/legal/tos" }, { label: "Buyer Protection", to: "/protection" }],
  "cookie-preferences": [{ label: "Read the Privacy Policy", to: "/legal/privacy" }],
};

export const PAGE_SLUGS: readonly string[] = COLUMNS.flatMap((c) => c.pages.map((x) => x.slug));

export const DEFAULT_SITE_CONTENT: SiteContent = {
  brand: {
    description: "PullBid Live is an innovative marketplace and social commerce platform bringing shopping, selling, live entertainment and community together in one connected experience.\n\nDiscover new products, build your business, connect with others and explore endless opportunities.",
    slogan: BRAND_SLOGAN, tagline: "One platform. Endless possibilities.", logoUrl: null,
  },
  announcement: { show: false, text: "", to: "" },
  footer: {
    columns: COLUMNS.map((c) => ({ key: c.key, title: c.title, show: true, links: c.pages.flatMap((x) => [{ key: x.slug, label: x.title, to: pagePath(x.slug), show: true }, ...ADDED_LINKS.filter((l) => l.after === x.slug).map((l) => ({ key: l.key, label: l.label, to: l.to, show: true }))]) })),
    connectShow: true, connectTitle: "Stay Connected",
    connectText: "Follow PullBid Live for platform announcements, community highlights, exciting discoveries and upcoming opportunities.",
    copyright: "© {year} PullBid Live. All rights reserved.",
  },
  contact: { supportEmail: "support@pullbidlive.com", privacyEmail: "privacy@pullbidlive.com" },
  social: [],
  pages: Object.fromEntries(COLUMNS.flatMap((c) => c.pages.map((x) => [x.slug, { title: x.title, summary: x.summary, body: x.body }]))),
};

const clean = (v: unknown, max: number, fallback = ""): string => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\r\n?/g, "\n").trim().slice(0, max) : fallback);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A place a footer link or announcement may lead: a page of this website, a secure outside address, or an email address. */
export function safeLink(raw: unknown): string | null {
  const to = clean(raw, 300);
  if (!to) return null;
  if (to.startsWith("/")) return /^\/(?!\/)[A-Za-z0-9\-._~/@$%?=&+#]*$/.test(to) ? to : null;
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(to)) return to;
  try { const u = new URL(to); return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password ? u.toString() : null; } catch { return null; }
}

/** An official social account: a secure address on that network's own website, or nothing. */
export function safeSocial(platform: unknown, raw: unknown): SocialLink | null {
  if (typeof platform !== "string" || !(SOCIAL_PLATFORMS as readonly string[]).includes(platform)) return null;
  const to = safeLink(raw);
  if (!to || !to.startsWith("https://")) return null;
  const host = new URL(to).hostname.toLowerCase().replace(/^(www|m)\./, "");
  const key = platform as SocialPlatform;
  return SOCIAL_HOSTS[key].some((h) => host === h || host.endsWith(`.${h}`)) && new URL(to).pathname.length > 1 ? { platform: key, url: to } : null;
}

/** An uploaded logo must be a secure picture kept in this website's own file storage. */
export function safeLogo(raw: unknown, storageHost?: string): string | null {
  const to = safeLink(raw);
  if (!to || !to.startsWith("https://")) return null;
  const u = new URL(to);
  if (!u.pathname.startsWith("/storage/v1/object/public/") || !/\.(png|jpe?g|webp)$/i.test(u.pathname)) return null;
  return storageHost && u.hostname !== storageHost ? null : to;
}
const email = (v: unknown, fallback: string) => { const e = clean(v, 120); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : fallback; };

/**
 * Untrusted content (a draft, an old version, a direct database edit) to content the website accepts. Unknown fields are
 * dropped, texts are trimmed and capped, links are checked, and every mandatory legal or safety link is put back, visible.
 */
export function normalizeSiteContent(raw: unknown, storageHost?: string): SiteContent {
  const d = DEFAULT_SITE_CONTENT, r = obj(raw), b = obj(r["brand"]), a = obj(r["announcement"]), f = obj(r["footer"]), c = obj(r["contact"]), pg = obj(r["pages"]);
  const defaults = new Map(d.footer.columns.flatMap((col) => col.links.map((l) => [l.key, l] as const)));
  const seen = new Set<string>(), colKeys = new Set<string>();
  const rawCols = Array.isArray(f["columns"]) ? list(f["columns"]) : d.footer.columns;
  const columns: FooterColumn[] = rawCols.slice(0, 8).map((x, i) => {
    const col = obj(x);
    let key = clean(col["key"], 40).replace(/[^a-z0-9-]/gi, "").toLowerCase() || `column-${i + 1}`;
    while (colKeys.has(key)) key = `${key}-${i + 1}`;
    colKeys.add(key);
    const links: FooterLink[] = [];
    for (const y of list(col["links"]).slice(0, 16)) {
      const l = obj(y), k = clean(l["key"], 60), def = defaults.get(k);
      if (def) {
        if (seen.has(k)) continue;
        seen.add(k);
        links.push({ key: k, label: clean(l["label"], 60) || def.label, to: def.to, show: REQUIRED_LINK_KEYS.includes(k) ? true : l["show"] !== false });
      } else {
        const to = safeLink(l["to"]), label = clean(l["label"], 60);
        if (!to || !label) continue;
        let ck = /^custom-[a-z0-9]{1,24}$/.test(k) ? k : `custom-${links.length + 1}-${i + 1}`;
        while (seen.has(ck)) ck = `${ck}x`;
        seen.add(ck);
        links.push({ key: ck, label, to, show: l["show"] !== false });
      }
    }
    return { key, title: clean(col["title"], 40) || d.footer.columns.find((dc) => dc.key === key)?.title || "More", show: col["show"] !== false, links };
  });
  const missing = REQUIRED_LINK_KEYS.filter((k) => !seen.has(k)).map((k) => ({ ...defaults.get(k)!, show: true }));
  if (missing.length) {
    const home = columns.find((col) => col.key === "legal") ?? columns[columns.length - 1];
    if (home && columns.length > 0 && home.links.length + missing.length <= 24) home.links.push(...missing);
    else columns.push({ key: colKeys.has("legal") ? "legal-required" : "legal", title: "Legal", show: true, links: missing });
  }
  for (const add of ADDED_LINKS) {
    if (seen.has(add.key)) continue;
    const col = columns.find((x) => x.links.some((l) => l.key === add.after)) ?? columns.find((x) => x.key === add.column);
    if (!col || col.links.length >= 16) continue;
    const at = col.links.findIndex((l) => l.key === add.after);
    col.links.splice(at < 0 ? col.links.length : at + 1, 0, { key: add.key, label: add.label, to: add.to, show: true });
    seen.add(add.key);
  }
  for (const col of columns) if (col.links.some((l) => REQUIRED_LINK_KEYS.includes(l.key))) col.show = true;
  const pages: Record<string, SitePage> = {};
  for (const slug of PAGE_SLUGS) {
    const def = d.pages[slug]!, x = obj(pg[slug]);
    pages[slug] = { title: clean(x["title"], 80) || def.title, summary: clean(x["summary"], 200) || def.summary, body: clean(x["body"], 8000) || def.body };
  }
  const social: SocialLink[] = [];
  for (const s of list(r["social"]).slice(0, 12)) { const ok = safeSocial(obj(s)["platform"], obj(s)["url"]); if (ok && !social.some((o) => o.platform === ok.platform)) social.push(ok); }
  const announceText = clean(a["text"], 160);
  return {
    brand: { description: clean(b["description"], 700) || d.brand.description, slogan: clean(b["slogan"], 120) || d.brand.slogan, tagline: "tagline" in b ? clean(b["tagline"], 120) : d.brand.tagline, logoUrl: safeLogo(b["logoUrl"], storageHost) },
    announcement: { show: a["show"] === true && announceText.length > 0, text: announceText, to: safeLink(a["to"]) ?? "" },
    footer: {
      columns, connectShow: "connectShow" in f ? f["connectShow"] !== false : d.footer.connectShow, connectTitle: clean(f["connectTitle"], 40) || d.footer.connectTitle,
      connectText: "connectText" in f ? clean(f["connectText"], 300) : d.footer.connectText, copyright: clean(f["copyright"], 160) || d.footer.copyright,
    },
    contact: { supportEmail: email(c["supportEmail"], d.contact.supportEmail), privacyEmail: email(c["privacyEmail"], d.contact.privacyEmail) },
    social, pages,
  };
}

export type Block = { kind: "p" | "h" | "quote"; text: string } | { kind: "list"; items: string[] };
/** The page text as paragraphs, headings, highlighted lines and lists. Plain text only; nothing typed is ever run as code. */
export function pageBlocks(body: string): Block[] {
  const out: Block[] = [];
  for (const chunk of body.split(/\n{2,}/)) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines.every((l) => l.startsWith("- "))) out.push({ kind: "list", items: lines.map((l) => l.slice(2).trim()).filter(Boolean) });
    else for (const l of lines) out.push(l.startsWith("## ") ? { kind: "h", text: l.slice(3).trim() } : l.startsWith("> ") ? { kind: "quote", text: l.slice(2).trim() } : l.startsWith("- ") ? { kind: "list", items: [l.slice(2).trim()] } : { kind: "p", text: l });
  }
  return out;
}
export const copyrightLine = (text: string, year: number) => text.replace(/\{year\}/g, String(year));
export const sameContent = (a: SiteContent, b: SiteContent) => JSON.stringify(a) === JSON.stringify(b);
/** Moves one entry of a list to another position (footer sections and links). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it as T);
  return next;
}
