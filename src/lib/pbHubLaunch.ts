/** PB Store readiness is separate from the original evidence trackers. */
export const PB_HUB_CLOSED_MESSAGE = 'PB Store is coming soon. Purchases are closed until Phase 2.';
export function pbHubCanActivate(input: { phase2Ready: boolean; stocked: boolean }): boolean {
  return input.phase2Ready && input.stocked;
}
export function phase1ShoppingItem(channel: string | null | undefined): boolean { return channel !== 'pb_store'; }
export const PB_HUB_DEFERRED_REQUIREMENTS = [
  'Purchased inventory and stock acceptance', 'Separate Stripe integration and financial configuration',
  'Fulfillment operations and shipping accounting', 'Owner-approved Phase 2 opening',
] as const;
