// Asks Stripe Tax, in TEST MODE ONLY, for the tax on sample orders and checks the answer
// against the Stage 3 rules. Makes no charge, no customer, no order and no database call.
// Run: bun scripts/tax-stage3/stripe-test-mode-smoke.ts
import Stripe from "stripe";
import { resolveTaxDestination } from "../../release-candidates/tax-stage3/destinationTax";
import { quoteDestinationTax, type StripeTaxApi } from "../../release-candidates/tax-stage3/stripeTaxRates";

const key = process.env["STRIPE_TEST_SECRET_KEY"] ?? "";
if (!key.startsWith("sk_test_")) { console.log("BLOCKED: no Stripe test key (must start with sk_test_)"); process.exit(2); }
const stripe = new Stripe(key);
const samples = [
  { name: "New York, NY 10001", shipTo: { country: "US", state: "NY", postalCode: "10001" } },
  { name: "Los Angeles, CA 90012", shipTo: { country: "US", state: "CA", postalCode: "90012" } },
  { name: "Austin, TX 78701", shipTo: { country: "US", state: "TX", postalCode: "78701" } },
  { name: "Portland, OR 97201 (no sales tax state)", shipTo: { country: "US", state: "OR", postalCode: "97201" } },
];
let failed = 0;
for (const s of samples) {
  const d = resolveTaxDestination(s.shipTo);
  if (!d.ok) { console.log(`FAIL ${s.name}: destination refused`); failed++; continue; }
  try {
    const q = await quoteDestinationTax(stripe.tax as unknown as StripeTaxApi, { environment: "sandbox", orderRef: "stage3-smoke", destination: d.destination, merchandiseCents: 1999, shippingCents: 80 });
    const lines = q.lines.map((l) => `${l.applies_to}/${l.jurisdiction_level} ${l.jurisdiction_name} ${(l.rate_ppm / 10000).toFixed(3)}% = ${l.tax_cents}c`).join("; ");
    console.log(`PASS ${s.name}: total tax ${q.totalTaxCents}c on 1999c + 80c shipping; lines add up; ${lines || "no tax lines"}${q.zeroTaxReasons.length ? ` (reason: ${q.zeroTaxReasons.join(",")})` : ""}`);
  } catch (e) {
    failed++;
    const err = e as { code?: string; type?: string; message?: string };
    console.log(`FAIL ${s.name}: ${err.code ?? err.type ?? "error"} ${String(err.message ?? "").slice(0, 160)}`);
  }
}
console.log(failed ? `${failed} sample(s) failed` : "all samples answered");
process.exit(failed ? 1 : 0);
