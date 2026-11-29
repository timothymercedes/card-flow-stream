import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { ShoppingProduct } from "./bazaarShopping";

// Final lockdown supersedes public supplier-draft teasers. Private catalog review
// remains in the authenticated dashboard; public shopping reads published rows only.

export const listComingSoonProducts = createServerFn({ method: "GET" })
  .inputValidator((i: { dept?: string }) => z.object({ dept: z.string().max(60).optional() }).parse(i))
  .handler(async (): Promise<(ShoppingProduct & { checking: true })[]> => []);

export const getComingSoonProduct = createServerFn({ method: "GET" })
  .inputValidator((i: { id: string }) => z.object({ id: z.string().uuid() }).parse(i))
  .handler(async (): Promise<(ShoppingProduct & { checking: true }) | null> => null);
