import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { quoteBuyerDelivery, applySandboxBuyerDelivery, applyLiveBuyerDelivery, resetLiveDeliveryChoice, restoreLiveDeliveryRows } from "./buyerDelivery.server";
const buyerId="00000000-0000-4000-8000-000000000001", sellerId="00000000-0000-4000-8000-000000000002", orderId="00000000-0000-4000-8000-000000000003";
function fixture(input: {amount?:number;free?:boolean;country?:string;channel?:string;buyer?:string}={}) {
 const order={id:orderId,buyer_id:input.buyer || buyerId,seller_id:sellerId,amount:input.amount || 10.8,shipping_amount:0.8,quantity:1,listing_id:orderId,stream_id:null,status:"pending",payment_status:"awaiting_payment",ship_name:"Test Buyer",ship_address:"123 Test Street",ship_city:"New York",ship_state:"NY",ship_zip:"10001",ship_country:input.country || "US",created_at:"2026-12-01"};
 const listing={id:orderId,title:"Card in top loader",category:"pokemon",channel:input.channel || "marketplace",product_details:{card_shipping:input.free?"free":"standard"},shipping_price:0};
 const seller={id:sellerId,is_seller:true,seller_status:"approved",address_zip:"10002",address_line1:"Private origin street",address_city:"New York",address_state:"NY",address_country:"US"};
 const updates: unknown[]=[];
 const db={from:(table:string)=>{let update=false;let expectedBuyer:string|undefined;
  const chain:any={select:()=>chain,eq:(column:string,value:string)=>{if(column==="buyer_id")expectedBuyer=value;return chain;},in:()=>chain,maybeSingle:()=>Promise.resolve({data:seller,error:null}),update:(value:unknown)=>{updates.push(value);update=true;return chain;},then:(resolve:(value:unknown)=>void)=>resolve({data:update?[{id:orderId}]:table==="orders"?(expectedBuyer && expectedBuyer!==order.buyer_id?[]:[order]):[listing],error:null})};return chain;}};
 return {db,order,listing,seller,updates};
}
beforeEach(()=>{
 vi.stubEnv("SHIPPO_API_KEY","shippo_test_isolated_not_a_real_key");
 vi.stubEnv("EASYPOST_TEST_API_KEY","EZTK_isolated_not_a_real_key");vi.stubEnv("EASYPOST_API_KEY","");
 vi.stubGlobal("fetch",vi.fn(async()=>Response.json({id:"shp_fixture",rates:[
  {id:"rate_ground",rate:"4.75",carrier:"USPS",delivery_days:5,service:"GroundAdvantage"},
  {id:"rate_priority",rate:"8.25",carrier:"USPS",delivery_days:2,service:"Priority"},
  {id:"rate_express",rate:"20.00",carrier:"USPS",delivery_days:1,service:"Express"},
 ]})));
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});
describe("signed server delivery flow",()=>{
 it("asks the primary provider first and offers its services without asking the backup",async()=>{
  vi.stubEnv("EASYPOST_TEST_API_KEY","EZTK_isolated_not_a_real_key");
  const calls:string[]=[];
  vi.stubGlobal("fetch",vi.fn(async(url:unknown)=>{calls.push(String(url));return Response.json({id:"shp_1",rates:[
   {id:"rate_first",carrier:"USPS",service:"First",rate:"1.65",delivery_days:3},
   {id:"rate_ground",carrier:"USPS",service:"GroundAdvantage",rate:"4.75",delivery_days:5},
   {id:"rate_priority",carrier:"USPS",service:"Priority",rate:"8.25",delivery_days:2}]});}));
  const f=fixture();const q=await quoteBuyerDelivery(f.db,buyerId,[orderId]);
  expect(calls.length).toBe(1);expect(calls[0]).toContain("easypost.com");
  expect(q.options.find(o=>o.id==="standard")?.buyerCents).toBe(80);
  // Letter postage is never offered as a tracked delivery choice.
  expect(q.options.some(o=>/first/i.test(o.service ?? ""))).toBe(false);
  // What the postage costs never reaches the buyer: not in a choice, and not readable from the quote they carry.
  expect(q.options.every(o=>!("postageCents" in o))).toBe(true);
  expect(q.token.startsWith("v2.")).toBe(true);
  expect(Buffer.from(q.token.split(".")[2] ?? "","base64url").toString("latin1")).not.toContain("postageCents");
  const fast=q.options.find(o=>o.days===2);
  expect(fast?.carrier).toBe("USPS");expect(fast?.service).toBe("Priority Mail");expect(fast?.buyerCents).toBe(825);
 });
 it("never offers a buyer test rates from the backup while the primary provider is live",async()=>{
  vi.stubEnv("EASYPOST_API_KEY","EZAK_isolated_not_a_real_key");vi.stubEnv("EASYPOST_LIVE_RELEASED","true");
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("{}",{status:503})));
  const f=fixture();await expect(quoteBuyerDelivery(f.db,buyerId,[orderId],{live:true})).rejects.toThrow("temporarily unavailable");
  expect(vi.mocked(fetch).mock.calls.some(c=>String(c[0]).includes("goshippo"))).toBe(false);
 });
 it("never asks Shippo when EasyPost cannot answer",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>new Response("{}",{status:503})));
  const f=fixture();await expect(quoteBuyerDelivery(f.db,buyerId,[orderId])).rejects.toThrow("temporarily unavailable");
  expect(vi.mocked(fetch).mock.calls.some(c=>String(c[0]).includes("goshippo"))).toBe(false);
 });
 it("quotes 80-cent standard cards and actual tracked and 2-day prices",async()=>{
  const f=fixture();const q=await quoteBuyerDelivery(f.db,buyerId,[orderId]);
  expect(q.options.find(o=>o.id==="standard")?.buyerCents).toBe(80);
  expect(q.options.find(o=>o.id==="ep:shp_fixture:rate_ground")?.buyerCents).toBe(475);
  expect(q.options.find(o=>o.id==="ep:shp_fixture:rate_priority")?.days).toBe(2);
  const call=vi.mocked(fetch).mock.calls[0];const body=JSON.parse(String(call?.[1]?.body));
  expect(body.shipment.parcel.height).toBe(1);
  expect(body.shipment.from_address.street1).not.toBe("Private origin street");
 });
 it("saves a verified test choice and reprices only in-memory payment input",async()=>{
  const f=fixture();const q=await quoteBuyerDelivery(f.db,buyerId,[orderId]);const paymentRows=[{...f.order}];
  await applySandboxBuyerDelivery(f.db,buyerId,paymentRows,{token:q.token,optionId:"ep:shp_fixture:rate_priority"});
  expect(paymentRows[0]?.shipping_amount).toBe(8.25);expect(paymentRows[0]?.amount).toBe(18.25);
  expect(f.order.shipping_amount).toBe(.8);expect(f.updates).toHaveLength(1);
  expect(Object.keys(f.updates[0] as object)).toEqual(["delivery_choice"]);
 });
 it("rejects a tampered quote without any database write",async()=>{
  const f=fixture();const q=await quoteBuyerDelivery(f.db,buyerId,[orderId]);
  await expect(applySandboxBuyerDelivery(f.db,buyerId,[{...f.order}],{token:q.token+"changed",optionId:"ep:shp_fixture:rate_ground"})).rejects.toThrow();
  expect(f.updates).toHaveLength(0);
 });
 it("rejects another buyer before contacting the carrier",async()=>{
  const f=fixture({buyer:sellerId});await expect(quoteBuyerDelivery(f.db,buyerId,[orderId])).rejects.toThrow();expect(fetch).not.toHaveBeenCalled();
 });
 it("forces a tracked mailer at a 20-dollar merchandise value",async()=>{
  const f=fixture({amount:20.8});const q=await quoteBuyerDelivery(f.db,buyerId,[orderId]);
  expect(q.options.every(o=>o.tracked)).toBe(true);expect(q.options[0]?.buyerCents).toBe(475);
 });
 it("keeps seller-free standard delivery free",async()=>{
  const f=fixture({free:true});const q=await quoteBuyerDelivery(f.db,buyerId,[orderId]);expect(q.options[0]?.buyerCents).toBe(0);
 });
 it("does not offer domestic envelope prices internationally",async()=>{
  const f=fixture({country:"CA"});const q=await quoteBuyerDelivery(f.db,buyerId,[orderId]);expect(q.options[0]?.tracked).toBe(true);expect(q.options[0]?.buyerCents).toBe(475);
 });
 it("never reuses Marketplace delivery for Bazaar",async()=>{
  const f=fixture({channel:"bazaar"});await expect(quoteBuyerDelivery(f.db,buyerId,[orderId])).rejects.toThrow();expect(fetch).not.toHaveBeenCalled();
 });
 it("refuses invented fallback rates when the carrier fails",async()=>{
  vi.mocked(fetch).mockResolvedValue(new Response("unavailable",{status:503}));
  const f=fixture();await expect(quoteBuyerDelivery(f.db,buyerId,[orderId])).rejects.toThrow("temporarily unavailable");
 });
 it("invalidates the quote when the real destination changes",async()=>{
  const f=fixture();const q=await quoteBuyerDelivery(f.db,buyerId,[orderId]);f.order.ship_zip="90210";
  await expect(applySandboxBuyerDelivery(f.db,buyerId,[{...f.order}],{token:q.token,optionId:"ep:shp_fixture:rate_priority"})).rejects.toThrow("changed or expired");expect(f.updates).toHaveLength(0);
 });
});


describe("real delivery price restoration", () => {
 it("restores international standard price after abandoning an upgrade", async () => {
  const f=fixture({country:"CA"});
  const q=await quoteBuyerDelivery(f.db,buyerId,[orderId],{live:true});
  const rows=[{...f.order,delivery_choice:null as Record<string,unknown>|null}];
  await applyLiveBuyerDelivery(f.db,buyerId,rows,{token:q.token,optionId:"ep:shp_fixture:rate_priority"});
  expect(rows[0]?.shipping_amount).toBeGreaterThan(.8);
  expect(rows[0]?.delivery_choice?.["standardShippingCents"]).toBe(80);
  Object.assign(f.order,rows[0]);
  await resetLiveDeliveryChoice(f.db,buyerId,[orderId]);
  expect(f.updates.at(-1)).toEqual({amount:10.8,shipping_amount:.8,delivery_choice:null});
 });
 it("restores the price when standard is selected or no choice is submitted", async () => {
  for (const standard of [true,false]) {
   const f=fixture({country:"CA"});
   const rows=[{...f.order,amount:18.25,shipping_amount:8.25,delivery_choice:{environment:"live",standardShippingCents:80}}];
   if (standard) await applyLiveBuyerDelivery(f.db,buyerId,rows,{token:"not-used",optionId:"standard"});
   else await restoreLiveDeliveryRows(f.db,buyerId,rows);
   expect(rows[0]).toMatchObject({amount:10.8,shipping_amount:.8,delivery_choice:null});
  }
 });
 it("refuses an older international upgrade without its original price", async () => {
  const f=fixture({country:"CA"});
  await expect(restoreLiveDeliveryRows(f.db,buyerId,[{...f.order,delivery_choice:{environment:"live"}}])).rejects.toThrow("You have not been charged");
  expect(f.updates).toHaveLength(0);
 });
 it("keeps every order's own standard price in a multi-item shipment", async () => {
  const f=fixture({country:"CA"});
  const rows=[{...f.order,amount:18.25,shipping_amount:8.25,delivery_choice:{environment:"live",standardShippingCents:80}},
   {...f.order,id:"another",amount:5,shipping_amount:0,delivery_choice:{environment:"live",standardShippingCents:40}}];
  await restoreLiveDeliveryRows(f.db,buyerId,rows);
  expect(rows.map(o=>[o.amount,o.shipping_amount])).toEqual([[10.8,.8],[5.4,.4]]);
 });
 it("does not clear a service when the price write fails", async () => {
  const f=fixture({country:"CA"});
  const chain:any={eq:()=>chain,select:async()=>({data:[],error:null})};
  const db={from:()=>({update:()=>chain})};
  const rows=[{...f.order,delivery_choice:{environment:"live",standardShippingCents:80}}];
  await expect(restoreLiveDeliveryRows(db,buyerId,rows)).rejects.toThrow("You have not been charged");
  expect(rows[0]?.delivery_choice).not.toBeNull();
 });
});
