import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { carrierCheckApplies, interpretCarrierCheck, UNAVAILABLE, type CarrierCheck } from "./addressCheck";
import { validateEasyPostAddress } from "./easypost.server";

const Input = z.object({
  name: z.string().max(120),
  street: z.string().min(1).max(200),
  city: z.string().min(1).max(100),
  state: z.string().max(60),
  zip: z.string().min(1).max(20),
  country: z.string().min(2).max(2),
});

/** Asks the carrier whether a signed-in member's delivery address exists. Saves nothing. */
export const checkDeliveryAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Input.parse(d))
  .handler(async ({ data }): Promise<CarrierCheck> => {
    if (!carrierCheckApplies(data.country)) return UNAVAILABLE;
    const raw = await validateEasyPostAddress({
      name: data.name, street1: data.street, city: data.city, state: data.state, zip: data.zip, country: "US",
    });
    return interpretCarrierCheck(data, raw);
  });

/** The caller's own default address only; verification and save share the same exact input. */
export const saveVerifiedShippingAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Input.extend({ name: z.string().trim().min(1).max(120), phone: z.string().max(40).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { saveVerifiedAddress } = await import("./addressCheck.server");
    return saveVerifiedAddress(context.supabase, context.userId, data);
  });
