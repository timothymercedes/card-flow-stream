import { supabase } from "@/integrations/supabase/client";
import { BAZAAR_DEPARTMENTS } from "./bazaarDepartments";

export type BazaarStoreType = "independent" | "brand" | "pb_owned";

export const STORE_TYPE_LABEL: Record<BazaarStoreType, string> = {
  independent: "Independent",
  brand: "Official Brand",
  pb_owned: "Retail Partner Store",
};

export { BAZAAR_DEPARTMENTS };

/** Normalize a store name into a public URL slug (3-48 chars, a-z 0-9 dashes). */
export function slugifyStoreName(name: string): string {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48).replace(/-+$/g, "");
}

export function isValidStoreSlug(slug: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])$/.test(slug);
}

/** Lowest active variant price, or null when the product has no buyable variant. */
export function lowestPriceCents(variants: { price_cents: number; is_active?: boolean }[]): number | null {
  const prices = variants.filter((v) => v.is_active !== false).map((v) => v.price_cents);
  return prices.length ? Math.min(...prices) : null;
}

export const formatCents = (c: number) => `$${(c / 100).toFixed(2)}`;

const STORE_COLS = "id, slug, name, store_type, logo_url, cover_url, description, category, verification_status, shipping_policy, return_policy, processing_days, published_at";
const PRODUCT_HEAD = "id, store_id, title, department, images, brand, published_at";
const VARIANT_COLS = "product_id, price_cents, compare_at_cents, quantity, is_active, options";

/** Products per request. Large joined reads have hit the database statement timeout and blanked the feed. */
export const BAZAAR_PAGE_SIZE = 24;

type ProductHead = { id: string };
type Variant = { product_id: string; price_cents: number; compare_at_cents: number | null; quantity: number; is_active: boolean; options: unknown };

/** Attach each product's active variants with one bounded lookup; a failed price read leaves prices blank, not the feed empty. */
async function withVariants<T extends ProductHead>(rows: T[]): Promise<(T & { bazaar_product_variants: Variant[] })[]> {
  if (!rows.length) return [];
  const { data } = await supabase.from("bazaar_product_variants").select(VARIANT_COLS).in("product_id", rows.map((r) => r.id)).eq("is_active", true);
  const byId = new Map<string, Variant[]>();
  for (const v of (data ?? []) as Variant[]) byId.set(v.product_id, [...(byId.get(v.product_id) ?? []), v]);
  return rows.map((r) => ({ ...r, bazaar_product_variants: byId.get(r.id) ?? [] }));
}

export async function fetchActiveStores() {
  const { data, error } = await supabase.from("bazaar_stores").select(STORE_COLS).eq("status", "active").order("published_at", { ascending: false }).limit(48);
  if (error) throw error;
  return data ?? [];
}

/** True once the database has said it has no search step, so later searches in this tab do not ask again. */
let searchStepMissing = false;
/** For tests. */
export function resetBazaarSearchStep() { searchStepMissing = false; }
/**
 * Ids of the matching published products, newest first, from the database's search step
 * (release-candidates/bazaar-search-index). It returns only products the caller may already read. Null when the
 * step is not installed: the caller then searches the way it always has, so results are the same either way.
 */
async function searchProductIds(term: string, dept: string | undefined, limit: number, offset: number): Promise<string[] | null> {
  const clean = term.replace(/[%,()*_"\\]/g, " ").trim();
  const rpc = (supabase as { rpc?: unknown }).rpc;
  if (!clean || searchStepMissing || typeof rpc !== "function") return null;
  const { data, error } = await (supabase.rpc as any)("bazaar_search_product_ids", { _term: clean, _department: dept ?? null, _limit: limit, _offset: offset });
  if (error) {
    if (error.code === "PGRST202" || error.code === "42883") { searchStepMissing = true; return null; }
    throw error;
  }
  return ((data ?? []) as unknown[]).map(String);
}
/** The products for ids found by the search step, in the order found; the product row rules still apply to this read. */
async function productsInOrder(ids: string[]) {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("bazaar_products").select(PRODUCT_HEAD).eq("status", "published").in("id", ids);
  if (error) throw error;
  const rank = new Map(ids.map((id, i) => [id, i]));
  return withVariants(((data ?? []) as ProductHead[]).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0)));
}

/** One page of published products, newest first; `page` is a zero-based batch of BAZAAR_PAGE_SIZE. */
export async function fetchNewProducts(dept?: string, page = 0, search = "") {
  const from = Math.max(0, Math.trunc(page)) * BAZAAR_PAGE_SIZE;
  const filter = bazaarSearchFilter(search);
  if (filter) { const ids = await searchProductIds(search, dept, BAZAAR_PAGE_SIZE, from); if (ids) return productsInOrder(ids); }
  let q = supabase.from("bazaar_products").select(PRODUCT_HEAD).eq("status", "published")
    .order("published_at", { ascending: false }).range(from, from + BAZAAR_PAGE_SIZE - 1);
  if (dept) q = q.eq("department", dept);
  if (filter) q = q.or(filter);
  const { data, error } = await q;
  if (error) throw error;
  return withVariants((data ?? []) as ProductHead[]);
}

export type BazaarSort = "newest" | "price_asc" | "price_desc";
export type BazaarFilters = { sort?: BazaarSort; minCents?: number; maxCents?: number; inStock?: boolean; search?: string };
/** Variant rows read per price-ordered page; several variants can belong to one product. */
export const BAZAAR_PRICE_PAGE_ROWS = 96;

/** True when the shopper picked a price sort, price range or in-stock filter. */
export function usesPriceQuery(f: BazaarFilters) {
  return f.sort === "price_asc" || f.sort === "price_desc" || f.minCents !== undefined || f.maxCents !== undefined || !!f.inStock;
}

/** Unique product ids in first-seen order from price-ordered variant rows. */
export function uniqueProductIds(rows: { product_id: string }[]) {
  const seen = new Set<string>(); const out: string[] = [];
  for (const r of rows) if (!seen.has(r.product_id)) { seen.add(r.product_id); out.push(r.product_id); }
  return out;
}

/** Price-ordered batches read in one request while a department or search leaves a batch with too few matches. */
export const BAZAAR_PRICE_MAX_BATCHES = 6;
/** Matches that are enough to show before the shopper scrolls for more. */
export const BAZAAR_PRICE_ENOUGH = 12;

/**
 * One page of published products with sorting and filters. Price sort/range and stock read the
 * variants table first (a joined read times out), then load those products keeping price order.
 * A department or search narrows each price-ordered batch after it is read, so one batch can hold no match at all:
 * the next batches are read in the same request (bounded) until there is something to show. `next` is the batch
 * to ask for afterwards, so nothing is skipped or read twice.
 */
export async function fetchBazaarProducts(dept: string | undefined, page: number, f: BazaarFilters) {
  const first = Math.max(0, Math.trunc(page));
  if (!usesPriceQuery(f)) { const items = await fetchNewProducts(dept, first, f.search); return { items, more: items.length >= BAZAAR_PAGE_SIZE, next: first + 1 }; }
  const filter = bazaarSearchFilter(f.search ?? "");
  const narrowed = !!dept || !!filter;
  const found = new Map<string, ProductHead>();
  let batch = first, more = true;
  do {
    const from = batch * BAZAAR_PRICE_PAGE_ROWS;
    let vq = supabase.from("bazaar_product_variants").select("product_id, price_cents").eq("is_active", true);
    if (f.minCents !== undefined) vq = vq.gte("price_cents", f.minCents);
    if (f.maxCents !== undefined) vq = vq.lte("price_cents", f.maxCents);
    if (f.inStock) vq = vq.gt("quantity", 0);
    vq = f.sort === "newest" || !f.sort ? vq.order("created_at", { ascending: false }) : vq.order("price_cents", { ascending: f.sort === "price_asc" });
    const { data: vrows, error } = await vq.range(from, from + BAZAAR_PRICE_PAGE_ROWS - 1);
    if (error) throw error;
    const ids = uniqueProductIds((vrows ?? []) as { product_id: string }[]).filter((id) => !found.has(id));
    more = (vrows ?? []).length >= BAZAAR_PRICE_PAGE_ROWS;
    batch += 1;
    if (!ids.length) continue;
    let pq = supabase.from("bazaar_products").select(PRODUCT_HEAD).eq("status", "published").in("id", ids);
    if (dept) pq = pq.eq("department", dept);
    if (filter) pq = pq.or(filter);
    const { data, error: pErr } = await pq;
    if (pErr) throw pErr;
    const rank = new Map(ids.map((id, i) => [id, i]));
    for (const p of ((data ?? []) as ProductHead[]).sort((x, y) => (rank.get(x.id) ?? 0) - (rank.get(y.id) ?? 0))) found.set(p.id, p);
  } while (narrowed && more && found.size < BAZAAR_PRICE_ENOUGH && batch - first < BAZAAR_PRICE_MAX_BATCHES);
  return { items: await withVariants([...found.values()]), more, next: batch };
}

/** Shared quoted search expression; punctuation cannot become PostgREST operators. */
export function bazaarSearchFilter(term: string): string | null {
  const clean = term.replace(/[%,()*_"\\]/g, " ").trim();
  if (!clean) return null;
  const like = `"%${clean}%"`;
  return `title.ilike.${like},brand.ilike.${like},department.ilike.${like}`;
}

/** Search published Bazaar products by title, brand or department (public safe columns only). */
export async function searchBazaarProducts(term: string, limit = 12) {
  const filter = bazaarSearchFilter(term);
  if (!filter) return [];
  const ids = await searchProductIds(term, undefined, Math.min(Math.max(limit, 1), 60), 0);
  if (ids) return productsInOrder(ids);
  const { data, error } = await supabase.from("bazaar_products").select(PRODUCT_HEAD).eq("status", "published")
    .or(filter).order("published_at", { ascending: false }).limit(limit);
  if (error) throw error;
  return withVariants((data ?? []) as ProductHead[]);
}

export async function fetchStoreBySlug(slug: string) {
  const { data, error } = await supabase.from("bazaar_stores").select(STORE_COLS).eq("slug", slug).eq("status", "active").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const { data: products, error: pErr } = await supabase.from("bazaar_products").select(PRODUCT_HEAD).eq("store_id", data.id).eq("status", "published")
    .order("published_at", { ascending: false }).limit(60);
  if (pErr) throw pErr;
  return { store: data, products: await withVariants((products ?? []) as ProductHead[]) };
}

/** Parse "Size: M, Color: Black" into { Size: "M", Color: "Black" }. Bare text becomes { Option: text }. */
export function parseVariantOptions(label: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of label.split(",").map((p) => p.trim()).filter(Boolean)) {
    const i = part.indexOf(":");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    else out.Option = part;
  }
  return out;
}

/** Convert a dollar string to whole cents; null when not a valid non-negative amount. */
export function dollarsToCents(v: string): number | null {
  const s = v.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}
