export type PickupPlaceDraft = { label: string; address: string; city: string; state: string; postalCode: string; areaLabel: string };
/** Same limits the server checks (pickupSelling.functions placeInput), so the Save button only lights up for addresses that will be accepted. */
export function pickupPlaceReady(f: PickupPlaceDraft): boolean {
  return f.address.trim().length >= 3 && f.address.trim().length <= 200 && f.city.trim().length >= 1 && /^[A-Za-z]{2}$/.test(f.state.trim())
    && /^\d{5}(-\d{4})?$/.test(f.postalCode.trim()) && f.areaLabel.trim().length >= 2 && f.label.trim().length <= 60;
}
