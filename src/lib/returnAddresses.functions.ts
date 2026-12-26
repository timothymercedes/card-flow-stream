import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { profileToReturnAddress, returnAddressProblem, savedToReturnAddress, type ReturnAddress } from "./returnAddresses";
import { readSavedReturnAddresses } from "./returnAddresses.server";
import { validateEasyPostAddress } from "./easypost.server";

const PROFILE = "full_name,address_line1,address_city,address_state,address_zip,address_country,phone";
const SaveInput = z.object({
  id: z.string().uuid().optional(), label: z.string().trim().min(1).max(60).default("Return address"),
  name: z.string().trim().min(1).max(120), street1: z.string().trim().min(1).max(200), street2: z.string().trim().max(200).optional(),
  city: z.string().trim().min(1).max(100), state: z.string().trim().min(1).max(60), zip: z.string().trim().min(1).max(20),
  country: z.string().trim().length(2).default("US"), phone: z.string().trim().max(30).optional(), makeDefault: z.boolean().default(false),
}).strict();

/** The seller's own return addresses; before the saved-address tables exist, the one profile address. */
export const listReturnAddresses = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ multiple: boolean; addresses: ReturnAddress[] }> => {
    const { installed, rows } = await readSavedReturnAddresses(context.supabase, context.userId);
    if (rows.length) return { multiple: true, addresses: rows.map(savedToReturnAddress) };
    const { data: profile } = await context.supabase.from("profiles").select(PROFILE).eq("id", context.userId).maybeSingle();
    const one = profileToReturnAddress(profile);
    return { multiple: installed, addresses: one ? [one] : [] };
  });

/** Adds or edits a return address after the carrier validates it. Labels already generated keep their own record. */
export const saveReturnAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => SaveInput.parse(d))
  .handler(async ({ data, context }): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> => {
    const country = data.country.toUpperCase();
    const problem = returnAddressProblem({ ...data, country });
    if (problem) return { ok: false, error: problem };
    const checked = (await validateEasyPostAddress({ name: data.name, street1: data.street1, ...(data.street2 ? { street2: data.street2 } : {}), city: data.city, state: data.state, zip: data.zip, country })) as { validation_results?: { is_valid?: boolean } } | null;
    if (!checked) return { ok: false, error: "The carrier could not validate this address right now. No change was saved." };
    if (checked.validation_results?.is_valid === false) return { ok: false, error: "The carrier could not verify this address. Check the street, city and ZIP." };
    const now = new Date().toISOString();
    const { installed, rows } = await readSavedReturnAddresses(context.supabase, context.userId);
    if (!installed) {
      // One address only for now: it is the address kept on the member's own profile.
      const { error } = await context.supabase.from("profiles").update({ address_line1: data.street2 ? `${data.street1}, ${data.street2}` : data.street1, address_city: data.city, address_state: data.state.toUpperCase(), address_zip: data.zip, address_country: country }).eq("id", context.userId);
      return error ? { ok: false, error: "The address could not be saved. No change was made." } : { ok: true, id: null };
    }
    if (data.id && !rows.some((r) => r.id === data.id)) return { ok: false, error: "That return address is no longer available. Pick another one." };
    if (!data.id && rows.length >= 20) return { ok: false, error: "You can keep up to 20 return addresses. Remove one first." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const makeDefault = data.makeDefault || rows.length === 0 || (!!data.id && rows.find((r) => r.id === data.id)?.is_default === true);
    if (makeDefault) {
      const cleared = await supabaseAdmin.from("seller_return_addresses" as never).update({ is_default: false, updated_at: now } as never).eq("user_id", context.userId).eq("is_default", true).neq("id", data.id ?? "00000000-0000-0000-0000-000000000000");
      if (cleared.error) return { ok: false, error: "The address could not be saved. No change was made." };
    }
    const row = { user_id: context.userId, label: data.label, name: data.name, street1: data.street1, street2: data.street2 || null, city: data.city, state: data.state.toUpperCase(), zip: data.zip, country, phone: data.phone || null, is_default: makeDefault, validated_at: now, updated_at: now };
    const saved = data.id
      ? await supabaseAdmin.from("seller_return_addresses" as never).update(row as never).eq("id", data.id).eq("user_id", context.userId).select("id").maybeSingle()
      : await supabaseAdmin.from("seller_return_addresses" as never).insert(row as never).select("id").maybeSingle();
    const id = (saved.data as { id?: string } | null)?.id;
    if (saved.error || !id) return { ok: false, error: "The address could not be saved. No change was made." };
    return { ok: true, id };
  });

/** Makes one saved address the default, or removes one from the list (kept in records; never the default). */
export const changeReturnAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), action: z.enum(["default", "remove"]) }).strict().parse(d))
  .handler(async ({ data, context }): Promise<{ ok: true } | { ok: false; error: string }> => {
    const { rows } = await readSavedReturnAddresses(context.supabase, context.userId);
    const target = rows.find((r) => r.id === data.id);
    if (!target) return { ok: false, error: "That return address is no longer available. Pick another one." };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const now = new Date().toISOString();
    const table = () => supabaseAdmin.from("seller_return_addresses" as never);
    if (data.action === "remove") {
      if (target.is_default && rows.length > 1) return { ok: false, error: "Choose another default return address before removing this one." };
      const gone = await table().update({ archived_at: now, is_default: false, updated_at: now } as never).eq("id", data.id).eq("user_id", context.userId);
      return gone.error ? { ok: false, error: "The address could not be removed. No change was made." } : { ok: true };
    }
    const cleared = await table().update({ is_default: false, updated_at: now } as never).eq("user_id", context.userId).eq("is_default", true);
    if (cleared.error) return { ok: false, error: "The default could not be changed. No change was made." };
    const set = await table().update({ is_default: true, updated_at: now } as never).eq("id", data.id).eq("user_id", context.userId);
    return set.error ? { ok: false, error: "The default could not be changed. No change was made." } : { ok: true };
  });
