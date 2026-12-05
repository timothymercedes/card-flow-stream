# App Store & Play Store Listing — PullBid Live

Ready-to-paste metadata for App Store Connect and Google Play Console.
Keep this in sync with the in-app copy and the marketing site (pullbidlive.com).

## Identity (existing identifiers — do not create new ones)

| Field | Value | Where it is set |
|---|---|---|
| App name | PullBid Live | `capacitor.config.ts` |
| iOS bundle identifier | `com.pullbidlive.app` | `capacitor.config.ts`, `codemagic.yaml`, `ios-config/GoogleService-Info.plist` |
| Android package name | `com.pullbidlive.app` | `capacitor.config.ts`, `codemagic.yaml`, `android-config/google-services.json`, live `/.well-known/assetlinks.json` |
| Apple Team ID / App ID prefix | `F9D8V67RMY` (full App ID `F9D8V67RMY.com.pullbidlive.app`) | live `/.well-known/apple-app-site-association` |
| Category (primary) | Shopping | |
| Category (secondary, Apple) | Entertainment | |
| Default language | English (U.S.) | |
| Support URL | https://pullbidlive.com/support | |
| Marketing URL | https://pullbidlive.com | |
| Privacy Policy URL | https://pullbidlive.com/legal/privacy | |
| Terms URL | https://pullbidlive.com/legal/tos | |
| Account Deletion URL (Play) | https://pullbidlive.com/legal/account-deletion | |

Positioning rule: PullBid Live is a multi-category live-shopping marketplace. Never describe it as
trading-cards-only. Marketplace (independent sellers, every department), PB Store (trading cards and
collectibles) and PB Bazaar (supplier retail) are three separate divisions.

## Apple App Store

| Field | Limit | Final text |
|---|---|---|
| Name | 30 | `PullBid Live` |
| Subtitle | 30 | `Live shopping & auctions` |
| Promotional text | 170 | `Watch live shows, bid in real-time auctions and shop a marketplace that spans cars to cards, tools to fashion. Follow sellers, build your Vault and join the community.` |
| Keywords | 100 | `live shopping,auction,bidding,marketplace,collectibles,trading cards,electronics,fashion,tools,deals` |

## Google Play

| Field | Limit | Final text |
|---|---|---|
| App name | 30 | `PullBid Live` |
| Short description | 80 | `Live shopping, real-time auctions and a marketplace for every category.` |
| App category | — | Shopping |
| Tags | up to 5 | Shopping, Auctions, Marketplace, Live streaming, Collectibles (pick from Play's list) |
| Contact email | — | MISSING — owner to supply a monitored address |
| Contact website | — | https://pullbidlive.com |

## Full description (both stores, 4,000 char max)

```
PullBid Live is live shopping, real-time auctions and a marketplace across many
categories, all in one app.

LIVE SHOWS AND AUCTIONS
Watch hosts present items live, ask questions in chat and bid as the clock runs.
When the timer ends, the highest bid wins.

A MARKETPLACE FOR EVERY CATEGORY
Browse and search listings from independent sellers across departments:
automotive, electronics, tools and equipment, fashion, home, sports and
outdoors, gaming, business and industrial, music, and trading cards and
collectibles.

THREE WAYS TO SHOP
- Marketplace: listings from independent sellers in every department.
- PB Store: trading cards, sealed products and collectibles at fixed prices.
- PB Bazaar: everyday merchandise from retail suppliers at fixed prices, with
  cart and checkout.

FOR COLLECTORS
Keep your collection organised in your Vault, track the cards and items you
want with a wishlist, and complete sets with Collection Books.

COMMUNITY
Follow sellers and collectors, share posts and stories, join communities, and
hang out in Flex Live rooms where nothing is for sale.

SELLING
List items with photos, set your own shipping, host live shows and manage
orders from your phone.

STAY IN THE LOOP
Get notified when sellers you follow go live or list something new.

Questions? https://pullbidlive.com/support
```

## What's New (first release)

```
Welcome to PullBid Live on your phone: live shows, real-time auctions and a
marketplace across many categories.
```

## Age rating

- **Apple:** 17+ — "Simulated Gambling" is NOT applicable (real-money auctions,
  not gambling), but contests/auctions + unrestricted web access push the rating
  up. Confirm answers in App Store Connect: Frequent/Intense — none; Unrestricted
  Web Access — Yes (in-app browser for Stripe). Likely lands at 17+.
- **Google Play:** complete the IARC questionnaire; expected "Teen" with
  "Users interact" + "Shares location: No" + "Digital purchases: Yes".

## Data safety / privacy nutrition labels

Data collected and linked to the user:
- **Contact info:** email (account), name/username.
- **Financial info:** purchase history. Payment card data is handled by Stripe —
  PullBid Live never stores card numbers.
- **User content:** photos (card images), messages (DMs/chat).
- **Identifiers:** user ID, device push token.
- **Location:** none (shipping address is user-entered, not device GPS).

Purposes: app functionality, account management, payments, fraud prevention.
No data sold. No third-party advertising SDKs. No cross-app tracking
→ App Tracking Transparency prompt NOT required.

Encryption in transit: yes. Account deletion: available in-app
(Settings → Account → Delete account) and at
https://pullbidlive.com/support.

## Permissions rationale (for review notes)

| Permission | Why |
|---|---|
| Camera | Photograph items to list; scan cards; live video for sellers. |
| Microphone | Live audio during seller streams. |
| Photo Library | Upload existing item photos. |
| Notifications | Alert buyers when followed sellers go live or list. |

## Screenshots and graphics — sizes and what is still needed

Sources: Apple "Screenshot specifications" (App Store Connect Help) and Google "Add preview assets"
(Play Console Help), read Dec 5 2026. PNG or JPEG, no transparency, real app screens only.

| Asset | Size (portrait) | Count | Required? | Status |
|---|---|---|---|---|
| iPhone, large display (6.9") | 1320×2868 (also accepted: 1290×2796, 1260×2736) | 1–10 | Yes — Apple scales this set to every smaller iPhone | REDO: 3 old 1290×2796 files exist but are cards-only with empty screens |
| iPhone, 6.5" | 1284×2778 or 1242×2688 | 1–10 | Only if no 6.9" set is uploaded | Not needed if the 6.9" set is uploaded |
| iPad 13" | 2064×2752 (or 2048×2732) | 1–10 | Only if the app is offered on iPad | DECISION: iPhone-only or iPad too |
| App Store icon | 1024×1024, no transparency | 1 | Yes | Have (`assets/icon.png`) |
| Android phone | 1080×1920 (9:16); each side 320–3840 px, long side at most 2.3× short side | 2–8 | Yes, min 2; 4+ at 1080 px or larger to be eligible for Play recommendations | REDO: 3 old 1080×2400 files exist but are cards-only |
| Android 7" and 10" tablet | 1080 px or larger, 9:16 or 16:9 | 4+ each | Optional | Not planned |
| Play feature graphic | 1024×500 | 1 | Yes | REDO: old file is cards-only and shows third-party card artwork and athletes |
| Play icon | 512×512 | 1 | Yes | Have (`public/icon-512.png`) |

Screens still to capture (same six for iPhone 6.9" and Android phone; needs real, populated data —
no empty or loading screens, no "coming soon" items):

- [ ] 1. Home — category shelf and live shows ("Live shopping, auctions and a marketplace")
- [ ] 2. Live show with an auction running and chat visible ("Bid live as the clock runs")
- [ ] 3. Marketplace with listings from several departments ("Shop every category")
- [ ] 4. PB Store or PB Bazaar product page with price and Buy Now ("Fixed-price shopping too")
- [ ] 5. Vault / collection ("Keep your collection organised")
- [ ] 6. Community — profile, posts or a Flex Live room ("Follow sellers and collectors")
- [ ] New Play feature graphic 1024×500 using only PullBid Live's own logo and photography
- [ ] iPad 13" set of the same six screens, only if iPad is supported

## Account deletion — ✅ App Store 5.1.1(v) compliant

Users can permanently delete their account **in-app**:
**Settings → Account → Delete account** (type `DELETE` to confirm). This calls
the `deleteMyAccount` server function, which purges user-scoped data and removes
the auth account. Provide this same path in the App Store review notes and add
`https://pullbidlive.com/legal/account-deletion` as the Google Play **Account deletion URL**
(Play Console → App content → Data safety → Account deletion).

## Review notes (paste into App Store Connect "Notes")

```
Demo account: provide a test login with buyer + seller roles.
Live streaming uses Cloudflare Calls (WebRTC). Payments use Stripe Connect in a
secure in-app browser. Push notifications deliver live-show and order alerts.
No gambling — auctions are real-purchase commerce with buyer protection.
Account deletion: Settings → Account → Delete account (in-app, immediate).
```

## Submission checklist — TestFlight & Play Internal Testing

Build (Mac, after `bunx cap add ios/android` — see CAPACITOR.md):

1. `bun run build && bunx cap sync`
2. Drop in `GoogleService-Info.plist` (iOS) / `google-services.json` (Android).
3. Add Info.plist usage strings + Push + Background Modes capabilities in Xcode.
4. `bunx @capacitor/assets generate` for native icons/splash.

TestFlight (iOS):
1. Archive in Xcode → upload to App Store Connect.
2. Complete Export Compliance (encryption in transit only → standard exemption).
3. Add internal testers → distribute build → install via TestFlight app.

Play Internal Testing (Android):
1. `./gradlew bundleRelease` → upload the `.aab` to Play Console.
2. Create an **Internal testing** track, add tester emails, share the opt-in link.
3. Complete Data safety + Account deletion URL before promoting to production.
