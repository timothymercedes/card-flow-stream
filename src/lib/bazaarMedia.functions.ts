import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { mediaReference } from "./securityMediaPolicy";

/** Compatibility name; returns a request-authorized app reference, never a storage capability. */
export const signPublicBazaarMedia = createServerFn({ method: "POST" })
  .inputValidator((input: { path: string }) => z.object({ path: z.string().min(3).max(1500) }).parse(input))
  .handler(async ({ data }): Promise<string | null> => mediaReference("bazaar", data.path));
