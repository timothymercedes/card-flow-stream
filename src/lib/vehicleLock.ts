// Temporary Automotive Vehicle Lock (Owner directive, Dec 11 2026).
// Complete vehicles are "Coming Soon"; automotive parts and accessories sell normally.
// The database package in release-candidates/vehicle-lock holds the same rules as triggers, so the
// lock does not depend on these screens. Both sides are checked against the same list of examples
// (release-candidates/vehicle-lock/cases.tsv), so they cannot drift apart unnoticed.
import type { ProductDetails } from './marketplaceDepartments';

/** Complete-vehicle subcategories of Automotive. Locked until the Owner activates vehicle sales. */
export const VEHICLE_SUBCATEGORIES = ['Cars & SUVs', 'Trucks', 'Motorcycles', 'ATVs & UTVs', 'RVs & Campers', 'Commercial Vehicles', 'Trailers & Other Vehicles'] as const;
/** Automotive subcategories that stay fully open. */
export const AUTO_PART_SUBCATEGORIES = ['Parts', 'Tires & Wheels', 'Automotive Electronics', 'Tools', 'Detailing Supplies', 'Accessories'] as const;
const VEHICLE_TYPE_KEYS = new Set<string>([...VEHICLE_SUBCATEGORIES, 'Vehicles'].map(s => s.toLowerCase()));
/** Details only a complete vehicle carries. */
export const VEHICLE_ONLY_DETAILS = ['mileage', 'odometer_status', 'vin', 'vin_masked', 'vehicle_type', 'title_status', 'transmission'] as const;

export const VEHICLE_LOCK_CODE = 'VEHICLE_SALES_COMING_SOON';
export const VEHICLE_COMING_SOON = {
  badge: 'Coming Soon',
  title: 'PullBid Live Automotive — Coming Soon',
  body: "We're preparing a secure vehicle marketplace for private sellers and dealerships. Stay tuned for our upcoming automotive experience.",
  parts: 'Tires, wheels, replacement parts, automotive electronics, tools, detailing supplies and accessories are available now.',
  seller: 'Vehicle listings are coming soon. Parts and accessories can be listed now — choose a parts subcategory and name the part in the title (for example "Front bumper for 2015 Honda Civic").',
} as const;

export function isVehicleSubcategory(type: string | null | undefined) {
  return !!type && VEHICLE_TYPE_KEYS.has(type.trim().toLowerCase());
}

const YEAR = /\b(19[0-9]{2}|20[0-3][0-9])\b/;
const MAKE = /\b(ford|chevrolet|chevy|gmc|dodge|ram|jeep|chrysler|cadillac|buick|lincoln|tesla|toyota|honda|nissan|mazda|subaru|mitsubishi|lexus|acura|infiniti|hyundai|kia|genesis|bmw|mercedes|audi|volkswagen|vw|porsche|volvo|jaguar|land rover|range rover|fiat|alfa romeo|ferrari|lamborghini|maserati|bentley|mclaren|harley|yamaha|kawasaki|suzuki|ducati|triumph|polaris|can-am|freightliner|peterbilt|kenworth|mack|winnebago|airstream|rivian|lucid|pontiac|saturn|oldsmobile|mercury|hummer|saab|scion|isuzu)\b/;
const NOUN = /\b(sedan|coupe|convertible|hatchback|minivan|suv|pickup truck|pickup|motorcycle|motorbike|dirt bike|atv|utv|side by side|four wheeler|quad bike|rv|motorhome|camper van|travel trailer|fifth wheel|semi truck|box truck|dump truck|tow truck|cargo van|utility trailer|enclosed trailer|car hauler|golf cart)\b/;
// Ignore fulfillment wording only when matching vehicle nouns, never VIN/mileage/title evidence.
// A pickup truck remains a vehicle even when its description also offers local pickup.
const PICKUP_FULFILLMENT = /\b(local|in[- ]person)\s+pickup\b(?!\s+truck\b)|\bpickup\b(?!\s+truck\b)(?=\s+(available|only|in|at|near|by appointment)\b)/g;
const MILES = /\b[0-9]{1,3}(,[0-9]{3}| ?k)? (original |actual |highway )?(miles|mi)\b/;
const PAPERS = /\b((clean|clear|salvage|rebuilt|branded|lien free) title|title in hand|runs and drives|odometer reads|one owner|carfax)\b/;
const VIN = /\bvin\b[^a-z0-9]{0,5}[a-hj-npr-z0-9]{11,17}\b/;
const REPLICA = /\b(hot wheels|matchbox|diecast|die-cast|die cast|toy|toys|model kit|scale model|1[:/][0-9]{2}|rc|remote control|lego|funko|poster|card|cards|sticker|stickers|decal|decals|manual|brochure|keychain|power wheels|ride on|ride-on|pedal car|book|magazine|video game|game|ps4|ps5|xbox|nintendo|shirt|hoodie|hat|sign|print|photo)\b/;
const PART = /\b(part|parts|fits|fit|compatible|oem|aftermarket|set of|pair of|wheel|wheels|rim|rims|tire|tires|bumper|hood|fender|grille|door|engine|motor|transmission|headlight|headlights|taillight|taillights|light|lights|mirror|seat|seats|cover|covers|mat|mats|battery|exhaust|muffler|radiator|alternator|starter|brake|brakes|rotor|rotors|shock|shocks|strut|struts|filter|sensor|stereo|radio|speaker|speakers|charger|mount|holder|rack|hitch|helmet|jacket|gloves|stand|lift|jack|tool|tools|kit|wax|polish|cleaner|shell|cap|key|fob|emblem|badge|spoiler|tent|awning|tarp|ramp|ramps|winch|plow|trim|panel|console|dash|dashboard|steering wheel|axle|carburetor|turbo|intake|harness|module|pump|hose|belt|bulb|bulbs|wiper|wipers|antenna|camera|gps|dash cam|liner|tonneau|toolbox)\b/;

export type VehicleCandidate = { department?: string | null; title?: string | null; description?: string | null; product_details?: ProductDetails | Record<string, unknown> | null };

/**
 * Whether a listing is a complete vehicle. Structured details decide inside Automotive; the wording decides
 * anywhere, so a vehicle cannot be listed under parts or an unrelated department. Replicas, toys and named
 * parts are never treated as vehicles.
 */
export function readsAsVehicle(l: VehicleCandidate): boolean {
  const d = (l.product_details ?? {}) as Record<string, unknown>;
  const auto = l.department === 'automotive';
  if (auto && isVehicleSubcategory(typeof d['type'] === 'string' ? d['type'] : '')) return true;
  if (auto && VEHICLE_ONLY_DETAILS.some(k => String(d[k] ?? '').trim() !== '')) return true;
  const title = (l.title ?? '').toLowerCase();
  const text = `${title} ${(l.description ?? '').toLowerCase()}`;
  // Replica and part words are read in the title only, so a description cannot be used to disguise a vehicle.
  if (REPLICA.test(title)) return false;
  if (VIN.test(text)) return true;
  const nounText = text.replace(PICKUP_FULFILLMENT, ' ');
  const year = YEAR.test(text), make = MAKE.test(text), noun = NOUN.test(nounText), part = PART.test(title);
  if ((make || noun) && PAPERS.test(text) && !part) return true;
  if (year && (make || noun) && MILES.test(text) && !part) return true;
  if (year && noun && !part) return true;
  if (auto && year && make && !part) return true;
  return false;
}

/** The sentence a seller sees when the lock stops a listing; null when nothing is stopped. */
export function vehicleLockProblem(l: VehicleCandidate, vehiclesOpen: boolean): string | null {
  return !vehiclesOpen && readsAsVehicle(l) ? VEHICLE_COMING_SOON.seller : null;
}

/** Turns the database's refusal into the seller sentence; other errors pass through unchanged. */
export function vehicleLockMessage(error: unknown): string | null {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : String((error as { message?: unknown } | null)?.message ?? '');
  return text.includes(VEHICLE_LOCK_CODE) ? VEHICLE_COMING_SOON.seller : null;
}
