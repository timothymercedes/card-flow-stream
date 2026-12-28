import { addressCheckProblem, interpretCarrierCheck, carrierCheckApplies, UNAVAILABLE, type AddressInput } from "./addressCheck";
import { validateEasyPostAddress } from "./easypost.server";
import { taxAddress, type OrderShipTo, type SavedAddress } from "./tax/taxAddress";

type Delivery = AddressInput & { name: string; phone?: string };
export async function requireVerifiedDelivery(a: Delivery): Promise<void> {
  if (![a.street, a.city, a.zip, a.country].every(v => v.trim()) || (carrierCheckApplies(a.country) && !a.state.trim())) throw new Error("Add a complete shipping address before continuing.");
  if (!carrierCheckApplies(a.country)) return;
  let check = UNAVAILABLE;
  try {
    check = interpretCarrierCheck(a, await validateEasyPostAddress({ name: a.name, street1: a.street, city: a.city, state: a.state, zip: a.zip, country: "US" }));
  } catch { /* An outage must not become permission to pay or save. */ }
  const problem = addressCheckProblem(a.country, check);
  if (problem) throw new Error(problem);
}

/** Order snapshot first; never replaces a purchased label or edits an existing order. */
export async function requireVerifiedOrderDelivery(order: OrderShipTo | null | undefined, saved: SavedAddress | null | undefined): Promise<void> {
  const a = taxAddress(order, saved);
  await requireVerifiedDelivery({ name: "", street: a.buyerLine1 ?? "", city: a.buyerCity ?? "", state: a.buyerState ?? "", zip: a.buyerPostalCode ?? "", country: a.buyerCountry });
}

export async function saveVerifiedAddress(db: any, userId: string, a: Delivery) {
  await requireVerifiedDelivery(a);
  const payload = { full_name: a.name.trim(), address_line1: a.street.trim(), address_city: a.city.trim(), address_state: a.state.trim(), address_zip: a.zip.trim(), address_country: a.country.trim().toUpperCase(), ...(a.phone !== undefined ? { phone: a.phone.trim() || null } : {}) };
  const { data, error } = await db.from("profiles").update(payload).eq("id", userId).select("full_name,address_line1,address_city,address_state,address_zip,address_country,phone").single();
  if (error || !data) throw new Error("Your shipping address could not be saved. Try again.");
  for (const [key, value] of Object.entries(payload)) if (data[key] !== value) throw new Error("Your saved shipping address could not be confirmed. Try again.");
  // Keep existing best-effort audit semantics; never log address data to the console.
  try { await db.rpc("log_audit_event", { _action: "shipping_address.update", _meta: { verified: carrierCheckApplies(a.country) }, _target_id: userId, _target_type: "profile" }); } catch { /* Best effort */ }
  return data;
}