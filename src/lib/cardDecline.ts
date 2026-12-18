/**
 * Plain, actionable reasons for a refused card. Card networks give a code; the buyer gets a sentence saying what to do.
 * Never repeats raw provider text for security-sensitive codes (stolen, lost, fraud): those read as a general decline.
 */
const BY_DECLINE: Record<string, string> = {
  insufficient_funds: "Your card has insufficient funds. Use another card or add funds, then retry.",
  card_velocity_exceeded: "Your card's spending limit was reached. Use another card or contact your bank.",
  withdrawal_count_limit_exceeded: "Your card's spending limit was reached. Use another card or contact your bank.",
  expired_card: "This card has expired. Add a current card.",
  incorrect_cvc: "The security code is incorrect. Check the 3 or 4 digits and try again.",
  invalid_cvc: "The security code is incorrect. Check the 3 or 4 digits and try again.",
  incorrect_number: "The card number is incorrect. Check it and try again.",
  invalid_number: "The card number is incorrect. Check it and try again.",
  incorrect_zip: "The ZIP code does not match the card. Check it and try again.",
  invalid_expiry_month: "The expiry date is incorrect. Check it and try again.",
  invalid_expiry_year: "The expiry date is incorrect. Check it and try again.",
  card_not_supported: "This card does not support this kind of purchase. Use another card.",
  currency_not_supported: "This card cannot pay in US dollars. Use another card.",
  transaction_not_allowed: "Your bank does not allow this purchase on this card. Use another card or contact your bank.",
  do_not_honor: "Your bank declined the payment without giving a reason. Contact your bank or use another card.",
  generic_decline: "Your bank declined the payment without giving a reason. Contact your bank or use another card.",
  call_issuer: "Your bank declined the payment. Contact your bank or use another card.",
  authentication_required: "Your bank needs you to confirm this payment. Retry and complete your bank's check.",
  approve_with_id: "Your bank could not approve the payment. Retry, or contact your bank.",
  issuer_not_available: "Your bank could not be reached. Retry in a moment or use another card.",
  processing_error: "The payment could not be processed. Retry in a moment.",
  try_again_later: "The payment could not be processed. Retry in a moment.",
  testmode_decline: "This is a test card number and cannot be used for a real payment. Use a real card.",
  live_mode_test_card: "This is a test card number and cannot be used for a real payment. Use a real card.",
};
const BY_CODE: Record<string, string> = {
  expired_card: BY_DECLINE["expired_card"]!,
  incorrect_cvc: BY_DECLINE["incorrect_cvc"]!,
  invalid_cvc: BY_DECLINE["incorrect_cvc"]!,
  incorrect_number: BY_DECLINE["incorrect_number"]!,
  invalid_number: BY_DECLINE["incorrect_number"]!,
  incorrect_zip: BY_DECLINE["incorrect_zip"]!,
  invalid_expiry_month: BY_DECLINE["invalid_expiry_month"]!,
  invalid_expiry_year: BY_DECLINE["invalid_expiry_year"]!,
  incomplete_number: "Enter the full card number.",
  incomplete_expiry: "Enter the card's expiry date.",
  incomplete_cvc: "Enter the card's security code.",
  incomplete_zip: "Enter the card's ZIP code.",
  processing_error: BY_DECLINE["processing_error"]!,
  authentication_required: BY_DECLINE["authentication_required"]!,
  setup_intent_authentication_failure: "Your bank did not confirm this card. Try again or use another card.",
  payment_intent_authentication_failure: "Your bank did not confirm this payment. Try again or use another card.",
  card_declined: "Your card was declined. Contact your bank or use another card.",
};
export const CARD_DECLINE_FALLBACK = "Your card was declined. Contact your bank or use another card.";

type ErrorLike = { code?: string | null; decline_code?: string | null; type?: string | null; message?: string | null; raw?: { code?: string | null; decline_code?: string | null; message?: string | null } } | null | undefined;

/** The sentence a buyer reads for a refused card. Returns null when the failure is not a card problem. */
export function cardDeclineReason(error: ErrorLike): string | null {
  if (!error) return null;
  const decline = error.decline_code ?? error.raw?.decline_code ?? null;
  const code = error.code ?? error.raw?.code ?? null;
  if (decline && BY_DECLINE[decline]) return BY_DECLINE[decline]!;
  if (code && BY_CODE[code]) return BY_CODE[code]!;
  if (decline || code === "card_declined" || error.type === "card_error" || error.type === "StripeCardError") return CARD_DECLINE_FALLBACK;
  return null;
}
