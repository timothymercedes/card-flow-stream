import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const discoveryScope = z.object({ owner: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9._-]+$/).optional(), item: z.string().uuid().optional(), full: z.boolean().optional() }).strict().optional();

/** Homepage Vault discovery and direct public-activity destinations: visitor-safe fields only. */
export const getVaultDiscovery = createServerFn({ method: "GET" }).inputValidator(discoveryScope).handler(async ({ data }) => {
  const { readProfileVault, readVaultDiscovery, FULL_VAULT_LIMIT } = await import("./vaultPublic.server");
  try {
    if (data?.owner) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const result = await readProfileVault(getRequest(), supabaseAdmin, data.owner);
      const { buildVaultDiscovery } = await import("./vaultPublic");
      const items = result.items.filter(item => item.visibility === "public" && (!data.item || item.id === data.item));
      // One member's public Vault is always shown whole.
      return { ok: result.ok, discovery: buildVaultDiscovery(items, FULL_VAULT_LIMIT), heartsOn: result.heartsOn };
    }
    return await readVaultDiscovery(data?.full === true);
  }
  catch { const { buildVaultDiscovery } = await import("./vaultPublic"); return { ok: false, discovery: buildVaultDiscovery([]), heartsOn: false }; }
});

/** A member's Vault tab, as the caller is allowed to see it. Guests are welcome; they see public items only. */
export const getProfileVault = createServerFn({ method: "POST" })
  .inputValidator((i: unknown) => z.object({ username: z.string().trim().min(1).max(40) }).parse(i))
  .handler(async ({ data }) => {
    const { readProfileVault } = await import("./vaultPublic.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return readProfileVault(getRequest(), supabaseAdmin as any, data.username);
  });

/** Heart or un-heart a Vault item the caller is allowed to see. Works once hearts are switched on in the database. */
export const setVaultHeart = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ cardId: z.string().uuid(), on: z.boolean() }).parse(i))
  .handler(async ({ data, context }) => {
    const { data: out, error } = await context.supabase.rpc("set_vault_heart" as never, { _card_id: data.cardId, _on: data.on } as never);
    if (error) return { ok: false as const, message: error.code === "PGRST202" || error.code === "42883" ? "Hearts on Vault items are not switched on yet." : "That did not go through. Please try again." };
    const r = out as { ok?: boolean; hearts?: number; hearted?: boolean; reason?: string } | null;
    if (r?.ok !== true) return { ok: false as const, message: r?.reason === "not_visible" ? "This item is not available to you." : "That did not go through. Please try again." };
    return { ok: true as const, hearts: Number(r.hearts ?? 0), hearted: r.hearted === true };
  });

/** Public details of Vault items the signed-in member bookmarked; items no longer public are left out. */
export const getSavedVaultItems = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((i: unknown) => z.object({ ids: z.array(z.string().uuid()).max(100) }).parse(i))
  .handler(async ({ data }) => {
    const { readSavedVaultItems } = await import("./vaultPublic.server");
    return readSavedVaultItems(data.ids);
  });
