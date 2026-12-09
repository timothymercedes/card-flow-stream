import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { GIF_QUERY_MAX } from "./gifs";
import { searchGifs } from "./gifs.server";

/** GIF search for signed-in members. */
export const searchGifsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ query: z.string().max(GIF_QUERY_MAX) }).parse(d))
  .handler(({ data }) => searchGifs(data.query));
