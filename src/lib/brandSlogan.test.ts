import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { BRAND_SLOGAN } from "./brandSlogan";
import { DISCOVERY_TEXT } from "./discoveryText";
import { LAUNCH_COPY } from "./launchCampaign";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|json)$/.test(name) && !name.includes(".test.") ? [path] : [];
  });
}

describe("official slogan", () => {
  it("is the owner's exact wording", () => {
    expect(BRAND_SLOGAN).toBe("Your marketplace. Your community. Your opportunity to connect.");
  });
  it("is translated into the six other supported languages", () => {
    expect(DISCOVERY_TEXT[BRAND_SLOGAN]).toHaveLength(6);
  });
  it("is the launch page slogan too, with no division tagline", () => {
    expect(LAUNCH_COPY.tagline).toBe(BRAND_SLOGAN);
  });
  it("leaves no retired tagline in the app", () => {
    const retired = [/bid can hit/i, /Discover\. Collect\. Shop\. Connect\./];
    for (const file of sourceFiles("src")) {
      const text = readFileSync(file, "utf8");
      for (const pattern of retired) expect(pattern.test(text), `${file} still has ${pattern}`).toBe(false);
    }
  });
});
