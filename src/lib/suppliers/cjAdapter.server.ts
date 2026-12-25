/**
 * CJdropshipping Open API v2.0 adapter (server-only; never import from browser code).
 * Safety: order creation is blocked unless the caller switched ordering on (CJ_ORDERS_ENABLED === "true", or the
 * Owner's automatic fulfillment), and paying from the CJ balance is blocked unless the caller switched payments on,
 * which only automatic fulfillment does, after the database has reserved the exact amount.
 */
import { SupplierError, type SupplierAdapter, type SupplierOrderPayload, type SupplierProductDetail, type ShippingQuote, type SupplierStock } from "./types";

export const CJ_DEFAULT_BASE = "https://developers.cjdropshipping.com/api2.0";
type Fetch = typeof fetch;
export type StoredTokens = { access: string; accessExp: number; refresh: string; refreshExp: number };
/** Shared persistent store so all server copies reuse one CJ sign-in. */
export type TokenStore = { load(): Promise<StoredTokens | null>; claim(owner: string): Promise<boolean>; save(owner: string, t: StoredTokens, via: string): Promise<boolean> };
export type CJConfig = { apiKey: string; tokenStore?: TokenStore; baseUrl?: string; ordersEnabled?: boolean; paymentsEnabled?: boolean; sandbox?: boolean; fetchImpl?: Fetch; now?: () => number; sleep?: (ms: number) => Promise<void>; maxRetries?: number; minIntervalMs?: number; log?: (event: string, details: Record<string, unknown>) => void };
type Tokens = { access: string; accessExp: number; refresh: string; refreshExp: number };
type CJEnvelope<T> = { code?: number; result?: boolean; success?: boolean; message?: string; data: T; requestId?: string };
export type CJOrderState = { status: string; amountCents: number | null; paymentGroupRef: string | null; trackingNumber: string | null; carrier: string | null };
export type CJPaymentQuote = { result: number; payRef: string | null; chargeCents: number | null };
/** What CJ answered to a balance payment. Anything else is thrown: the outcome is then unknown and must be looked up. */
export type CJPayOutcome = "paid" | "insufficient_funds" | "restricted" | "not_unpaid";

export const toCents = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.split("--")[0]) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};
const parseExp = (v: unknown, fallback: number) => { const t = typeof v === "string" ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : fallback; };
const REDACT = /(apiKey|accessToken|refreshToken|CJ-Access-Token|phone|address|name)/i;
export function redact(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, REDACT.test(k) ? "[redacted]" : v]));
}

/** CJ gives option names as "Color-Size" and values as "Black-XL"; pair them, falling back to one Option. */
export function parseVariantOptions(keys: unknown, value: unknown): Record<string, string> {
  if (typeof value !== "string" || !value.trim()) return {};
  const names = typeof keys === "string" ? keys.split("-").map((k) => k.trim()).filter(Boolean) : [];
  const vals = value.split("-").map((v) => v.trim());
  if (names.length > 1 && names.length === vals.length) return Object.fromEntries(names.map((n, i) => [n.slice(0, 40), vals[i].slice(0, 80)]));
  return { [(names.length === 1 ? names[0] : "Option").slice(0, 40)]: value.trim().slice(0, 80) };
}

export class CJDropshippingAdapter implements SupplierAdapter {
  readonly kind = "cj" as const;
  private tokens: Tokens | null = null;
  private authInFlight: Promise<string> | null = null;
  private readonly f: Fetch; private readonly now: () => number; private readonly sleep: (ms: number) => Promise<void>;
  private readonly base: string; private readonly maxRetries: number;
  constructor(private readonly cfg: CJConfig) {
    if (!cfg.apiKey?.trim()) throw new SupplierError("CJ API key is not configured.", "config");
    this.f = cfg.fetchImpl ?? ((input, init) => fetch(input, init)); this.now = cfg.now ?? Date.now; // fetch wrapped: workerd rejects unbound fetch
    this.sleep = cfg.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.base = (cfg.baseUrl ?? CJ_DEFAULT_BASE).replace(/\/+$/, ""); this.maxRetries = cfg.maxRetries ?? 3;
  }
  private nextAt = 0;
  /** CJ allows about one request per second per account; space calls out instead of hitting 429s. */
  private async pace() { const gap = this.cfg.minIntervalMs ?? 0; if (!gap) return; const wait = this.nextAt - this.now(); if (wait > 0) await this.sleep(wait); this.nextAt = Math.max(this.now(), this.nextAt) + gap; }
  private log(event: string, d: Record<string, unknown> = {}) { (this.cfg.log ?? ((e, x) => console.info(`[cj] ${e}`, x)))(event, redact(d)); }

  private async raw<T>(path: string, init: RequestInit, auth: string | null, retries = this.maxRetries): Promise<CJEnvelope<T>> {
    let attempt = 0;
    for (;;) {
      await this.pace();
      const headers = new Headers(init.headers); headers.set("Content-Type", "application/json");
      if (auth) headers.set("CJ-Access-Token", auth);
      let res: Response;
      try { res = await this.f(`${this.base}${path}`, { ...init, headers, signal: init.signal ?? AbortSignal.timeout(15_000) }); }
      catch (e) {
        if (attempt++ < retries) { await this.sleep(250 * 2 ** attempt); continue; }
        throw new SupplierError(`CJ network error: ${(e as Error).message}`, "upstream", true);
      }
      if (res.status === 429 || res.status >= 500) {
        if (attempt++ < retries) { this.log("retry", { path, status: res.status, attempt }); await this.sleep(250 * 2 ** attempt); continue; }
        throw new SupplierError(`CJ unavailable (${res.status})`, res.status === 429 ? "rate_limited" : "upstream", true, res.status);
      }
      let body: CJEnvelope<T>;
      try { body = await res.json() as CJEnvelope<T>; } catch { throw new SupplierError("CJ returned invalid JSON", "invalid_response", false, res.status); }
      if (res.status === 401 || body.code === 1600001 || body.code === 1600003) throw new SupplierError(body.message ?? "CJ authorization failed", "auth", false, res.status);
      if (body.code === 1600200 || body.code === 429) throw new SupplierError(body.message ?? "CJ rate limit", "rate_limited", true);
      // The cart and payment-generation steps answer with "success" instead of "code"/"result".
      const accepted = body.code === undefined ? body.success === true : body.code === 200 && body.result !== false;
      if (!res.ok || !accepted) { const err = new SupplierError(body.message || `CJ error ${body.code ?? "unknown"}`, "upstream", false, res.status); if (typeof body.code === "number") err.supplierCode = body.code; throw err; }
      return body;
    }
  }

  /** Returns a valid access token, refreshing or re-authenticating once (deduplicated across callers). */
  async getAccessToken(): Promise<string> {
    const t = this.tokens, skew = 5 * 60_000;
    if (t && t.accessExp - skew > this.now()) return t.access;
    if (this.authInFlight) return this.authInFlight;
    this.authInFlight = (async () => {
      try {
        if (this.cfg.tokenStore) return await this.viaStore(this.cfg.tokenStore, skew);
        if (t && t.refreshExp - skew > this.now()) {
          try { return this.store((await this.raw<Record<string, unknown>>("/v1/authentication/refreshAccessToken", { method: "POST", body: JSON.stringify({ refreshToken: t.refresh }) }, null)).data, "refresh"); }
          catch (e) { this.log("refresh_failed", { message: (e as Error).message }); }
        }
        return this.store((await this.raw<Record<string, unknown>>("/v1/authentication/getAccessToken", { method: "POST", body: JSON.stringify({ apiKey: this.cfg.apiKey }) }, null)).data, "login");
      } finally { this.authInFlight = null; }
    })();
    return this.authInFlight;
  }
  private async exchange(current: Tokens | null, skew: number): Promise<string> {
    if (current && current.refreshExp - skew > this.now()) {
      try { return this.store((await this.raw<Record<string, unknown>>("/v1/authentication/refreshAccessToken", { method: "POST", body: JSON.stringify({ refreshToken: current.refresh }) }, null)).data, "refresh"); }
      catch (e) { this.log("refresh_failed", { message: (e as Error).message }); }
    }
    return this.store((await this.raw<Record<string, unknown>>("/v1/authentication/getAccessToken", { method: "POST", body: JSON.stringify({ apiKey: this.cfg.apiKey }) }, null)).data, "login");
  }
  /** Shared-store path: reuse saved tokens; otherwise only the lock holder signs in/refreshes, others wait and reuse. */
  private async viaStore(st: TokenStore, skew: number): Promise<string> {
    const owner = crypto.randomUUID();
    for (let i = 0; i < 40; i++) {
      const saved = await st.load();
      if (saved && saved.accessExp - skew > this.now()) { this.tokens = saved; return saved.access; }
      if (await st.claim(owner)) {
        const token = await this.exchange(saved, skew);
        if (!(await st.save(owner, this.tokens!, this.lastVia))) this.log("token_save_lost_lock", {});
        return token;
      }
      await this.sleep(750);
    }
    throw new SupplierError("Timed out waiting for another CJ sign-in to finish.", "rate_limited", true);
  }
  private lastVia = "login";
  private store(d: Record<string, unknown>, via: string): string {
    if (typeof d?.accessToken !== "string" || typeof d?.refreshToken !== "string") throw new SupplierError("CJ token response missing tokens", "invalid_response");
    const n = this.now();
    this.tokens = { access: d.accessToken, refresh: d.refreshToken, accessExp: parseExp(d.accessTokenExpiryDate, n + 14 * 864e5), refreshExp: parseExp(d.refreshTokenExpiryDate, n + 179 * 864e5) };
    this.lastVia = via;
    this.log("token_obtained", { via, sandbox: !!this.cfg.sandbox });
    return d.accessToken;
  }
  private async call<T>(path: string, init: RequestInit = { method: "GET" }, retries = this.maxRetries): Promise<T> {
    try { return (await this.raw<T>(path, init, await this.getAccessToken(), retries)).data; }
    catch (e) {
      if (e instanceof SupplierError && e.code === "auth" && this.tokens) { this.tokens = null; return (await this.raw<T>(path, init, await this.getAccessToken(), retries)).data; }
      throw e;
    }
  }

  /** Forces a refresh-token exchange (used by the admin Test Connection check). Never returns token values. */
  async verifyRefresh(): Promise<{ loggedIn: boolean; refreshed: boolean }> {
    await this.getAccessToken();
    const t = this.tokens!;
    const d = (await this.raw<Record<string, unknown>>("/v1/authentication/refreshAccessToken", { method: "POST", body: JSON.stringify({ refreshToken: t.refresh }) }, null)).data;
    this.store(d, "refresh");
    const st = this.cfg.tokenStore;
    if (st) { const owner = crypto.randomUUID(); if (await st.claim(owner)) await st.save(owner, this.tokens!, "refresh"); }
    return { loggedIn: true, refreshed: true };
  }

  async testConnection() {
    try { await this.getAccessToken(); return { ok: true, message: this.cfg.sandbox ? "Connected (sandbox mode)" : "Connected" }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  }

  /** Product List V2 (Elasticsearch-backed). */
  async searchProducts(p: { keyword?: string; categoryId?: string; page?: number; pageSize?: number; countryCode?: string }) {
    const q = new URLSearchParams({ page: String(Math.max(1, p.page ?? 1)), size: String(Math.min(100, Math.max(1, p.pageSize ?? 20))) });
    if (p.keyword?.trim()) q.set("keyWord", p.keyword.trim().slice(0, 200));
    if (p.categoryId) q.set("categoryId", p.categoryId);
    if (p.countryCode) q.set("countryCode", p.countryCode);
    const d = await this.call<{ totalRecords?: number; content?: { productList?: Record<string, unknown>[] }[] }>(`/v2/product/listV2?${q}`);
    const list = (d?.content ?? []).flatMap((c) => c.productList ?? []);
    return { total: Number(d?.totalRecords ?? list.length), items: list.map((x) => ({ ref: String(x.id ?? x.pid ?? ""), title: String(x.nameEn ?? x.productNameEn ?? ""), imageUrl: (x.bigImage ?? x.productImage ?? null) as string | null, costCents: toCents(x.sellPrice), categoryName: (x.threeCategoryName ?? x.categoryName ?? null) as string | null })).filter((x) => x.ref) };
  }

  async getProductDetail(ref: string): Promise<SupplierProductDetail> {
    if (!ref) throw new SupplierError("Product reference required", "not_found");
    const d = await this.call<Record<string, unknown>>(`/v1/product/query?pid=${encodeURIComponent(ref)}`);
    if (!d) throw new SupplierError("CJ product not found", "not_found");
    const imgs = Array.isArray(d.productImageSet) ? d.productImageSet as string[] : typeof d.productImage === "string" ? [d.productImage] : [];
    const variants = (Array.isArray(d.variants) ? d.variants as Record<string, unknown>[] : []).map((v) => {
      const cost = toCents(v.variantSellPrice);
      return cost == null ? null : { vid: String(v.vid), sku: (v.variantSku ?? null) as string | null, name: (v.variantNameEn ?? null) as string | null, costCents: cost, weightGrams: typeof v.variantWeight === "number" ? v.variantWeight : null, options: parseVariantOptions(d.productKeyEn, v.variantKey), imageUrl: typeof v.variantImage === "string" ? v.variantImage : null };
    }).filter((v): v is NonNullable<typeof v> => !!v);
    return { ref: String(d.pid ?? ref), title: String(d.productNameEn ?? ""), description: (d.description ?? null) as string | null, images: imgs, categoryName: (d.categoryName ?? null) as string | null, variants };
  }

  /** Full category tree flattened to leaf (third-level) categories with their parents' names. */
  async getCategories(): Promise<{ id: string; name: string; parent: string; top: string; topId: string }[]> {
    const d = await this.call<Record<string, unknown>[]>("/v1/product/getCategory");
    const out: { id: string; name: string; parent: string; top: string; topId: string }[] = [];
    for (const l1 of d ?? []) for (const l2 of (l1.categoryFirstList as Record<string, unknown>[]) ?? []) for (const l3 of (l2.categorySecondList as Record<string, unknown>[]) ?? [])
      out.push({ id: String(l3.categoryId), name: String(l3.categoryName ?? ""), parent: String(l2.categorySecondName ?? ""), top: String(l1.categoryFirstName ?? ""), topId: String(l1.categoryFirstId ?? "") });
    return out;
  }

  /** Per-variant inventory for a whole product in one call (country = warehouse location). */
  async getInventoryByPid(pid: string): Promise<{ vid: string; byCountry: Record<string, number> }[]> {
    const d = await this.call<{ variantInventories?: { vid: string; inventory?: { countryCode?: string; totalInventory?: number }[] }[] }>(`/v1/product/stock/getInventoryByPid?pid=${encodeURIComponent(pid)}`);
    return (d?.variantInventories ?? []).map((v) => {
      const byCountry: Record<string, number> = {};
      for (const i of v.inventory ?? []) {
        const country = String(i.countryCode ?? "??");
        byCountry[country] = (byCountry[country] ?? 0) + Math.max(0, Number(i.totalInventory ?? 0) || 0);
      }
      return { vid: String(v.vid), byCountry };
    });
  }

  async getStock(vid: string): Promise<SupplierStock[]> {
    const d = await this.call<Record<string, unknown>[]>(`/v1/product/stock/queryByVid?vid=${encodeURIComponent(vid)}`);
    return (d ?? []).map((s) => ({ vid, warehouse: (s.areaEn ?? null) as string | null, countryCode: (s.countryCode ?? null) as string | null, quantity: Math.max(0, Number(s.storageNum ?? s.totalInventoryNum ?? 0) || 0) }));
  }

  async calculateShipping(p: { startCountryCode: string; endCountryCode: string; zip?: string; products: { vid: string; quantity: number }[] }): Promise<ShippingQuote[]> {
    if (!p.products.length) throw new SupplierError("At least one product is required", "not_found");
    const d = await this.call<Record<string, unknown>[]>("/v1/logistic/freightCalculate", { method: "POST", body: JSON.stringify({ startCountryCode: p.startCountryCode, endCountryCode: p.endCountryCode, zip: p.zip, products: p.products }) });
    return (d ?? []).map((q) => { const days = String(q.logisticAging ?? "").match(/(\d+)\D+(\d+)/); const cost = toCents(q.logisticPrice);
      return cost == null ? null : { method: String(q.logisticName), costCents: cost, minDays: days ? Number(days[1]) : null, maxDays: days ? Number(days[2]) : null }; }).filter((q): q is ShippingQuote => !!q);
  }

  /** Creates an UNPAID CJ order (payType 3 = create only). Never pays from balance. No retries on non-idempotent POST. */
  async createOrder(o: SupplierOrderPayload) {
    if (!this.cfg.ordersEnabled) throw new SupplierError("CJ order submission is disabled in this environment.", "blocked");
    if (!/^PB-BZR-[A-Za-z0-9-]{4,60}$/.test(o.orderNumber)) throw new SupplierError("Invalid PullBid order reference", "blocked");
    if (!o.products.length || o.products.some((x) => !x.vid || !Number.isInteger(x.quantity) || x.quantity < 1)) throw new SupplierError("Invalid order lines", "blocked");
    const r = o.recipient;
    const body = { orderNumber: o.orderNumber, shippingCountryCode: r.countryCode, shippingCountry: r.country, shippingProvince: r.province, shippingCity: r.city, shippingAddress: r.address, shippingAddress2: r.address2, shippingCustomerName: r.name, shippingPhone: r.phone, shippingZip: r.zip, logisticName: o.shippingMethod, fromCountryCode: "CN", payType: 3, products: o.products };
    const d = await this.call<Record<string, unknown>>("/v1/shopping/order/createOrderV3", { method: "POST", body: JSON.stringify(body) }, 0);
    this.log("order_created", { orderNumber: o.orderNumber, sandbox: !!this.cfg.sandbox });
    return { supplierOrderId: String(d?.orderId ?? ""), orderNumber: o.orderNumber, status: String(d?.orderStatus ?? "CREATED") };
  }

  async getOrderStatus(id: string) {
    const d = await this.call<Record<string, unknown>>(`/v1/shopping/order/getOrderDetail?orderId=${encodeURIComponent(id)}`);
    return { supplierOrderId: id, status: String(d?.orderStatus ?? "UNKNOWN"), trackingNumber: (d?.trackNumber ?? null) as string | null, carrier: (d?.logisticName ?? null) as string | null, raw: d };
  }

  // ---- Steps used only by automatic fulfillment (CJ "End-to-End Order Flow": create, confirm, generate payment, pay).

  /** The CJ wallet balance orders are paid from. Read-only. */
  async getBalance(): Promise<{ amountCents: number }> {
    const d = await this.call<Record<string, unknown>>("/v1/shopping/pay/getBalance");
    const cents = toCents(d?.amount);
    if (cents == null) throw new SupplierError("CJ returned no balance", "invalid_response");
    return { amountCents: cents };
  }

  /** Where one CJ order stands. Read-only. */
  async getOrder(id: string): Promise<CJOrderState> {
    const d = await this.call<Record<string, unknown>>(`/v1/shopping/order/getOrderDetail?orderId=${encodeURIComponent(id)}`);
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
    return { status: String(d?.orderStatus ?? "UNKNOWN").toUpperCase(), amountCents: toCents(d?.orderAmount), paymentGroupRef: text(d?.cjOrderId), trackingNumber: text(d?.trackNumber), carrier: text(d?.logisticName) };
  }

  /** Moves a created order into a payment (CJ adds it to the cart and confirms it). Spends nothing. */
  async confirmOrder(id: string): Promise<void> {
    if (!this.cfg.ordersEnabled) throw new SupplierError("CJ order submission is disabled in this environment.", "blocked");
    await this.call<unknown>("/v1/shopping/order/confirmOrder", { method: "PATCH", body: JSON.stringify({ orderId: id }) }, 0);
    this.log("order_confirmed", { id });
  }

  /** Asks CJ what it will charge for a confirmed payment. Spends nothing; the answer is what payBalance will take. */
  async generatePayment(paymentGroupRef: string): Promise<CJPaymentQuote> {
    if (!this.cfg.paymentsEnabled) throw new SupplierError("CJ balance payment is disabled in this environment.", "blocked");
    const d = await this.call<Record<string, unknown>>("/v1/shopping/order/saveGenerateParentOrder", { method: "POST", body: JSON.stringify({ shipmentOrderId: paymentGroupRef }), signal: AbortSignal.timeout(60_000) }, 0);
    const payRef = typeof d?.payId === "string" && d.payId.trim() ? d.payId.trim() : null;
    return { result: Number(d?.result ?? -1), payRef, chargeCents: toCents(d?.orderMoney) };
  }

  /**
   * Pays one generated payment from the CJ balance. Never retried here: a call that does not answer is thrown, and the
   * caller must read the order before doing anything else.
   */
  async payBalance(paymentGroupRef: string, payRef: string): Promise<CJPayOutcome> {
    if (!this.cfg.paymentsEnabled) throw new SupplierError("CJ balance payment is disabled in this environment.", "blocked");
    if (!paymentGroupRef.trim() || !payRef.trim()) throw new SupplierError("A payment needs its CJ payment references", "blocked");
    try {
      await this.call<unknown>("/v1/shopping/pay/payBalanceV2", { method: "POST", body: JSON.stringify({ shipmentOrderId: paymentGroupRef, payId: payRef }), signal: AbortSignal.timeout(60_000) }, 0);
    } catch (e) {
      const code = e instanceof SupplierError ? e.supplierCode : undefined;
      if (code === 1604000) return "insufficient_funds";
      if (code === 1604001) return "restricted";
      if (code === 1603001 && /not unpaid/i.test((e as Error).message)) return "not_unpaid";
      throw e;
    }
    this.log("order_paid", { paymentGroupRef });
    return "paid";
  }

  async cancelOrder(id: string) {
    if (!this.cfg.ordersEnabled) throw new SupplierError("CJ order changes are disabled in this environment.", "blocked");
    await this.call<unknown>(`/v1/shopping/order/deleteOrder?orderId=${encodeURIComponent(id)}`, { method: "DELETE" });
    this.log("order_cancelled", { id });
    return { success: true };
  }
}

/** Factory reading server-only env. Sandbox by default; orders need explicit opt-in. */
export async function createCJAdapterFromEnv(opts: { minIntervalMs?: number; automation?: { orders: boolean; payments: boolean } } = {}): Promise<CJDropshippingAdapter> {
  const apiKey = process.env.CJ_API_KEY;
  if (!apiKey) throw new SupplierError("CJ is not connected yet.", "config");
  let tokenStore: TokenStore | undefined;
  try { const { createSupabaseTokenStore } = await import("./tokenStore.server"); tokenStore = await createSupabaseTokenStore("cj"); }
  catch (e) { console.warn("[cj] persistent token store unavailable; using memory only:", (e as Error).message); }
  // Outside the app's own backend a supplier order is never placed, whatever CJ_ORDERS_ENABLED says.
  const { outboundBlocked } = await import("@/lib/teamTestEnvironment");
  // Automatic fulfillment asks for ordering and paying itself, after the database said they are switched on.
  const ordersEnabled = (process.env.CJ_ORDERS_ENABLED === "true" || opts.automation?.orders === true) && !outboundBlocked(process.env);
  const paymentsEnabled = opts.automation?.payments === true && ordersEnabled;
  return new CJDropshippingAdapter({ apiKey, tokenStore, baseUrl: process.env.CJ_API_BASE_URL || CJ_DEFAULT_BASE, sandbox: process.env.CJ_MODE !== "live" || outboundBlocked(process.env), ordersEnabled, paymentsEnabled, minIntervalMs: opts.minIntervalMs });
}
