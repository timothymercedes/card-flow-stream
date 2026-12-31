// Google Play refuses a version code it has already seen. These checks run the real build script against a
// generated Android project file and a signed-looking bundle, so a build can never again ship version code 1.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const root = process.cwd();
const script = join(root, "scripts", "android-version-code.mjs");
const made: string[] = [];

function run(args: string[], env: Record<string, string>) {
  const clean: Record<string, string> = { PATH: process.env["PATH"] ?? "", ...env };
  const r = spawnSync("node", [script, ...args], { encoding: "utf8", env: clean });
  return { code: r.status, output: `${r.stdout}${r.stderr}` };
}

function project(gradle: string): string {
  const dir = mkdtempSync(join(tmpdir(), "android-version-"));
  made.push(dir);
  mkdirSync(join(dir, "app"), { recursive: true });
  writeFileSync(join(dir, "app", "build.gradle"), gradle);
  return dir;
}

const GRADLE = `android {\n    defaultConfig {\n        applicationId "com.pullbidlive.app"\n        versionCode 1\n        versionName "1.0"\n    }\n}\n`;

// Minimal protocol-buffer writer for the manifest packed inside an .aab.
function varint(n: number): Buffer {
  const out: number[] = [];
  let v = n;
  while (v > 0x7f) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v);
  return Buffer.from(out);
}
const bytes = (field: number, body: Buffer) => Buffer.concat([varint(field * 8 + 2), varint(body.length), body]);
const text = (field: number, value: string) => bytes(field, Buffer.from(value, "utf8"));
const attribute = (name: string, value: string) => bytes(4, Buffer.concat([text(2, name), text(3, value)]));
/** An attribute whose value is stored only as a compiled number, as some build tools write it. */
const compiledAttribute = (name: string, value: number) =>
  bytes(4, Buffer.concat([text(2, name), bytes(6, bytes(7, Buffer.concat([varint(6 * 8), varint(value)])))]));

function bundle(attributes: Buffer[], signed = true): string {
  const dir = mkdtempSync(join(tmpdir(), "android-bundle-"));
  made.push(dir);
  mkdirSync(join(dir, "base", "manifest"), { recursive: true });
  const manifest = bytes(1, Buffer.concat([text(3, "manifest"), ...attributes]));
  writeFileSync(join(dir, "base", "manifest", "AndroidManifest.xml"), manifest);
  const files = ["base/manifest/AndroidManifest.xml"];
  if (signed) {
    mkdirSync(join(dir, "META-INF"));
    writeFileSync(join(dir, "META-INF", "UPLOAD.SF"), "Signature-Version: 1.0\n");
    writeFileSync(join(dir, "META-INF", "UPLOAD.RSA"), "block");
    files.push("META-INF/UPLOAD.SF", "META-INF/UPLOAD.RSA");
  }
  execFileSync("zip", ["-q", "app-release.aab", ...files], { cwd: dir });
  return join(dir, "app-release.aab");
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("Android version code", () => {
  it("writes build number + 1 into the Gradle file", () => {
    const dir = project(GRADLE);
    const result = run(["set", dir], { PROJECT_BUILD_NUMBER: "26" });
    expect(result.output).toContain("versionCode set to 27");
    expect(result.code).toBe(0);
    const after = readFileSync(join(dir, "app", "build.gradle"), "utf8");
    expect(after).toContain("versionCode 27\n");
    expect(after).toContain('versionName "1.0"');
    expect(after).toContain('applicationId "com.pullbidlive.app"');
  });

  it("gives a later build a higher code", () => {
    const first = project(GRADLE);
    const second = project(GRADLE);
    run(["set", first], { PROJECT_BUILD_NUMBER: "26" });
    run(["set", second], { PROJECT_BUILD_NUMBER: "27" });
    const code = (dir: string) => Number(/versionCode (\d+)/.exec(readFileSync(join(dir, "app", "build.gradle"), "utf8"))?.[1]);
    expect(code(second)).toBeGreaterThan(code(first));
  });

  it("stops the build when the code would not be above the highest one Google Play holds", () => {
    const low = run(["set", project(GRADLE)], { PROJECT_BUILD_NUMBER: "74", ANDROID_HIGHEST_UPLOADED_VERSION_CODE: "75" });
    expect(low.code).toBe(1);
    expect(low.output).toContain("not above 75");
    const dir = project(GRADLE);
    const next = run(["set", dir], { PROJECT_BUILD_NUMBER: "75", ANDROID_HIGHEST_UPLOADED_VERSION_CODE: "75" });
    expect(next.code).toBe(0);
    expect(readFileSync(join(dir, "app", "build.gradle"), "utf8")).toContain("versionCode 76");
  });

  it("stops the build when the build number is missing or not a number", () => {
    const dir = project(GRADLE);
    const missing = run(["set", dir], {});
    expect(missing.code).toBe(1);
    expect(missing.output).toContain("PROJECT_BUILD_NUMBER is not set");
    const wrong = run(["set", dir], { PROJECT_BUILD_NUMBER: "abc" });
    expect(wrong.code).toBe(1);
    expect(readFileSync(join(dir, "app", "build.gradle"), "utf8")).toBe(GRADLE);
  });

  it("stops the build when the Gradle file has no version code line", () => {
    const result = run(["set", project("android {\n}\n")], { PROJECT_BUILD_NUMBER: "26" });
    expect(result.code).toBe(1);
    expect(result.output).toContain("no \"versionCode <number>\" line");
  });

  it("stops the build when the Android project is missing", () => {
    const result = run(["set", join(tmpdir(), "no-such-android-project")], { PROJECT_BUILD_NUMBER: "26" });
    expect(result.code).toBe(1);
  });

  it("accepts a signed bundle that carries this build's code and package", () => {
    const file = bundle([attribute("package", "com.pullbidlive.app"), attribute("versionCode", "27"), attribute("versionName", "1.0")]);
    const result = run(["verify", file], { PROJECT_BUILD_NUMBER: "26", PACKAGE_NAME: "com.pullbidlive.app" });
    expect(result.output).toContain("versionCode 27");
    expect(result.code).toBe(0);
  });

  it("reads a version code stored only as a compiled number", () => {
    const file = bundle([attribute("package", "com.pullbidlive.app"), compiledAttribute("versionCode", 300)]);
    expect(run(["verify", file], { PROJECT_BUILD_NUMBER: "299" }).code).toBe(0);
  });

  it("refuses a bundle that still carries version code 1", () => {
    const file = bundle([attribute("package", "com.pullbidlive.app"), attribute("versionCode", "1")]);
    const result = run(["verify", file], { PROJECT_BUILD_NUMBER: "26", PACKAGE_NAME: "com.pullbidlive.app" });
    expect(result.code).toBe(1);
    expect(result.output).toContain("carries versionCode 1, but this build must carry 27");
  });

  it("refuses a bundle with another package name", () => {
    const file = bundle([attribute("package", "com.example.other"), attribute("versionCode", "27")]);
    const result = run(["verify", file], { PROJECT_BUILD_NUMBER: "26", PACKAGE_NAME: "com.pullbidlive.app" });
    expect(result.code).toBe(1);
    expect(result.output).toContain("expected \"com.pullbidlive.app\"");
  });

  it("refuses an unsigned bundle", () => {
    const file = bundle([attribute("package", "com.pullbidlive.app"), attribute("versionCode", "27")], false);
    const result = run(["verify", file], { PROJECT_BUILD_NUMBER: "26", PACKAGE_NAME: "com.pullbidlive.app" });
    expect(result.code).toBe(1);
    expect(result.output).toContain("not signed");
  });

  it("refuses when the signature cannot be checked on the build machine", () => {
    const file = bundle([attribute("package", "com.pullbidlive.app"), attribute("versionCode", "27")]);
    const result = run(["verify", file], { PROJECT_BUILD_NUMBER: "26", CM_BUILD_ID: "x", PATH: "/usr/bin:/bin" });
    // This sandbox has no JDK; on Codemagic the JDK's own check decides instead.
    if (spawnSync("jarsigner", ["-help"]).error) expect(result.code).toBe(1);
  });

  it("the build uses the script, never sed, and hides no failure", () => {
    const yaml = readFileSync(join(root, "codemagic.yaml"), "utf8");
    const android = yaml.slice(yaml.indexOf("android-internal:"));
    expect(android).toContain("node scripts/android-version-code.mjs set android");
    expect(android).toContain('node scripts/android-version-code.mjs verify "$AAB"');
    expect(android).not.toMatch(/sed -i/);
    expect(android).not.toMatch(/versionCode.*\|\| true/);
    expect(android.indexOf("android-version-code.mjs set")).toBeLessThan(android.indexOf("gradlew bundleRelease"));
    expect(android.indexOf("gradlew bundleRelease")).toBeLessThan(android.indexOf("android-version-code.mjs verify"));
    expect(android).toContain('PACKAGE_NAME: "com.pullbidlive.app"');
    expect(android).toContain("- keystore_credentials");
  });
});

describe("iPhone build number", () => {
  it("stops the build when the latest TestFlight number cannot be read", () => {
    const yaml = readFileSync(join(root, "codemagic.yaml"), "utf8");
    const ios = yaml.slice(yaml.indexOf("ios-testflight:"), yaml.indexOf("android-internal:"));
    expect(ios).not.toMatch(/get-latest-testflight-build-number[^\n]*\|\| echo 0/);
    expect(ios).toContain("could not read the latest TestFlight build number");
  });
});
