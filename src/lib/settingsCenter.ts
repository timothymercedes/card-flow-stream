// Settings & Privacy Center (Phase 2, requirement 14): one searchable catalogue that points at the
// settings that already exist. It reorganises; it never stores a second copy of any preference.
export type SettingsGroupKey = "account" | "experience" | "shopping" | "safety" | "data";
/** Where an entry opens: a panel inside the center, another page, or nothing yet (shown as unavailable). */
export type SettingsTarget =
  | { kind: "section"; section: string }
  | { kind: "page"; to: string }
  | { kind: "unavailable"; note: string };
export type SettingsEntry = {
  key: string;
  group: SettingsGroupKey;
  label: string;
  summary: string;
  /** Extra words people type when looking for this entry. */
  words: string[];
  target: SettingsTarget;
  sellerOnly?: true;
};

export const SETTINGS_GROUPS: readonly { key: SettingsGroupKey; title: string }[] = [
  { key: "account", title: "Account" },
  { key: "experience", title: "Experience" },
  { key: "shopping", title: "Shopping and Selling" },
  { key: "safety", title: "Safety and Support" },
  { key: "data", title: "Account and Data Management" },
];

/** For an entry that is listed before it is built: shown as unavailable, never as a working link. */
export const soon = (note: string): SettingsTarget => ({ kind: "unavailable", note });
const section = (s: string): SettingsTarget => ({ kind: "section", section: s });
const page = (to: string): SettingsTarget => ({ kind: "page", to });

export const SETTINGS_ENTRIES: readonly SettingsEntry[] = [
  { key: "personal", group: "account", label: "Personal information", summary: "Name, username, picture and bio.", words: ["profile", "name", "avatar", "email", "bio"], target: page("/profile") },
  { key: "password", group: "account", label: "Password and authentication", summary: "Password and passkey sign-in (Face ID, fingerprint or screen lock).", words: ["passkey", "face id", "login", "sign in", "touch id", "fingerprint", "biometric"], target: page("/profile") },
  { key: "security", group: "account", label: "Account security", summary: "Account limits, holds and appeals.", words: ["limits", "appeal", "restriction", "hold"], target: page("/appeals") },
  { key: "privacy", group: "account", label: "Privacy", summary: "Who can see your lists and how your name appears.", words: ["visibility", "followers", "username", "lists", "hide"], target: section("privacy") },
  { key: "devices", group: "account", label: "Devices and active sessions", summary: "See where your account is signed in.", words: ["device", "session", "logged in", "phone", "computer"], target: section("sessions") },
  { key: "remote-signout", group: "account", label: "Remote sign-out", summary: "Sign out of other devices.", words: ["log out", "logout", "sign out everywhere"], target: section("sessions") },
  { key: "login-alerts", group: "account", label: "Unfamiliar login alerts", summary: "Be told when a new device signs in.", words: ["new device", "suspicious", "alert", "login"], target: section("sessions") },

  { key: "appearance", group: "experience", label: "Appearance and Layout", summary: "Home sections, navigation bars and the More menu.", words: ["home", "layout", "navigation", "theme", "order", "customize", "pinned"], target: page("/appearance") },
  { key: "interests", group: "experience", label: "Content and Interests", summary: "The departments and topics you want to see.", words: ["topics", "categories", "recommend", "personalize", "departments"], target: section("interests") },
  { key: "community-activity", group: "experience", label: "Community activity sharing", summary: "Choose which public activities can become Community posts.", words: ["automatic", "activity", "share", "vault", "show", "seller", "achievement", "trade", "merchandise", "opt out"], target: section("community-activity") },
  { key: "notifications", group: "experience", label: "Notifications", summary: "Push, email and in-app alerts, and Quiet hours.", words: ["push", "email", "alerts", "quiet hours", "do not disturb", "sms", "text"], target: section("notifications") },
  { key: "messaging", group: "experience", label: "Messaging preferences", summary: "Who can invite you to groups, and your message alerts.", words: ["chat", "group", "invite", "invitation", "read receipts", "status", "dm", "message requests"], target: section("messaging") },
  { key: "flex", group: "experience", label: "Flex Live preferences", summary: "Your usual audience, categories and 18+ warning when you start a Flex Live.", words: ["flex", "audience", "public", "private", "category", "mature", "group live"], target: section("flex") },
  { key: "language", group: "experience", label: "Language", summary: "Choose the language PullBid Live uses.", words: ["english", "spanish", "español", "idioma", "translate"], target: section("language") },
  { key: "accessibility", group: "experience", label: "Accessibility", summary: "Larger text, high contrast, reduced motion and captions.", words: ["text size", "large text", "contrast", "motion", "captions", "gif autoplay", "animation"], target: section("accessibility") },
  { key: "tutorials", group: "experience", label: "Tutorials and guided tours", summary: "Replay walkthroughs you dismissed.", words: ["tour", "guide", "help", "onboarding", "mascot"], target: section("tutorials") },

  { key: "payment", group: "shopping", label: "Payment methods", summary: "Cards are managed safely at checkout.", words: ["card", "pay", "stripe", "wallet", "payout"], target: section("payment") },
  { key: "shipping", group: "shopping", label: "Shipping addresses", summary: "Where your orders are delivered.", words: ["address", "delivery", "ship", "zip", "postcode"], target: section("shipping") },
  { key: "shopping-prefs", group: "shopping", label: "Shopping preferences", summary: "The departments you shop most.", words: ["departments", "shopping", "buy", "interests"], target: section("interests") },
  { key: "seller", group: "shopping", label: "Seller settings", summary: "Shop name and storefront branding.", words: ["shop name", "store", "branding", "logo", "storefront"], target: section("seller"), sellerOnly: true },

  { key: "blocked", group: "safety", label: "Blocked accounts", summary: "People you blocked, and unblocking them.", words: ["block", "unblock", "blocked"], target: section("blocked") },
  { key: "muted", group: "safety", label: "Muted accounts", summary: "People you muted without blocking.", words: ["mute", "unmute", "silence"], target: section("muted") },
  { key: "privacy-dashboard", group: "safety", label: "Privacy dashboard", summary: "One view of what others can see about you.", words: ["dashboard", "audience", "visible", "who can see"], target: section("privacy-dashboard") },
  { key: "protection", group: "safety", label: "Buyer & Seller Protection", summary: "How purchases, sales and disputes are protected.", words: ["refund", "dispute", "guarantee", "appeal", "safe"], target: page("/protection") },
  { key: "policies", group: "safety", label: "Policies and agreements", summary: "Terms, privacy policy and community guidelines.", words: ["terms", "tos", "legal", "guidelines", "privacy policy", "agreement"], target: section("policies") },
  { key: "support", group: "safety", label: "Help and Support", summary: "Get answers or contact the support team.", words: ["help", "contact", "ticket", "faq", "question"], target: page("/support") },

  { key: "data-requests", group: "data", label: "Personal data requests", summary: "Ask for a copy of your personal data.", words: ["export", "download my data", "gdpr", "ccpa", "copy"], target: section("data-requests") },
  { key: "deactivate", group: "data", label: "Account deactivation", summary: "Pause your account without deleting it.", words: ["deactivate", "pause", "disable", "take a break", "reactivate"], target: section("deactivate") },
  { key: "delete", group: "data", label: "Account deletion", summary: "Permanently delete your account, once open orders are settled.", words: ["delete", "remove account", "close account", "erase"], target: section("account") },
];

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Entries this member may see. Seller settings are listed only for sellers; staff controls are never listed here. */
export function visibleSettings(who: { isSeller: boolean }): SettingsEntry[] {
  return SETTINGS_ENTRIES.filter((e) => !e.sellerOnly || who.isSeller);
}

/** Search by label, summary and extra words; every typed word must match somewhere. Label matches come first. */
export function searchSettings(entries: readonly SettingsEntry[], query: string): SettingsEntry[] {
  const words = fold(query).split(" ").filter(Boolean);
  if (words.length === 0) return [...entries];
  const scored: { e: SettingsEntry; score: number; at: number }[] = [];
  entries.forEach((e, at) => {
    const label = fold(e.label);
    const rest = fold(`${e.summary} ${e.words.join(" ")}`);
    let score = 0;
    for (const w of words) {
      if (label.includes(w)) score += 2;
      else if (rest.includes(w)) score += 1;
      else return;
    }
    scored.push({ e, score, at });
  });
  return scored.sort((a, b) => b.score - a.score || a.at - b.at).map((s) => s.e);
}

/** Entries grouped under the five approved headings, in their approved order; empty groups are left out. */
export function groupSettings(entries: readonly SettingsEntry[]): { key: SettingsGroupKey; title: string; items: SettingsEntry[] }[] {
  return SETTINGS_GROUPS.map((g) => ({ ...g, items: entries.filter((e) => e.group === g.key) })).filter((g) => g.items.length > 0);
}
