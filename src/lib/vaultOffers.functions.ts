import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { VAULT_OFFER_MAX_CENTS } from "./vaultOffers";

const cents = z.number().int().positive().max(VAULT_OFFER_MAX_CENTS);
const hours = z.union([z.literal(1), z.literal(2), z.literal(6), z.literal(12), z.literal(24)]);

/** Offer on one Vault item, or (cardId null) on the owner's whole eligible collection. */
export const makeVaultOffer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ ownerId: z.string().uuid(), cardId: z.string().uuid().nullable(), cents, hours }).parse(i))
  .handler(async ({ data, context }) => {
    const { createVaultOffer } = await import("./vaultOffers.server");
    return createVaultOffer(context.supabase, data);
  });

export const respondVaultOffer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ offerId: z.string().uuid(), action: z.enum(["accept", "decline", "cancel", "counter"]), cents: cents.nullable(), hours: hours.nullable() }).parse(i))
  .handler(async ({ data, context }) => {
    const { answerVaultOffer } = await import("./vaultOffers.server");
    return answerVaultOffer(context.supabase, context.userId, data);
  });

export const getMyVaultOffers = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { loadVaultOffers } = await import("./vaultOffers.server");
  return loadVaultOffers(context.supabase, context.userId);
});

/** The buyer's one unpaid order for an accepted Vault offer; payment then runs through the normal cart checkout. */
export const prepareVaultOfferOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ offerId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { ensureVaultOfferOrder } = await import("./vaultOfferCheckout.server");
    const r = await ensureVaultOfferOrder(supabaseAdmin, context.userId, data.offerId);
    return "error" in r ? { ok: false as const, message: r.error, needsAddress: r.needsAddress === true } : { ok: true as const, alreadyPaid: r.alreadyPaid };
  });

/** The buyer gives up an accepted Vault offer before paying: the held items are released and nothing is charged. */
export const cancelAcceptedVaultOffer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i) => z.object({ offerId: z.string().uuid() }).parse(i))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { releaseVaultOffer, VAULT_RELEASE_MESSAGES } = await import("./vaultOfferCheckout.server");
    const r = await releaseVaultOffer(supabaseAdmin, { offerId: data.offerId, buyerId: context.userId, reason: "cancelled" });
    return r.ok ? { ok: true as const, message: "Offer cancelled. You were not charged and the items are no longer held." } : { ok: false as const, message: VAULT_RELEASE_MESSAGES[r.code] };
  });
