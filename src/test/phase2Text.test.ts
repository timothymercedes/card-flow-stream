import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DISCOVERY_TEXT } from "@/lib/discoveryText";
import { memberErrorText } from "@/lib/phase2Text";
import { SMART_CHECKOUT_CONSENT } from "@/lib/liveSmartCheckout";
import i18n from "@/i18n";
import es from "@/i18n/p2/es.json";
import fr from "@/i18n/p2/fr.json";
import de from "@/i18n/p2/de.json";
import pt from "@/i18n/p2/pt.json";
import ja from "@/i18n/p2/ja.json";
import zh from "@/i18n/p2/zh.json";

const bundles: Record<string, Record<string, string>> = { es, fr, de, pt, ja, zh };

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

/** Every sentence written directly inside tx("…"), tx('…') or tx(`…`). */
function usedSentences(): Map<string, string> {
  const pattern = /\btx\(\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`([^`$]*)`)/g;
  const used = new Map<string, string>();
  for (const file of sourceFiles("src")) {
    for (const match of readFileSync(file, "utf8").matchAll(pattern)) {
      const raw = match[1] ?? match[2] ?? match[3];
      if (raw === undefined) continue;
      used.set(raw.replace(/\\(["'])/g, "$1"), file);
    }
  }
  return used;
}

const dynamicPurchaseSentences = [
  SMART_CHECKOUT_CONSENT,
  "Payment Authorized", "Pending Shipment", "Label Created", "Refund Pending", "Refund Approved", "Partial Refund", "Refund Denied", "Cancellation Pending", "Chargeback Open", "Chargeback Lost", "Admin Review", "Item not received", "Item not as described", "Counterfeit / fake", "Fraud / scam", "Flash", "Flash off", "Version", "Camera", "Decoder", "Frames", "Last read", "Match", "Account", "Financials", "Payouts",
  "Awaiting Payment", "Paid", "Refunded", "All", "Awaiting", "Shipped", "Delivered",
  "Item", "Local Pickup Protection fee", "Card processing", "Shipping (you collect in person)", "Sales tax", "To pay by card today", "Total today",
  "Buy Now", "Items from your cart", "Unable to start checkout", "Checkout couldn't start.",
  "That didn't go through. No payment was taken. Please try again.", "Couldn't confirm the pickup. Please try again.",
  "Local pickup isn't switched on yet.", "This pickup was already confirmed", "Pickup confirmed", "The order address could not be corrected.",
  "Real payments are not open yet. No charge was made.", "This accepted offer was not paid within 30 minutes, so it has expired. You were not charged.", "Production testing is switched off. No charge was made.",
];

describe("seven languages for every page sentence", () => {
  const used = usedSentences();
  it("finds the sentences pages use", () => {
    expect(used.size).toBeGreaterThan(500);
  });
  it("has all six translations for each sentence, with its placeholders", () => {
    const missing: string[] = [];
    for (const [sentence, file] of used) {
      if (sentence in DISCOVERY_TEXT) continue;
      for (const [language, bundle] of Object.entries(bundles)) {
        const text = bundle[sentence];
        const placeholders = sentence.match(/{{\w+}}/g) ?? [];
        if (!text?.trim() || !placeholders.every((p) => text.includes(p))) missing.push(`${language}: ${sentence} (${file})`);
      }
    }
    expect(missing).toEqual([]);
  });
  it("has all six translations for dynamic purchase statuses, consent and refusal fallbacks", () => {
    for (const sentence of dynamicPurchaseSentences) {
      for (const [language, bundle] of Object.entries(bundles)) expect(bundle[sentence], `${language}: ${sentence}`).toBeTruthy();
    }
  });
  it("translates known refusals and hides unknown technical errors in all seven languages", async () => {
    for (const language of ["en", ...Object.keys(bundles)]) {
      await i18n.changeLanguage(language);
      expect(memberErrorText("Declined")).toBe(language === "en" ? "Declined" : bundles[language]!["Declined"]);
      expect(memberErrorText(new Error("private provider detail"))).toBe(language === "en" ? "Please try again." : bundles[language]!["Please try again."]);
    }
  });
});

it("keeps payment reconciliation as no-retry guidance in every language", async () => {
  const key = "Payment reconciliation required; do not retry yet.";
  for (const language of ["en", ...Object.keys(bundles)]) {
    await i18n.changeLanguage(language);
    expect(memberErrorText(new Error(key))).toBe(language === "en" ? key : bundles[language]![key]);
    expect(memberErrorText(new Error(key))).not.toBe(memberErrorText(new Error("PRIVATE_PROVIDER_FAILURE")));
  }
  await i18n.changeLanguage("en");
});

describe("checkout refusals a buyer must be able to read", () => {
  it("shows why a real payment was refused instead of a generic failure", async () => {
    const { LIVE_SALES_CLOSED_MESSAGE } = await import("@/lib/paymentConfirmation");
    const { productionTestRefusal } = await import("@/lib/productionTesting");
    for (const reason of [LIVE_SALES_CLOSED_MESSAGE, productionTestRefusal("disabled"), "This accepted offer was not paid within 30 minutes, so it has expired. You were not charged."]) {
      await i18n.changeLanguage("en");
      expect(memberErrorText(new Error(reason), "Unable to start checkout")).toBe(reason);
      await i18n.changeLanguage("es");
      expect(memberErrorText(new Error(reason), "Unable to start checkout")).toBe(bundles["es"]![reason]);
    }
    await i18n.changeLanguage("en");
  });
});
