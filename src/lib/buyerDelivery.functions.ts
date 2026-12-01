import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
export const getBuyerDeliveryChoices = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown)=>z.object({orderIds:z.array(z.string().uuid()).min(1).max(50)}).parse(input))
  .handler(async({data,context})=>{
    const {supabaseAdmin} = await import("@/integrations/supabase/client.server");
    const {quoteBuyerDelivery} = await import("./buyerDelivery.server");
    try { return {ok:true as const,...await quoteBuyerDelivery(supabaseAdmin,context.userId,data.orderIds)}; }
    catch(error) { return {ok:false as const,error:error instanceof Error?error.message:"Delivery choices unavailable"}; }
  });
