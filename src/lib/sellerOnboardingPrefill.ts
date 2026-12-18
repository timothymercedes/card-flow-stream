/**
 * What PullBid Live already knows about a seller, handed to the payment provider when their seller account is first
 * created, so the seller is not asked for it again. Only a new account is prefilled: an existing one is never changed.
 * Nothing the provider must verify itself (identity document, date of birth, tax number, bank account) is ever sent.
 * No server imports.
 */
export type SellingAs = "individual" | "business";
export type SellerPrefillSource = {
  email?: string | null;
  fullName?: string | null;
  username?: string | null;
  phone?: string | null;
  phoneVerified?: boolean | null;
  addressLine1?: string | null;
  addressCity?: string | null;
  addressState?: string | null;
  addressZip?: string | null;
  addressCountry?: string | null;
};
export type SellerPrefill = {
  business_type?: "individual";
  business_profile?: { url?: string; product_description: string };
  individual?: {
    first_name?: string; last_name?: string; email?: string; phone?: string;
    address?: { line1: string; city: string; state: string; postal_code: string; country: "US" };
  };
};

export const SELLER_STORE_ORIGIN = "https://pullbidlive.com";
export const SELLER_PRODUCT_DESCRIPTION = "Sells collectibles and other goods to buyers through the PullBid Live marketplace (pullbidlive.com). Items are shipped to the buyer after each sale.";

const clean = (v: string | null | undefined) => (typeof v === "string" ? v.trim() : "");

/** A US number in the international form the provider accepts, or nothing. */
export function usPhone(raw: string | null | undefined): string | undefined {
  const digits = clean(raw).replace(/\D/g, "");
  const ten = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(ten) ? `+1${ten}` : undefined;
}

/** First and last name only when the member gave both; a single word is never guessed into two. */
export function splitName(full: string | null | undefined): { first: string; last: string } | undefined {
  const parts = clean(full).split(/\s+/).filter(Boolean);
  const first = parts[0];
  if (!first || parts.length < 2) return undefined;
  const last = parts.slice(1).join(" ");
  if (first.length > 100 || last.length > 100 || /[<>@\d]/.test(first + last)) return undefined;
  return { first, last };
}

/** The seller's own store page: it stands in for "business website", which casual sellers do not have. */
export function sellerStoreUrl(username: string | null | undefined): string | undefined {
  const u = clean(username);
  return /^[A-Za-z0-9_.-]{2,40}$/.test(u) ? `${SELLER_STORE_ORIGIN}/seller/${u}` : undefined;
}

export function sellerPrefill(source: SellerPrefillSource, sellingAs: SellingAs): SellerPrefill {
  const url = sellerStoreUrl(source.username);
  const out: SellerPrefill = { business_profile: { ...(url ? { url } : {}), product_description: SELLER_PRODUCT_DESCRIPTION } };
  // A registered business answers the provider's company questions itself; only its store page and description are filled in.
  if (sellingAs !== "individual") return out;
  out.business_type = "individual";
  const person: NonNullable<SellerPrefill["individual"]> = {};
  const name = splitName(source.fullName);
  if (name) { person.first_name = name.first; person.last_name = name.last; }
  const email = clean(source.email);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) person.email = email;
  // Only a number the member has confirmed is passed on.
  const phone = source.phoneVerified === true ? usPhone(source.phone) : undefined;
  if (phone) person.phone = phone;
  const country = clean(source.addressCountry).toUpperCase();
  const line1 = clean(source.addressLine1), city = clean(source.addressCity), state = clean(source.addressState).toUpperCase(), zip = clean(source.addressZip);
  // A complete US address or none at all: half an address makes the provider's form harder, not easier.
  if ((country === "" || country === "US" || country === "USA") && line1 && city && /^[A-Z]{2}$/.test(state) && /^\d{5}(-\d{4})?$/.test(zip)) {
    person.address = { line1, city, state, postal_code: zip, country: "US" };
  }
  if (Object.keys(person).length) out.individual = person;
  return out;
}

/** Which of the member's details were filled in for them, in plain words for the page. */
export function prefillSummary(p: SellerPrefill): string[] {
  const list: string[] = [];
  if (p.individual?.first_name) list.push("Your name");
  if (p.individual?.email) list.push("Your email");
  if (p.individual?.phone) list.push("Your confirmed phone number");
  if (p.individual?.address) list.push("Your mailing address");
  if (p.business_profile?.url) list.push("Your PullBid Live store page as your website");
  return list;
}
