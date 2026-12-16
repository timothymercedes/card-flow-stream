// Owner read-out for controlled live-money testing. Reads Stripe and server settings; changes nothing.
import { loadControlledTestAccountList } from "./liveTestAccounts.server";
import { controlledTestAccounts, controlledTestCapCents, CONTROLLED_TEST_APPROVAL_SETTING, CONTROLLED_TEST_CAP_SETTING, liveSellerSalesOpen } from "./paymentConfirmation";
import { TANGIBLE_GOODS_TAX_CODE } from "./tax/taxProvider.server";

export type TaxSetup = { ok: true; status: string; headOfficeState: string | null; defaultTaxCode: string | null; states: { state: string; status: string }[] } | { ok: false };

async function taxSetup(env: "sandbox" | "live"): Promise<TaxSetup> {
  try {
    const { createStripeClient } = await import("./paymentClients.server");
    const stripe = createStripeClient(env);
    const [settings, regs] = await Promise.all([stripe.tax.settings.retrieve(), stripe.tax.registrations.list({ status: "all", limit: 100 })]);
    return {
      ok: true, status: String(settings.status), headOfficeState: settings.head_office?.address?.state ?? null,
      defaultTaxCode: settings.defaults?.tax_code ?? null,
      states: regs.data.filter((r) => r.country === "US").map((r) => ({ state: String((r.country_options as { us?: { state?: string } }).us?.state ?? "?"), status: String(r.status) }))
        .sort((a, b) => a.state.localeCompare(b.state)),
    };
  } catch { return { ok: false }; }
}

export async function liveTestReadiness(env: Record<string, string | undefined>) {
  const [live, test, list] = await Promise.all([taxSetup("live"), taxSetup("sandbox"), loadControlledTestAccountList()]);
  const accounts = controlledTestAccounts(list);
  const approved = env[CONTROLLED_TEST_APPROVAL_SETTING] === "true";
  const collecting = live.ok ? live.states.filter((s) => s.status === "active").map((s) => s.state) : [];
  return {
    publicSalesOpen: liveSellerSalesOpen(env["LIVE_SELLER_SALES_RELEASED"]),
    controlledApproved: approved, testAccounts: accounts.length, capCents: controlledTestCapCents(env[CONTROLLED_TEST_CAP_SETTING]),
    controlledActive: approved && accounts.length >= 2,
    live, test, liveCollectingStates: collecting, testTaxCode: TANGIBLE_GOODS_TAX_CODE,
  };
}
