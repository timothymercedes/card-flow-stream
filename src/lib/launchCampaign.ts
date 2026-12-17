import { BRAND_SLOGAN } from "./brandSlogan";
// PullBid Live app-launch campaign: the single place to edit its status, store links, copy and checklist.
// Nothing here reads or writes the database. See docs/app-launch/README.md.

export type CampaignStatus = "draft" | "announced" | "live";
export type StoreKey = "ios" | "android";
export type StoreListing = { url: string | null; approved: boolean };

export type LaunchCampaign = {
  /** draft = preview only (owner review) · announced = public page, "Coming soon" · live = public page, store buttons on when both stores qualify */
  status: CampaignStatus;
  stores: Record<StoreKey, StoreListing>;
};

// OWNER-EDITABLE. Leave url null and approved false until the public listing exists and its review has passed.
export const LAUNCH_CAMPAIGN: LaunchCampaign = {
  status: "draft",
  stores: {
    ios: { url: null, approved: false },
    android: { url: null, approved: false },
  },
};

export const STORE_LABELS: Record<StoreKey, { store: string; device: string }> = {
  ios: { store: "App Store", device: "iPhone" },
  android: { store: "Google Play", device: "Android" },
};

const STORE_URL_PATTERNS: Record<StoreKey, RegExp> = {
  ios: /^https:\/\/apps\.apple\.com\/(?:[a-z]{2}\/)?app\/(?:[^/?#]+\/)?id\d{6,}(?:\?[^#\s]*)?$/,
  android: /^https:\/\/play\.google\.com\/store\/apps\/details\?id=[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+(?:&[^#\s]*)?$/,
};

export function isPublicStoreUrl(store: StoreKey, url: string | null): url is string {
  return typeof url === "string" && STORE_URL_PATTERNS[store].test(url);
}

/** A download button links out only when the campaign is live AND both stores are approved with real public listing links. */
export function storeLinksActive(campaign: LaunchCampaign): boolean {
  return campaign.status === "live"
    && (["ios", "android"] as const).every((k) => campaign.stores[k].approved && isPublicStoreUrl(k, campaign.stores[k].url));
}

export type StoreCta = { store: StoreKey; label: string; note: string; href: string | null };
export function storeCtas(campaign: LaunchCampaign): StoreCta[] {
  const active = storeLinksActive(campaign);
  return (["ios", "android"] as const).map((store) => ({
    store,
    label: STORE_LABELS[store].store,
    note: active ? `Download for ${STORE_LABELS[store].device}` : "Coming soon",
    href: active ? campaign.stores[store].url : null,
  }));
}

/** Draft campaigns show only in development and Lovable previews; announced/live ones show everywhere. */
export function launchPageVisible(status: CampaignStatus, isPreview: boolean): boolean {
  return status !== "draft" || isPreview;
}

export const LAUNCH_COPY = {
  eyebrow: "Coming to iOS and Android",
  headline: "Live shopping, auctions and a whole marketplace. Soon in your pocket.",
  shortHeadline: "The live marketplace, in your pocket.",
  sub: "PullBid Live brings live shows, real-time auctions and marketplace discovery across many product categories to iPhone and Android. The apps are not in the stores yet.",
  tagline: BRAND_SLOGAN,
  webCta: "Explore PullBid Live on the web",
  pillars: [
    { title: "Live shopping", body: "Watch hosts present items live, ask questions in chat and shop while the show is on." },
    { title: "Real-time auctions", body: "Bid as the clock runs. The highest bid when the timer ends wins the item." },
    { title: "Marketplace discovery", body: "Browse and search listings from independent sellers across many departments." },
    { title: "Collectors", body: "Keep your collection organised in your Vault and follow the cards and items you want." },
    { title: "Community", body: "Follow sellers and collectors, share posts and stories, and hang out in Flex Live rooms where nothing is for sale." },
    { title: "Many categories", body: "From automotive and electronics to fashion, tools, home, gaming and trading cards." },
  ],
  divisions: [
    { name: "Marketplace", tag: "Independent sellers · every department", body: "Listings from independent sellers across all departments: automotive, electronics, fashion, tools, home, sports, gaming, collectibles and more." },
    { name: "PB Store", tag: "Trading cards & collectibles", body: "PullBid Live's own trading-card division: trading cards, sealed products and collectibles at fixed prices." },
    { name: "PB Bazaar", tag: "Supplier retail", body: "Everyday merchandise sourced from retail suppliers, sold at fixed prices with cart and checkout." },
  ],
  social: {
    square: { headline: "Live shows. Real-time auctions. One marketplace.", sub: "Coming to iPhone and Android", caption: "PullBid Live is coming to iPhone and Android. Live shopping, real-time auctions and a marketplace across many categories — cars to cards, tools to fashion. Not in the stores yet; explore on the web at pullbidlive.com. #PullBidLive #LiveShopping #Auctions #Marketplace #Collectors" },
    story: { headline: "Watch live. Bid live. Shop everything.", sub: "Coming soon to iPhone and Android", caption: "Soon on your phone: live shows, auctions and a marketplace for every category. Explore now at pullbidlive.com." },
  },
  email: {
    subject: "PullBid Live is coming to iPhone and Android",
    preheader: "Live shopping, auctions and a multi-category marketplace, soon on your phone.",
    heading: "PullBid Live is coming to your phone",
    intro: "We're getting PullBid Live ready for iPhone and Android. The apps are not in the App Store or Google Play yet. We'll email you the moment both are available.",
    bullets: [
      "Live shopping and real-time auctions with hosts and chat",
      "Marketplace listings from independent sellers across many departments",
      "PB Store for trading cards and collectibles, and PB Bazaar for everyday retail",
      "Your Vault, your follows and your community, with you everywhere",
    ],
    closing: "Until then, everything is open on the web.",
    cta: "Visit pullbidlive.com",
  },
} as const;

export type ChecklistGroup = { title: string; platform: "iOS" | "Android" | "Both"; items: readonly string[] };
export const LAUNCH_CHECKLIST: readonly ChecklistGroup[] = [
  { title: "Build verification — TestFlight", platform: "iOS", items: [
    "Release build uploaded to App Store Connect and processed without warnings",
    "Installed from TestFlight on at least one small and one large iPhone",
    "Sign-in works, including Google and Apple return into the app",
    "Live show plays, chat works and a test bid is accepted on a test show",
    "Marketplace, PB Store and PB Bazaar browsing, search and cart open correctly",
    "Camera, microphone, photo and notification permission prompts show the correct wording",
    "Account deletion can be started from inside the app",
    "Version and build number match the release notes",
  ] },
  { title: "Build verification — Google Play testing", platform: "Android", items: [
    "Signed app bundle uploaded to an internal or closed testing track",
    "Installed from the Play testing link on at least two Android versions and screen sizes",
    "Sign-in works, including Google return into the app",
    "Live show plays, chat works and a test bid is accepted on a test show",
    "Marketplace, PB Store and PB Bazaar browsing, search and cart open correctly",
    "Back button, deep links and notification taps open the right screen",
    "Pre-launch report reviewed: no crashes, no blocking accessibility or security warnings",
    "Version name and version code match the release notes",
  ] },
  { title: "Store listing assets", platform: "Both", items: [
    "App name, subtitle / short description and full description (multi-category; not trading cards only)",
    "App icon (1024×1024 for App Store, 512×512 for Google Play)",
    "Six iPhone screenshots at 1320×2868, six Android phone screenshots at 1080×1920 and a new Google Play feature graphic at 1024×500 (full list in STORE_LISTING.md); iPad 13-inch set only if iPad is supported",
    "Keywords (iOS), category, age rating / content rating questionnaire",
    "What's New / release notes text",
    "Official App Store and Google Play badge artwork downloaded from Apple and Google for the website",
  ] },
  { title: "Privacy and support links", platform: "Both", items: [
    "Privacy policy: https://pullbidlive.com/legal/privacy",
    "Terms of service: https://pullbidlive.com/legal/tos",
    "Support: https://pullbidlive.com/support",
    "Account deletion: https://pullbidlive.com/legal/account-deletion",
    "App Privacy details (Apple) and Data safety form (Google) completed and consistent with the privacy policy",
    "Support email address shown in both listings is monitored",
  ] },
  { title: "Review readiness", platform: "Both", items: [
    "Demo account and review notes prepared for both reviewers (how to see a live show and an auction)",
    "User-generated content: report, block and moderation contact are reachable in the app",
    "Purchases of physical goods use the existing checkout; no digital goods are sold outside store billing",
    "Mature Flex rooms are age-gated and reflected in the content rating",
    "Payment state confirmed with the owner before submission (real seller sales remain locked until separately released)",
    "Export compliance (Apple) and target audience / ads declarations (Google) answered",
  ] },
  { title: "Launch day — only after BOTH listings are approved and public", platform: "Both", items: [
    "Open both public store pages in a private browser window and confirm they load for the public",
    "Enter both links in the campaign settings, mark both stores approved and set the campaign to live",
    "Check in preview that both buttons open the correct store pages, then publish with owner approval",
    "Replace placeholder buttons with the official store badges",
    "Send the announcement email and post the social creatives with the store links",
    "Watch reviews, crash reports and support inbox for the first 48 hours",
  ] },
];
