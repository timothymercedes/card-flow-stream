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
  .inputValidator((i) => z.object({ offerId: z.string().uuid(), action: z.enum(["accept", "decline", "cancel", "counter"]), cents: cents.nullable() }).parse(i))
  .handler(async ({ data, context }) => {
    const { answerVaultOffer } = await import("./vaultOffers.server");
    return answerVaultOffer(context.supabase, context.userId, data);
  });

export const getMyVaultOffers = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).handler(async ({ context }) => {
  const { loadVaultOffers } = await import("./vaultOffers.server");
  return loadVaultOffers(context.supabase, context.userId);
});
