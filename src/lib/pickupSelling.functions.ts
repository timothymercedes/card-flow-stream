import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { assertStaffCodeUnlocked } from "./staffCode.server";

/** Selling with Local Pickup. The seller is always the verified caller; staff roles are rechecked in the server module. */
async function tools() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin, s: await import("./pickupSelling.server") };
}
/** Staff actions need an active account and the personal staff code unlocked in this session, checked on the server. */
async function requireStaffSession(context: { supabase: any }) {
  const active = await context.supabase.rpc("security_actor_active");
  if (active.error || active.data !== true) throw new Error("forbidden");
  await assertStaffCodeUnlocked(context.supabase);
}
const placeInput = z.object({
  id: z.string().uuid().nullable(), label: z.string().trim().max(60).nullable(), address: z.string().trim().min(3).max(200), city: z.string().trim().min(1).max(80),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/), postalCode: z.string().trim().regex(/^\d{5}(-\d{4})?$/),
  latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable(), areaLabel: z.string().trim().min(2).max(80),
});

export const getPickupPlacesFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .handler(async ({ context }) => { const { db, s } = await tools(); return s.listPlaces(db, context.userId); });
export const savePickupPlaceFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => placeInput.parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.savePlace(db, context.userId, data); });
export const archivePickupPlaceFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.archivePlace(db, context.userId, data.id); });
export const setListingPickupFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ listingId: z.string().uuid(), mode: z.enum(["shipping", "pickup", "both"]), placeId: z.string().uuid().nullable() }).parse(d))
  .handler(async ({ data, context }) => { const { db, s } = await tools(); return s.setListingPickup(db, context.userId, data.listingId, data.mode, data.placeId); });
/** Public facts only (pickup offered, public area), so signed-in shoppers may ask about any listing. */
export const getListingPickupFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ listingIds: z.array(z.string().uuid()).max(200) }).parse(d))
  .handler(async ({ data }) => { const { db, s } = await tools(); return s.listingPickupPublic(db, data.listingIds); });
export const exploreNearbyFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), radiusMiles: z.number().int().min(1).max(100), offset: z.number().int().min(0).max(5000) }).parse(d))
  .handler(async ({ data }) => { const { db, s } = await tools(); return s.exploreNearby(db, { ...data, limit: 24 }); });
export const findPickupAreaFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ query: z.string().trim().min(2).max(80) }).parse(d))
  .handler(async ({ data }) => { const { db, s } = await tools(); return s.findArea(db, data.query); });
export const grantRescheduleFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ orderId: z.string().uuid(), userId: z.string().uuid(), reason: z.string().trim().min(5).max(500), waiveNotice: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => { await requireStaffSession(context); const { db, s } = await tools(); return s.grantReschedule(db, context.userId, data.orderId, data.userId, data.reason, data.waiveNotice); });
export const requireReverificationFn = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid(), kind: z.enum(["revoked", "fraud_suspected"]), note: z.string().trim().min(5).max(500) }).parse(d))
  .handler(async ({ data, context }) => { await requireStaffSession(context); const { db, s } = await tools(); return s.requireReverification(db, context.userId, data.userId, data.kind, data.note); });
