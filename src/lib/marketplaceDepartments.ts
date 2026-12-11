import { validateVehicleDetails } from './vehicleListing';
import { isVehicleSubcategory, VEHICLE_ONLY_DETAILS } from './vehicleLock';
export const MARKET_DEPARTMENTS = [
  { value: 'automotive', label: 'Automotive', emoji: '🚘' },
  { value: 'electronics', label: 'Electronics', emoji: '💻' },
  { value: 'tools', label: 'Tools & Equipment', emoji: '🛠️' },
  { value: 'collectibles', label: 'Trading Cards & Collectibles', emoji: '✨' },
  { value: 'fashion', label: 'Fashion', emoji: '👟' },
  { value: 'home', label: 'Home & Furniture', emoji: '🛋️' },
  { value: 'sports_outdoors', label: 'Sports & Outdoors', emoji: '🏕️' },
  { value: 'gaming', label: 'Gaming', emoji: '🎮' },
  { value: 'business', label: 'Business & Industrial', emoji: '🏭' },
  { value: 'music', label: 'Music & Entertainment', emoji: '🎸' },
] as const;

export type ProductDetails = Record<string, string>;
export const GENERAL_CONDITIONS = ['New', 'Like new', 'Good', 'Fair', 'For parts'];
export function listingDepartment(listing: { department?: string | null; category?: string | null }) {
  return listing.department || (MARKET_DEPARTMENTS.find(d => d.value !== 'collectibles' && d.value === listing.category)?.value ?? 'collectibles');
}
/** True when automotive details describe a complete vehicle rather than a part or accessory. */
export function describesVehicle(details: ProductDetails) {
  return isVehicleSubcategory(details['type']) || VEHICLE_ONLY_DETAILS.some(k => (details[k] ?? '').trim() !== '');
}
/** Detail fields per department. Automotive parts use brand, part number and fitment; only complete vehicles (type) use vehicle fields. */
export function detailFields(department: string, type?: string) {
  if (department === 'automotive') return isVehicleSubcategory(type) ? ['make', 'model', 'year', 'mileage', 'location'] : ['brand', 'part_number', 'fits'];
  if (department === 'electronics') return ['brand', 'model'];
  if (department === 'tools') return ['brand', 'type'];
  if (department === 'collectibles') return ['grading_company', 'grade'];
  return ['brand', 'model'];
}
/** Search filters per department; vehicle filters appear only once the Owner has opened vehicle sales. */
export function filterFields(department: string, vehiclesOpen = false) {
  if (department === 'automotive') return vehiclesOpen ? ['make', 'model', 'year', 'max_mileage', 'location'] : ['brand'];
  return department === 'all' ? ['brand'] : detailFields(department);
}
export function retainCommonFilters(filters: ProductDetails) {
  return Object.fromEntries(Object.entries(filters).filter(([k]) => ['min_price','max_price','brand','kind','sort','sale_format'].includes(k)));
}
export function matchesProductSearch(listing: Record<string, unknown>, query: string) {
  const department = listingDepartment(listing);
  return [listing.title, listing.description, listing.category, listing.tcg_set, listing.tcg_number,
    listing.storefront_name, listing.storefront_username, MARKET_DEPARTMENTS.find(d => d.value === department)?.label,
    ...Object.values((listing.product_details ?? {}) as ProductDetails)].join(' ').toLowerCase().includes(query.toLowerCase().trim());
}
export function validateProductDetails(details: ProductDetails, department?: string) {
  for (const [key, value] of Object.entries(details)) {
    if (value.length > 200) return `${key.replaceAll('_', ' ')} must be at most 200 characters`;
    if (['year','mileage'].includes(key) && value && (!/^\d+$/.test(value) || Number(value) < 0)) return `Enter a valid ${key}`;
  }
  if (department === 'automotive' && describesVehicle(details)) return validateVehicleDetails(details);
  return null;
}
/** The detail that names who made the product: the make for vehicles, the brand for everything else; none for collectibles. */
export function makerField(department: string, type?: string): 'make' | 'brand' | null {
  return department === 'collectibles' ? null : department === 'automotive' && isVehicleSubcategory(type) ? 'make' : 'brand';
}
/** Honest answers a seller may give when a product has no brand or it is not known. */
export const NO_BRAND_CHOICES = ['Unbranded', 'Unknown'] as const;
/** Search tags: up to ten short words or phrases, without duplicates, saved as one comma-separated line. */
export function cleanSearchTags(value: string): string {
  const seen = new Set<string>();
  return value.split(',').map(t => t.trim().replace(/\s+/g, ' ').slice(0, 30)).filter(t => t && !seen.has(t.toLowerCase()) && !!seen.add(t.toLowerCase())).slice(0, 10).join(', ');
}
/**
 * What a listing must say about itself so shoppers can find it. The fields follow the department: general
 * merchandise needs a subcategory and a brand (or make), never trading-card details; collectibles need their category.
 */
export function classificationProblem(department: string, category: string, details: ProductDetails): string | null {
  if (department === 'collectibles') return category ? null : 'Pick a category';
  if (!details['type']) return 'Pick a subcategory';
  const maker = makerField(department, details['type']);
  if (maker && !(details[maker] ?? '').trim()) return maker === 'make' ? 'Add the make' : 'Add a brand, or choose Unbranded or Unknown';
  return null;
}
