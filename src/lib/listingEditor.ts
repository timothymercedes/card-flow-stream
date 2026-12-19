// Shared rules for the Create and Edit Listing editor (pure, client-safe). The database still refuses
// anything a protected listing may not change; these rules decide what the editor offers and saves.
import type { ProductDetails } from "./marketplaceDepartments";
import { vehicleLockProblem } from "./vehicleLock";
import { classificationProblem, listingDepartment, validateProductDetails } from "./marketplaceDepartments";
import { listingAvailability, type AvailabilityState } from "./listingAvailability";
import { validateListingPhotos } from "./listingPhotos";
import { validateLot, validateStock } from "./bulkLots";
import { certificateNumber, CERT_GRADERS, type CertificateGrader } from "./grading";
import type { CardShipOption } from "./shippingRules";
import { storedCategory } from "./homeHeroLinks";

export type CardCondition = "NM" | "LP" | "MP" | "Damaged";
export type ShipMode = "recommended" | "carrier" | "free" | "flat";
export type ShipPreset = "stamp" | "pwe" | "bubble" | "small_box";
export type Fulfillment = "shipping" | "pickup" | "both";
export const FULFILLMENT_LABEL: Record<Fulfillment, string> = { shipping: "Shipping only", pickup: "Local pickup only", both: "Shipping and local pickup" };
export const EDITOR_SECTIONS = [
  { id: "details", label: "Item Details" }, { id: "photos", label: "Photos" }, { id: "pricing", label: "Pricing & Selling" },
  { id: "delivery", label: "Delivery" }, { id: "specifics", label: "Item Specifics" }, { id: "settings", label: "Listing Settings" },
] as const;
export type EditorSection = (typeof EDITOR_SECTIONS)[number]["id"];
export const LISTING_DURATIONS = ["7", "14", "30"] as const;

export type ListingForm = {
  title: string; desc: string; department: string; category: string; condition: CardCondition | ""; productDetails: ProductDetails;
  tcgSet: string; tcgNumber: string; tcgYear: string; photos: string[]; certificate: { grader: CertificateGrader; cert: string };
  buyNow: boolean; auction: boolean; offers: boolean; trades: boolean; tradeCardId: string;
  buyNowPrice: string; auctionStart: string; auctionDays: string; auctionEndsAt: string; reservePrice: string; stock: string;
  shippingPrice: string; shippingPreset: ShipPreset; weightOz: string; dims: { l: string; w: string; h: string }; shipMode: ShipMode; cardShip: CardShipOption;
  /** The seller says the packed envelope for this card is stiff and will not bend. */
  envelopeStiff: boolean;
  durationDays: string; extend: boolean; fulfillment: Fulfillment; pickupPlaceId: string;
};

export function emptyListingForm(): ListingForm {
  return {
    title: "", desc: "", department: "collectibles", category: "pokemon", condition: "NM", productDetails: {},
    tcgSet: "", tcgNumber: "", tcgYear: "", photos: [], certificate: { grader: "PSA", cert: "" },
    buyNow: true, auction: false, offers: false, trades: false, tradeCardId: "",
    buyNowPrice: "", auctionStart: "", auctionDays: "3", auctionEndsAt: "", reservePrice: "", stock: "1",
    shippingPrice: "0", shippingPreset: "bubble", weightOz: "4", dims: { l: "", w: "", h: "" }, shipMode: "carrier", cardShip: "standard", envelopeStiff: false,
    durationDays: "30", extend: false, fulfillment: "shipping", pickupPlaceId: "",
  };
}

export type ListingRow = {
  id: string; seller_id?: string; title: string; description: string | null; image_url: string | null; back_image_url: string | null;
  price: number | null; buy_now_price: number | null; current_bid: number | null; starting_bid: number | null; reserve_price: number | null;
  listing_type: string; is_auction: boolean; accepts_offers: boolean; accepts_trades?: boolean | null; vault_card_id?: string | null;
  expires_at: string; auction_ends_at: string | null; auction_status: string; visibility?: string | null; created_at?: string;
  closed_at?: string | null; closed_by?: string | null; closed_winner_id?: string | null; quantity?: number | null; sold_count?: number | null;
  shipping_price: number | null; shipping_preset?: string | null; weight_oz?: number | null; length_in?: number | null; width_in?: number | null; height_in?: number | null;
  category: string | null; condition: string | null; department: string | null; product_details: ProductDetails | null;
  tcg_set: string | null; tcg_number: string | null; tcg_year: string | null; top_bidder_id?: string | null; channel?: string | null;
};

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const num = (v: string) => (v.trim() === "" ? NaN : Number(v));

/** The 2–10 real photos of a listing; older listings only have the front and back columns. */
export function listingPhotos(row: Pick<ListingRow, "image_url" | "back_image_url" | "product_details">): string[] {
  const saved = (row.product_details as Record<string, unknown> | null)?.["photos"];
  if (Array.isArray(saved) && saved.length) return saved.filter((u): u is string => typeof u === "string").slice(0, 10);
  return [row.image_url, row.back_image_url].filter((u): u is string => !!u);
}

export function formFromListing(row: ListingRow): ListingForm {
  const base = emptyListingForm();
  const { photos: _p, shipping_mode, card_shipping, envelope_stiff, grading_cert_number, ...details } = (row.product_details ?? {}) as Record<string, string>;
  const department = listingDepartment(row);
  const grader = CERT_GRADERS.includes(details["grading_company"] as CertificateGrader) ? (details["grading_company"] as CertificateGrader) : "PSA";
  const fixed = Number(row.price ?? row.buy_now_price ?? 0);
  const preset = ["stamp", "pwe", "bubble", "small_box"].includes(str(row.shipping_preset)) ? (row.shipping_preset as ShipPreset) : base.shippingPreset;
  const flat = Number(row.shipping_price ?? 0);
  return {
    ...base,
    title: row.title ?? "", desc: row.description ?? "", department,
    category: department === "collectibles" ? storedCategory(row.category) ?? "pokemon" : row.category ?? department,
    condition: (["NM", "LP", "MP", "Damaged"].includes(str(row.condition)) ? row.condition : "") as CardCondition | "",
    productDetails: details, tcgSet: row.tcg_set ?? "", tcgNumber: row.tcg_number ?? "", tcgYear: row.tcg_year ?? "",
    photos: listingPhotos(row), certificate: { grader, cert: grading_cert_number ?? "" },
    buyNow: fixed > 0, auction: !!row.is_auction, offers: !!row.accepts_offers, trades: !!row.accepts_trades, tradeCardId: row.vault_card_id ?? "",
    buyNowPrice: fixed > 0 ? String(fixed) : "", auctionStart: str(row.starting_bid), auctionEndsAt: row.auction_ends_at ?? "", reservePrice: str(row.reserve_price),
    stock: String(Math.max(1, Number(row.quantity ?? 1))),
    shippingPrice: String(flat), shippingPreset: preset, weightOz: row.weight_oz ? String(row.weight_oz) : base.weightOz,
    dims: { l: str(row.length_in), w: str(row.width_in), h: str(row.height_in) },
    shipMode: (["recommended", "carrier", "free", "flat"].includes(str(shipping_mode)) ? shipping_mode : flat > 0 ? "flat" : "carrier") as ShipMode,
    cardShip: (["standard", "tracked", "free"].includes(str(card_shipping)) ? card_shipping : "standard") as CardShipOption,
    envelopeStiff: (envelope_stiff as unknown) === true,
  };
}

export type ListingLocks = {
  state: AvailabilityState;
  /** Bids exist: price, selling methods, auction end and reserve can no longer change. */
  hasBids: boolean;
  /** Sold, reserved for an accepted offer or cancelled: nothing can be edited. */
  closed: boolean;
  /** Items already sold from this listing: stock cannot go below it. */
  sold: number;
};
export function listingLocks(row: ListingRow, now = Date.now()): ListingLocks {
  const state = listingAvailability(row, now);
  const hasBids = !!row.is_auction && (!!row.top_bidder_id || Number(row.current_bid ?? 0) > Number(row.starting_bid ?? 0));
  return { state, hasBids, closed: state === "sold" || state === "reserved" || state === "cancelled", sold: Math.max(0, Number(row.sold_count ?? 0)) };
}

export type FormProblem = { section: EditorSection; message: string };
export type ValidateContext = {
  mode: "create" | "edit"; locks?: ListingLocks; tradeCardIds?: string[];
  /** Local Pickup is open for this seller and the chosen place is one of theirs. */
  pickupOpen: boolean; pickupPlaceIds: string[]; draft?: boolean; now?: number;
  /** The Owner has opened vehicle sales. Absent or false: complete vehicles cannot be listed. */
  vehiclesOpen?: boolean;
};

/** The first thing that stops this listing from being saved, with the section to show; null when it is ready. */
export function validateListingForm(f: ListingForm, ctx: ValidateContext): FormProblem | null {
  const at = (section: EditorSection, message: string): FormProblem => ({ section, message });
  if (ctx.locks?.closed) return at("details", "This listing has a sale in progress or is closed, so it can't be changed.");
  if (!f.title.trim()) return at("details", "Add a title");
  const locked = vehicleLockProblem({ department: f.department, title: f.title, description: f.desc, product_details: f.productDetails }, !!ctx.vehiclesOpen);
  if (locked) return at("details", locked);
  if (ctx.draft) return null;
  if (!f.desc.trim()) return at("details", "Add a description");
  if (!f.category) return at("details", "Pick a category");
  const unclassified = classificationProblem(f.department, f.category, f.productDetails);
  if (unclassified) return at("details", unclassified);
  if (f.department !== "collectibles" && !f.productDetails["condition"]) return at("details", "Select a product condition");
  if (f.department === "collectibles" && !f.condition) return at("details", "Select a condition (NM, LP, MP or Damaged)");
  const lot = validateLot(f.productDetails);
  if (lot) return at("details", lot);
  const photo = validateListingPhotos(f.photos);
  if (photo) return at("photos", photo);
  const methods = { buyNow: f.buyNow, auction: f.auction, offers: f.offers, trades: f.trades };
  if (!f.buyNow && !f.auction && !f.offers && !f.trades) return at("pricing", "Pick at least one way to sell");
  if (f.buyNow && !(num(f.buyNowPrice) > 0)) return at("pricing", "Set a Buy Now price greater than $0");
  if (f.auction && !(num(f.auctionStart) > 0)) return at("pricing", "Set a starting bid greater than $0");
  if (f.auction && f.reservePrice.trim() && !(num(f.reservePrice) >= num(f.auctionStart))) return at("pricing", "The reserve price can't be lower than the starting bid");
  if (f.auction && ctx.mode === "edit" && !ctx.locks?.hasBids) {
    const ends = Date.parse(f.auctionEndsAt);
    if (!f.auctionEndsAt || Number.isNaN(ends)) return at("pricing", "Set an auction end date and time");
    if (ends <= (ctx.now ?? Date.now())) return at("pricing", "The auction end must be in the future");
  }
  if (f.trades && ctx.mode === "create" && (!f.tradeCardId || !(ctx.tradeCardIds ?? []).includes(f.tradeCardId))) return at("pricing", "Choose the public, trade-enabled Vault item for this listing");
  const stock = validateStock(f.stock, methods);
  if (stock) return at("pricing", stock);
  if (ctx.locks && Number(f.stock) < ctx.locks.sold) return at("pricing", `Stock can't be lower than the ${ctx.locks.sold} already sold`);
  if (f.fulfillment !== "shipping") {
    if (!ctx.pickupOpen) return at("delivery", "Local pickup isn't open yet, so this listing must offer shipping only");
    if (!f.pickupPlaceId || !ctx.pickupPlaceIds.includes(f.pickupPlaceId)) return at("delivery", "Choose one of your saved pickup places");
  }
  if (f.department === "collectibles" && f.certificate.cert.trim() && !certificateNumber(f.certificate.cert)) return at("specifics", "Enter a valid grading certificate number");
  const details = validateProductDetails(f.productDetails, f.department);
  if (details) return at("specifics", details);
  return null;
}

/** product_details as saved: seller details, the photos, how it ships and one grading record (no duplicate fields). */
export function savedProductDetails(f: ListingForm, isCard: boolean): Record<string, unknown> {
  const { grading_company: _g, grading_cert_number: _c, ...details } = f.productDetails;
  const cert = f.department === "collectibles" ? f.certificate.cert.trim() : "";
  // One grading record: the company is kept only when the item has a grade or a certificate.
  const graded = f.department === "collectibles" && (cert || (details["grade"] ?? "").trim());
  return {
    ...details, photos: f.photos,
    shipping_mode: isCard ? (f.cardShip === "free" ? "free" : "carrier") : f.shipMode,
    ...(isCard ? { card_shipping: f.cardShip } : {}),
    // Only an envelope can be stiff; a tracked mailer or seller-paid shipping never carries the flag.
    ...(isCard && f.cardShip === "standard" && f.envelopeStiff ? { envelope_stiff: true } : {}),
    ...(graded ? { grading_company: f.certificate.grader } : {}),
    ...(cert ? { grading_cert_number: cert } : {}),
  };
}

/** What the buyer is charged per the seller's own flat price. Single cards and carrier or free shipping never use a typed amount. */
export function savedShippingPrice(f: ListingForm, isCard: boolean): number {
  if (isCard || f.shipMode === "free" || f.shipMode === "carrier") return 0;
  const n = Number(f.shippingPrice);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function shared(f: ListingForm, isCard: boolean) {
  const cards = f.department === "collectibles";
  return {
    title: f.title.trim(), description: f.desc, image_url: f.photos[0] ?? null, back_image_url: f.photos[1] ?? null,
    tcg_number: cards ? f.tcgNumber.trim() || null : null, tcg_set: cards ? f.tcgSet.trim() || null : null, tcg_year: cards ? f.tcgYear.trim() || null : null,
    department: f.department, product_details: savedProductDetails(f, isCard), category: f.category,
    condition: cards ? f.condition || null : null,
    shipping_price: savedShippingPrice(f, isCard), shipping_preset: f.shippingPreset,
    weight_oz: Number(f.weightOz) || null, length_in: Number(f.dims.l) || null, width_in: Number(f.dims.w) || null, height_in: Number(f.dims.h) || null,
  };
}
const primaryType = (f: ListingForm, fallback = "buy_now") => (f.auction ? "auction" : f.buyNow ? "buy_now" : f.offers ? "offer" : fallback);

/** A new listing always starts hidden; publishing goes through the safety review. */
export function listingInsertRow(f: ListingForm, sellerId: string, isCard: boolean, now = Date.now()) {
  const days = (LISTING_DURATIONS as readonly string[]).includes(f.durationDays) ? Number(f.durationDays) : 30;
  return {
    seller_id: sellerId, channel: "marketplace", visibility: "draft", ...shared(f, isCard),
    listing_type: primaryType(f), is_auction: f.auction, accepts_offers: f.offers, accepts_trades: f.trades,
    vault_card_id: f.trades ? f.tradeCardId : null,
    starting_bid: f.auction ? Number(f.auctionStart) : null, current_bid: f.auction ? Number(f.auctionStart) : null,
    reserve_price: f.auction && f.reservePrice.trim() ? Number(f.reservePrice) : null,
    price: f.buyNow ? Number(f.buyNowPrice) : null, buy_now_price: f.buyNow ? Number(f.buyNowPrice) : null,
    quantity: Number(f.stock) || 1,
    auction_ends_at: f.auction ? new Date(now + (Number(f.auctionDays) || 3) * 86_400_000).toISOString() : null,
    expires_at: new Date(now + days * 86_400_000).toISOString(),
  };
}

/** Changes for an existing listing. Once bidding has started the price, selling methods and auction terms are left exactly as they are. */
export function listingUpdateRow(f: ListingForm, original: ListingRow, isCard: boolean, locks: ListingLocks, now = Date.now()) {
  const update: Record<string, unknown> = { ...shared(f, isCard) };
  if (f.extend) update["expires_at"] = new Date(now + 30 * 86_400_000).toISOString();
  if (locks.hasBids) return update;
  update["listing_type"] = primaryType(f, original.listing_type);
  update["is_auction"] = f.auction;
  update["accepts_offers"] = f.offers;
  update["price"] = f.buyNow ? Number(f.buyNowPrice) : null;
  update["buy_now_price"] = f.buyNow ? Number(f.buyNowPrice) : null;
  update["quantity"] = Math.max(locks.sold, Number(f.stock) || 1);
  if (f.auction) {
    update["starting_bid"] = Number(f.auctionStart);
    update["current_bid"] = Number(f.auctionStart);
    update["reserve_price"] = f.reservePrice.trim() ? Number(f.reservePrice) : null;
    update["auction_ends_at"] = new Date(f.auctionEndsAt).toISOString();
    update["auction_status"] = "active";
  } else {
    update["auction_ends_at"] = null; update["starting_bid"] = null; update["current_bid"] = null; update["reserve_price"] = null;
  }
  return update;
}

export const isFormEmpty = (f: ListingForm) => !f.title.trim() && !f.desc.trim() && f.photos.length === 0 && !f.buyNowPrice && !f.auctionStart;
