import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { deliveryQuoteSchema, verifyDeliveryChoice, carrierDeliveryLabel, upgradedBuyerShippingCents, type DeliverySelection, type DeliveryQuote, type DeliveryOption } from "./buyerDelivery";
import { classifyShipItem, quoteShipping, resolveShipMode, resolveCardShip, resolveEnvelopeStiff, type ShipLine } from "./shippingRules";
import { isBulkLot } from "./bulkLots";
import { carrierKey } from "./teamTestEnvironment";
import { minimalQuoteOrigin, sellerAuthorizesQuotes } from "./shippingQuoteAccess";
import { packageProtection, shippoExtra } from "./shippingProtection";

type Db = any;
const cents = (value: unknown) => Math.round(Number(value || 0) * 100);
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function key() {
  // Signs the quote only; either provider's stored key keeps it private to this server.
  const value = carrierKey(process.env) ?? process.env["EASYPOST_API_KEY"] ?? process.env["EASYPOST_TEST_API_KEY"];
  if (!value) throw new Error("Carrier delivery choices are unavailable");
  return value;
}
function sign(quote: DeliveryQuote) {
  const body = Buffer.from(JSON.stringify(quote)).toString("base64url");
  return `${body}.${createHmac("sha256",key()).update(`buyer-delivery:v1:${body}`).digest("hex")}`;
}
function decode(token: string): DeliveryQuote {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra) throw new Error("Invalid delivery quote");
  const expected = createHmac("sha256",key()).update(`buyer-delivery:v1:${body}`).digest("hex");
  const a = Buffer.from(signature), b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a,b)) throw new Error("Invalid delivery quote");
  return deliveryQuoteSchema.parse(JSON.parse(Buffer.from(body,"base64url").toString()));
}
async function deliveryContext(db: Db, buyerId: string, orderIds: string[]) {
  if (!orderIds.length || new Set(orderIds).size !== orderIds.length) throw new Error("Invalid cart");
  const { data: orders, error } = await db.from("orders").select("id,buyer_id,seller_id,amount,shipping_amount,quantity,listing_id,stream_id,status,payment_status,ship_name,ship_address,ship_city,ship_state,ship_zip,ship_country,created_at")
    .eq("buyer_id",buyerId).in("id",orderIds);
  if (error || orders?.length !== orderIds.length) throw new Error("Delivery unavailable for this cart");
  const first = orders[0];
  if (!first || orders.some((o: any) => o.payment_status !== "awaiting_payment" || !o.listing_id || o.stream_id || o.seller_id !== first.seller_id || ["cancelled","canceled","refunded","closed"].includes(o.status))) {
    throw new Error("Delivery choices are available for unpaid Marketplace and PB Store items only");
  }
  const destination = (o: any) => [o.ship_address,o.ship_city,o.ship_state,o.ship_zip,o.ship_country].map((s) => String(s || "").trim().toUpperCase());
  if (!first.ship_address || !first.ship_city || !first.ship_zip || orders.some((o: any) => hash(destination(o)) !== hash(destination(first)))) throw new Error("Use one complete shipping address per checkout");
  const { data: listings, error: listingError } = await db.from("listings").select("id,title,category,department,product_details,weight_oz,length_in,width_in,height_in,shipping_price,channel,ships_internationally,blocked_countries").in("id",orders.map((o: any)=>o.listing_id));
  if (listingError) throw new Error("Item delivery details unavailable");
  const byId = new Map<string, any>((listings || []).map((l: any)=>[l.id,l]));
  const { data: seller, error: sellerError } = await db.from("profiles").select("id,is_seller,seller_status,address_line1,address_city,address_state,address_zip,address_country").eq("id",first.seller_id).maybeSingle();
  if (sellerError || !seller?.address_zip || !seller.address_line1) throw new Error("The seller needs a return address before carrier choices are available");
  if (!sellerAuthorizesQuotes(seller, {kind:"orders",orderIds}, buyerId)) throw new Error("Carrier delivery choices are unavailable for this seller");
  const sellerCountry = String(seller.address_country || "US").toUpperCase();
  const buyerCountry = String(first.ship_country || "US").toUpperCase();
  const international = sellerCountry !== "US" || buyerCountry !== "US";
  const lines: ShipLine[] = orders.map((o: any) => {
    const l = byId.get(o.listing_id);
    if (!l || ![null,undefined,"marketplace","pb_store"].includes(l.channel)) throw new Error("This division uses its own shipping checkout");
    if (sellerCountry !== buyerCountry && (l.ships_internationally === false || (l.blocked_countries || []).some((c: string)=>c.toUpperCase()===buyerCountry))) throw new Error("The seller does not ship this item to your country");
    const parcel: Record<string,number> = {};
    for (const [column,prop] of [["weight_oz","weightOz"],["length_in","lengthIn"],["width_in","widthIn"],["height_in","heightIn"]] as const) if (Number(l[column]) > 0) parcel[prop] = Number(l[column]);
    return { kind: classifyShipItem({category:l.category,department:l.department,title:l.title,gradingCompany:l.product_details?.grading_company,bulkLot:isBulkLot(l.product_details)}),
      quantity: Math.max(1,Number(o.quantity || 1)),valueCents: Math.max(0,cents(o.amount)-cents(o.shipping_amount)),parcel,
      mode: resolveShipMode(l.product_details?.shipping_mode,cents(l.shipping_price)), flatCents:cents(l.shipping_price),cardShip:resolveCardShip(l.product_details?.card_shipping,l.product_details?.shipping_mode), envelopeStiff: resolveEnvelopeStiff(l.product_details?.envelope_stiff) };
  });
  const base = quoteShipping(lines);
  if (base.packages !== 1) throw new Error("This shipment needs multiple packages; faster-service choices are not available yet");
  const fingerprint = hash({ orders: [...orders].sort((a,b)=>a.id.localeCompare(b.id)).map((o)=>({id:o.id,itemCents:cents(o.amount)-cents(o.shipping_amount),quantity:o.quantity,destination:destination(o)})), lines, origin:[seller.address_zip,seller.address_country,seller.address_city,seller.address_state] });
  return {orders,first,seller,sellerCountry,buyerCountry,international,lines,base,fingerprint};
}
/**
 * `live`: a real payment. Standard is exactly the shipping already on the buyer's orders (what the cart shows), and
 * each faster service adds only its extra carrier cost on top, so the list, the cart and the charge agree.
 */
export async function quoteBuyerDelivery(db: Db,buyerId: string,orderIds: string[],opts: {live?: boolean} = {}) {
  const c = await deliveryContext(db,buyerId,orderIds);
  // Tracking requires a real mailer, not an envelope parcel sent to a package carrier.
  const parcel = c.base.packaging === "envelope" ? {weightOz:Math.round((1.5+c.base.cardCount*0.4)*10)/10,lengthIn:7,widthIn:5,heightIn:1} : c.base.parcel;
  const protection = packageProtection(c.base.valueCents);
  // The primary provider answers first; the backup is asked only when it cannot. Nothing is bought here.
  type Rate = { id: string; amountCents: number; days: number | null; carrier: string; service: string };
  let rates: Rate[] = [];
  try {
    const { deliveryServicesEasyPost } = await import("./shippingProviders.server");
    const origin = minimalQuoteOrigin(c.seller,c.sellerCountry);
    const first = await deliveryServicesEasyPost(db,{from:{name:"Seller",street1:origin.street1,city:origin.city,state:origin.state,zip:origin.zip,country:origin.country},
      to:{name:String(c.first.ship_name || "Buyer"),street1:c.first.ship_address,city:c.first.ship_city,state:String(c.first.ship_state || ""),zip:c.first.ship_zip,country:c.buyerCountry},parcel,signature:protection.signature});
    if (first) rates = first.map((r)=>({id:r.objectId,amountCents:cents(r.amount),days:Number.isInteger(r.days) && (r.days as number)>0 ? r.days : null,carrier:r.provider,service:r.service}));
  } catch (e) { console.error("[easypost] delivery choices failed", e instanceof Error ? e.message : e); }
  if (!rates.length) {
    // The backup must itself be usable: a test key never quotes for a buyer while the other provider is live.
    const { usableProviders } = await import("./shippingProviders.server");
    if (!carrierKey(process.env) || !usableProviders().shippo) throw new Error("Carrier delivery choices are temporarily unavailable");
    const response = await fetch("https://api.goshippo.com/shipments/",{method:"POST",headers:{Authorization:`ShippoToken ${carrierKey(process.env)}`,"Content-Type":"application/json"},signal:AbortSignal.timeout(20000),body:JSON.stringify({
      address_from:minimalQuoteOrigin(c.seller,c.sellerCountry),
      address_to:{name:c.first.ship_name,street1:c.first.ship_address,city:c.first.ship_city,state:c.first.ship_state,zip:c.first.ship_zip,country:c.buyerCountry},
      parcels:[{length:String(parcel.lengthIn),width:String(parcel.widthIn),height:String(parcel.heightIn),distance_unit:"in",weight:String(parcel.weightOz),mass_unit:"oz"}],
      extra:shippoExtra(protection,"Marketplace order"),async:false,
    })});
    if (!response.ok) throw new Error("Carrier delivery choices are temporarily unavailable");
    const shipment: any = await response.json();
    rates = (shipment.rates || []).filter((r: any)=>r.currency==="USD" && Number(r.amount)>0 && r.object_id)
      .map((r: any)=>({id:String(r.object_id),amountCents:cents(r.amount),days:Number.isInteger(r.estimated_days) && r.estimated_days>0 ? r.estimated_days : null,carrier:String(r.provider || "Carrier"),service:String(r.servicelevel?.name || "Tracked")}));
  }
  // Letter and media services are never a tracked delivery choice.
  rates = rates.filter((r)=>r.amountCents>0 && !/letter|envelope|media mail|library mail|^first[- ]class mail$/i.test(r.service)).sort((a,b)=>a.amountCents-b.amountCents).slice(0,50);
  const cheapest = rates[0];
  if (!cheapest) throw new Error("No carrier delivery services are available for this address");
  const baseline = c.base.packaging === "envelope" && !c.international ? c.base : quoteShipping(c.lines,{carrierCents:cheapest.amountCents,forceTracked:c.international});
  const standardCents = opts.live ? c.orders.reduce((sum: number,o: any)=>sum+cents(o.shipping_amount),0) : baseline.buyerCents;
  const options: DeliveryOption[] = [{id:"standard",label:baseline.packaging==="envelope" && !c.international ? "Seller’s standard · top-loader envelope" : "Seller’s standard · tracked delivery",buyerCents:standardCents,postageCents:baseline.postageCents,days:null,tracked:baseline.tracked || c.international,carrier:null,service:null}];
  for (const rate of rates) {
    if (rate.amountCents < baseline.postageCents) continue;
    options.push({id:rate.id,label:carrierDeliveryLabel(rate.days),buyerCents:upgradedBuyerShippingCents(standardCents,baseline.postageCents,rate.amountCents),postageCents:rate.amountCents,days:rate.days,tracked:true,carrier:rate.carrier,service:rate.service});
  }
  // On a real payment a faster service must be a real upgrade: the same price as standard is not offered twice.
  const offered = opts.live ? options.filter((o)=>o.id==="standard" || o.buyerCents>standardCents) : options;
  const quote: DeliveryQuote = {buyerId,sellerId:c.first.seller_id,orderIds:[...orderIds].sort(),fingerprint:c.fingerprint,expiresAt:Date.now()+15*60*1000,options:offered,...(opts.live?{basis:"orders" as const}:{})};
  if (opts.live) return {token:sign(quote),options:offered,expiresAt:quote.expiresAt};
  return {token:sign(quote),options,expiresAt:quote.expiresAt};
}
/** Sandbox-only: do not alter shared payment, amount, payout or fulfillment fields. */
export async function applySandboxBuyerDelivery(db: Db,buyerId: string,orderRows: any[],selection: DeliverySelection,persistAmounts = false) {
  const orderIds = orderRows.map((o)=>String(o.id));
  const c = await deliveryContext(db,buyerId,orderIds);
  const quote = decode(selection.token);
  const option = verifyDeliveryChoice(quote,{buyerId,sellerId:c.first.seller_id,orderIds,fingerprint:c.fingerprint,nowMs:Date.now(),optionId:selection.optionId});
  const firstId = [...orderRows].sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)))[0]?.id;
  for (const o of orderRows) { const merch = cents(o.amount)-cents(o.shipping_amount); o.shipping_amount=o.id===firstId?option.buyerCents/100:0; o.amount=merch/100+o.shipping_amount; }
  const {error} = await db.from("orders").update({delivery_choice:{...selection,environment:"sandbox"}}).eq("buyer_id",buyerId).eq("payment_status","awaiting_payment").in("id",orderIds);
  if (error) throw new Error("Could not save the test delivery choice");
  // Where test payments settle orders (isolated test data only), the chosen delivery price must also be the order's
  // recorded shipping, or the settlement's itemization check rightly refuses the payment. Never on the app's records.
  if (persistAmounts) {
    for (const o of orderRows) {
      const saved = await db.from("orders").update({amount:o.amount,shipping_amount:o.shipping_amount}).eq("id",o.id).eq("buyer_id",buyerId).eq("payment_status","awaiting_payment");
      if (saved.error) throw new Error("Could not save the test delivery price");
    }
  }
}

/**
 * Real payments. "standard" leaves the order exactly as the cart shows it (the caller applies the usual shipping
 * rules). A faster service is charged at the price the buyer was shown: the order's shipping becomes that price and
 * the chosen carrier, service and speed are recorded so the seller's label is that service. Only the buyer's own
 * unpaid orders are touched, and only through a quote this server signed for a real payment.
 */
export async function applyLiveBuyerDelivery(db: Db,buyerId: string,orderRows: any[],selection: DeliverySelection): Promise<"standard" | "upgraded"> {
  const orderIds = orderRows.map((o)=>String(o.id));
  if (selection.optionId === "standard") {
    await restoreLiveDeliveryRows(db, buyerId, orderRows);
    return "standard";
  }
  const c = await deliveryContext(db,buyerId,orderIds);
  const quote = decode(selection.token);
  if (quote.basis !== "orders") throw new Error("Delivery quote changed or expired. Refresh delivery choices.");
  const option = verifyDeliveryChoice(quote,{buyerId,sellerId:c.first.seller_id,orderIds,fingerprint:c.fingerprint,nowMs:Date.now(),optionId:selection.optionId});
  if (!option.carrier || !option.service || !option.tracked) throw new Error("Delivery option unavailable");
  const firstId = [...orderRows].sort((a,b)=>String(a.created_at).localeCompare(String(b.created_at)))[0]?.id;
  const choice = {optionId:option.id,environment:"live",carrier:option.carrier,service:option.service,days:option.days,buyerCents:option.buyerCents,postageCents:option.postageCents,label:option.label,chosenAt:new Date().toISOString()};
  for (const o of orderRows) {
    const standardShippingCents = o.delivery_choice?.standardShippingCents ?? cents(o.shipping_amount);
    const merch = cents(o.amount)-cents(o.shipping_amount);
    const shipping = o.id===firstId ? option.buyerCents/100 : 0;
    const saved = await db.from("orders").update({amount:merch/100+shipping,shipping_amount:shipping,delivery_choice:{...choice,standardShippingCents}}).eq("id",o.id).eq("buyer_id",buyerId).eq("payment_status","awaiting_payment").select("id");
    if (saved.error || !saved.data?.length) throw new Error("Could not save the delivery choice. You have not been charged.");
    o.shipping_amount = shipping; o.amount = merch/100+shipping; o.delivery_choice = {...choice,standardShippingCents};
  }
  return "upgraded";
}

/**
 * Before a real-payment quote: an order that still carries a faster service from an abandoned checkout goes back to
 * its standard shipping, so "standard" in the new list is the standard price again and never the earlier upgrade.
 */
export async function resetLiveDeliveryChoice(db: Db,buyerId: string,orderIds: string[]): Promise<void> {
  const {data: rows,error} = await db.from("orders").select("id,amount,shipping_amount,quantity,listing_id,stream_id,created_at,ship_country,title,seller_id,delivery_choice").eq("buyer_id",buyerId).eq("payment_status","awaiting_payment").in("id",orderIds);
  if (error) throw new Error("Delivery unavailable for this cart");
  if (!(rows ?? []).some((o: any)=>o.delivery_choice?.environment==="live")) return;
  await restoreLiveDeliveryRows(db, buyerId, rows ?? []);
  const {applyCombinedShipping} = await import("./shippingEnforce.server");
  await applyCombinedShipping(db,(rows ?? []).map((o: any)=>({...o,buyer_id:buyerId})));
}

/** Restore each order before clearing its chosen service, including international shipments. */
export async function restoreLiveDeliveryRows(db: Db, buyerId: string, rows: any[]): Promise<void> {
  for (const o of rows) {
    if (o.delivery_choice?.environment !== "live") continue;
    const original = o.delivery_choice.standardShippingCents;
    // Older domestic choices can be recomputed. International choices without a snapshot must never be silently charged.
    const domestic = !o.ship_country || ["US", "USA", "UNITED STATES"].includes(String(o.ship_country).trim().toUpperCase());
    if ((!Number.isSafeInteger(original) || original < 0) && !domestic) throw new Error("Shipping could not be confirmed. You have not been charged.");
    const shipping = Number.isSafeInteger(original) && original >= 0 ? original / 100 : Number(o.shipping_amount || 0);
    const amount = (cents(o.amount) - cents(o.shipping_amount)) / 100 + shipping;
    const saved = await db.from("orders").update({amount, shipping_amount:shipping, delivery_choice:null})
      .eq("id",o.id).eq("buyer_id",buyerId).eq("payment_status","awaiting_payment").select("id");
    if (saved.error || !saved.data?.length) throw new Error("Shipping could not be confirmed. You have not been charged.");
    o.amount = amount; o.shipping_amount = shipping; o.delivery_choice = null;
  }
}
