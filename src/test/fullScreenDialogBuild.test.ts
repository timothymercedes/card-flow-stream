import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { transform } from "lightningcss";

// Dec 16 2026: the published build merged "translate:none; transform:none" into a transform and dropped the translate,
// so full-screen editors stayed centred by -50% and opened half off the left and top of phones. The preview kept the line.
const css = readFileSync("src/styles.css", "utf8");
const published = (rule: string) => transform({ filename: "styles.css", code: Buffer.from(rule), minify: true }).code.toString();
const rule = (re: RegExp) => { const m = css.match(re); if (!m) throw new Error(`rule not found: ${re}`); return m[0]; };

describe("full-screen windows survive the published build", () => {
  it("the published build really drops translate:none beside transform:none (why the rule below exists)", () => {
    expect(published(".d{left:0;translate:none;transform:none}")).not.toContain("translate:none");
  });
  it("no stylesheet rule relies on translate:none", () => {
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/translate\s*:\s*none/);
  });
  it.each([
    ["Edit Profile", /\.personal-dialog\.profile-editor-dialog \{[^}]*\}/],
    ["profile windows on phones", /\.personal-dialog,\.personal-dialog\.studio-dialog \{[^}]*\}/],
    ["Design Studio on phones", /\.studio-dialog \{ width:100%;max-width:100%;height:100dvh[^}]*\}/],
  ])("%s keeps its centring offsets zeroed after the published build", (_name, re) => {
    const out = published(rule(re));
    expect(out).toContain("--tw-translate-x:0px");
    expect(out).toContain("--tw-translate-y:0px");
    expect(out).toContain("left:0");
  });
});
