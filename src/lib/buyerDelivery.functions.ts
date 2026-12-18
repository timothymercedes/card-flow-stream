import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
export const getBuyerDeliveryChoices = createServerFn({method:"POST"})
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown)=>z.object({orderIds:z.array(z.string().uuid()).min(1).max(50),environment:z.enum(["sandbox","live"]).optional()}).parse(input))
  .handler(async({data,context})=>{
    const {supabaseAdmin} = await import("@/integrations/supabase/client.server");
    const {quoteBuyerDelivery,resetLiveDeliveryChoice} = await import("./buyerDelivery.server");
    try {
      if (data.environment==="live") await resetLiveDeliveryChoice(supabaseAdmin,context.userId,data.orderIds);
      return {ok:true as const,...await quoteBuyerDelivery(supabaseAdmin,context.userId,data.orderIds,{live:data.environment==="live"})}; }
    catch(error) { return {ok:false as const,error:error instanceof Error?error.message:"Delivery choices unavailable"}; }
  });
