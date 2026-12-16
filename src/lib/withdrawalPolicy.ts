import { z } from "zod";

// Stripe enforces its destination/currency limits; PullBid adds no minimum.
export const withdrawalRequestInput = z.object({
  amountCents: z.number().int().positive(),
  requestKey: z.string().min(8).max(100).optional(),
});

export function canRequestWithdrawal(input: { enabled: boolean; frozen: boolean; inFlight: boolean; availableCents: number }): boolean {
  return input.enabled && !input.frozen && !input.inFlight && Number.isInteger(input.availableCents) && input.availableCents > 0;
}