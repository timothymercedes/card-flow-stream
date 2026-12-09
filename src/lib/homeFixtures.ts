/**
 * DEVELOPMENT-ONLY sample content for reviewing the Home layout (owner instruction Dec 8 2026 22:47 UTC).
 * Loaded only by a development build when the address carries ?sample=home; a published build never
 * imports this file. Nothing here is saved, sent to the server or shown to any other visitor, and the
 * page labels it as sample content. It must never be used to stand in for real activity.
 */
import collectibles from "@/assets/departments/collectibles.webp";
import collectiblesDetail from "@/assets/departments/collectibles-detail.webp";
import electronics from "@/assets/departments/electronics.webp";
import fashion from "@/assets/departments/fashion.webp";
import footwear from "@/assets/departments/footwear.webp";
import gaming from "@/assets/departments/gaming.webp";
import home from "@/assets/departments/home.webp";
import music from "@/assets/departments/music.webp";
import sports from "@/assets/departments/sports_outdoors.webp";
import tools from "@/assets/departments/tools.webp";
import beauty from "@/assets/departments/beauty.webp";
import type { HomeListingRow, VaultSample } from "@/components/HomeRows";
import type { LiveSample } from "@/components/HomeLiveNow";
import type { RecCard } from "@/components/HomeRecommended";
import type { RecentlySoldItem } from "@/lib/discovery.functions";

const far = "2099-01-01T00:00:00Z";
const day = (n: number) => new Date(Date.UTC(2026, 11, 8 - n, 15)).toISOString();
const listing = (n: number, title: string, image: string, seller: string, extra: Partial<HomeListingRow> = {}): HomeListingRow => ({
  id: `sample-${n}`, title, image_url: image, seller_id: seller, channel: "marketplace", created_at: day(n), visibility: "public", auction_status: "active",
  expires_at: far, closed_at: null, closed_by: null, closed_winner_id: null, quantity: 1, sold_count: 0, price: null, buy_now_price: null, current_bid: null,
  starting_bid: null, is_auction: false, listing_type: "fixed", accepts_offers: false, is_demo: false, ...extra,
} as HomeListingRow);

const market: HomeListingRow[] = [
  listing(1, "Sample: Holographic trading card, near mint", collectibles, "s1", { price: 84.5, buy_now_price: 84.5, accepts_offers: true }),
  listing(2, "Sample: Wireless noise-cancelling headphones", electronics, "s2", { price: 129, buy_now_price: 129 }),
  listing(3, "Sample: Limited-edition sneakers, size 10", footwear, "s3", { is_auction: true, listing_type: "auction", starting_bid: 40, current_bid: 72, buy_now_price: 160 }),
  listing(4, "Sample: Vintage denim jacket", fashion, "s4", { price: 58, buy_now_price: 58, accepts_offers: true }),
  listing(5, "Sample: Console controller, sealed", gaming, "s5", { price: 49.99, buy_now_price: 49.99 }),
  listing(6, "Sample: Cordless drill kit with a very long product name that wraps onto a second line", tools, "s6", { is_auction: true, listing_type: "auction", starting_bid: 25, current_bid: 31 }),
  listing(7, "Sample: Table lamp, brushed brass", home, "s7", { price: 36, buy_now_price: 36 }),
  listing(8, "Sample: Signed vinyl record", music, "s8", { price: 95, buy_now_price: 95, accepts_offers: true }),
];
const promoted: HomeListingRow[] = [
  listing(21, "Sample: Graded rookie card, PSA 9", collectiblesDetail, "s9", { price: 240, buy_now_price: 240 }),
  listing(22, "Sample: Skincare gift set", beauty, "s10", { price: 42, buy_now_price: 42 }),
  listing(23, "Sample: Trail running shoes", sports, "s11", { price: 88, buy_now_price: 88 }),
];
const hub: HomeListingRow[] = [
  listing(31, "Sample: Booster box, sealed", collectibles, "hub", { channel: "pb_store", price: 119.99, buy_now_price: 119.99, quantity: 12 }),
  listing(32, "Sample: Booster pack", collectiblesDetail, "hub", { channel: "pb_store", price: 4.99, buy_now_price: 4.99, quantity: 80 }),
  listing(33, "Sample: Elite trainer collection", collectibles, "hub", { channel: "pb_store", price: 54.99, buy_now_price: 54.99, quantity: 6 }),
  listing(34, "Sample: Single card, ultra rare", collectiblesDetail, "hub", { channel: "pb_store", price: 29.5, buy_now_price: 29.5, quantity: 1 }),
];
const sold: RecentlySoldItem[] = [
  { ref: "sample-sold-1", title: "Sample: Holographic trading card", imageUrl: collectibles, priceCents: 7600, soldAt: day(0), channel: "marketplace", category: "Collectibles", condition: "Near mint" },
  { ref: "sample-sold-2", title: "Sample: Booster box", imageUrl: collectiblesDetail, priceCents: 11999, soldAt: day(1), channel: "pb_store", category: "Trading cards", condition: "Sealed" },
  { ref: "sample-sold-3", title: "Sample: Bluetooth speaker", imageUrl: electronics, priceCents: 3450, soldAt: day(1), channel: "bazaar", category: "Electronics", condition: "New" },
  { ref: "sample-sold-4", title: "Sample: Sneakers won in a live auction", imageUrl: footwear, priceCents: 9100, soldAt: day(2), channel: "live", category: "Footwear", condition: "New" },
  { ref: "sample-sold-5", title: "Sample: Vault item sold by offer", imageUrl: music, priceCents: 15000, soldAt: day(3), channel: "vault", category: "Music", condition: null },
];
const live: LiveSample = {
  streams: [
    { id: "sample-live-1", title: "Sample: Friday night card breaks", thumbnail_url: collectibles, seller_id: "s1", stream_type: "auction", current_bid: 45, category: "collectibles" },
    { id: "sample-live-2", title: "Sample: Sneaker showcase hangout", thumbnail_url: footwear, seller_id: "s3", stream_type: "show_off", current_bid: null, category: "footwear" },
    { id: "sample-live-3", title: "Sample: Electronics clearance auction", thumbnail_url: electronics, seller_id: "s2", stream_type: "auction", current_bid: 120, category: "electronics" },
    { id: "sample-live-4", title: "Sample: Vinyl collection tour", thumbnail_url: music, seller_id: "s8", stream_type: "show_off", current_bid: null, category: "music" },
    { id: "sample-live-5", title: "Sample: Tools and garage finds", thumbnail_url: tools, seller_id: "s6", stream_type: "auction", current_bid: 18, category: "tools" },
  ],
  viewers: { "sample-live-1": 128, "sample-live-2": 42, "sample-live-3": 67, "sample-live-4": 9, "sample-live-5": 23 },
  hosts: { "sample-live-1": "sample_breaker", "sample-live-2": "sample_kicks", "sample-live-3": "sample_tech", "sample-live-4": "sample_vinyl", "sample-live-5": "sample_garage" },
};
const vault: VaultSample[] = [
  { ownerId: "v1", ownerName: "sample_collector", items: 48, cover: collectibles, avatar: null, pictures: [collectibles, collectiblesDetail, music], offers: true, trades: true },
  { ownerId: "v2", ownerName: "sample_kicks", items: 12, cover: footwear, avatar: null, pictures: [footwear, fashion], offers: true, trades: false },
  { ownerId: "v3", ownerName: "sample_gamer", items: 30, cover: gaming, avatar: null, pictures: [gaming], offers: false, trades: true },
  { ownerId: "v4", ownerName: "sample_vinyl", items: 7, cover: music, avatar: null, pictures: [music, home, electronics], offers: false, trades: false },
];
const rec = (kind: RecCard["kind"], n: number, title: string, imageUrl: string | null, detail: string, topics: string[] = []): RecCard => ({ id: `sample-rec-${n}`, ref: `sample-rec-${n}`, kind, title, imageUrl, detail, ownerId: `r${n}`, topics });
const recommended: RecCard[] = [
  rec("marketplace", 1, "Sample: Denim jacket", fashion, "$58.00"), rec("hub", 2, "Sample: Booster box, sealed", collectibles, "$119.99"),
  rec("bazaar", 3, "Sample: Desk lamp", home, "$24.00"), rec("vault", 4, "Sample: Signed record", music, "@sample_vinyl"),
  rec("live", 5, "Sample: Card breaks", collectiblesDetail, "Live now"), rec("flex", 6, "Sample: Sneaker hangout", footwear, "Live now"),
  rec("reel", 7, "Sample: Unboxing a new set #cards", null, "@sample_collector"), rec("marketplace", 8, "Sample: Headphones", electronics, "$129.00"),
];
const stories = [
  { username: "sample_collector", unread: true, picture: collectibles }, { username: "sample_kicks", unread: true, picture: footwear },
  { username: "sample_gamer", unread: false, picture: gaming }, { username: "sample_vinyl", unread: true, picture: music }, { username: "sample_tech", unread: false, picture: electronics },
];

export const HOME_FIXTURES = { trending: { organic: market.slice(0, 6), paid: promoted.slice(0, 2), free: promoted.slice(2) }, market, hub, sold, live, vault, recommended, stories };
export type HomeFixtures = typeof HOME_FIXTURES;
