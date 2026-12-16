import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { GIF_QUERY_MAX } from "./gifs";
import { recordGifOffers, searchGifs } from "./gifs.server";

/** GIF search for signed-in members. */
export const searchGifsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ query: z.string().max(GIF_QUERY_MAX) }).parse(d))
  .handler(async ({ data, context }) => {
    const answer = await searchGifs(data.query);
    if (answer.status === "ok") await recordGifOffers(context.userId, answer.items.map((g) => g.id));
    return answer;
  });
