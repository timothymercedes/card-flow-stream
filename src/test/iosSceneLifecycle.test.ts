// iOS 27 closes an app at launch when it has not adopted the scene lifecycle.
// These checks keep the Capacitor version, the generated Xcode project and the
// Codemagic recipe from drifting back to a build that would crash on open.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const root = process.cwd();
const script = join(root, "scripts", "verify-ios-scene.mjs");
const template = join(root, "node_modules", "@capacitor", "cli", "assets", "ios-spm-template.tar.gz");
const made: string[] = [];

function freshProject(): string {
  const dir = mkdtempSync(join(tmpdir(), "ios-scene-"));
  made.push(dir);
  execFileSync("tar", ["-xzf", template, "-C", dir]);
  return dir;
}

function check(iosDir: string) {
  const run = spawnSync("node", [script, iosDir, root], { encoding: "utf8" });
  return { code: run.status, output: `${run.stdout}${run.stderr}` };
}

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("iOS scene lifecycle", () => {
  it("uses a Capacitor version that generates the scene lifecycle", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    for (const name of ["@capacitor/core", "@capacitor/cli", "@capacitor/ios", "@capacitor/android"]) {
      const range = pkg.dependencies[name] ?? "";
      const [major = 0, minor = 0] = range.replace(/^[^0-9]*/, "").split(".").map(Number);
      expect(major > 8 || (major === 8 && minor >= 5), `${name} ${range}`).toBe(true);
    }
  });

  it("accepts the project Capacitor generates", () => {
    const result = check(freshProject());
    expect(result.output).toContain("check passed");
    expect(result.code).toBe(0);
  });

  it("refuses a project without SceneDelegate.swift", () => {
    const dir = freshProject();
    rmSync(join(dir, "App", "App", "SceneDelegate.swift"));
    const result = check(dir);
    expect(result.code).toBe(1);
    expect(result.output).toContain("SceneDelegate.swift is missing");
  });

  it("refuses a project whose Info.plist has no scene manifest", () => {
    const dir = freshProject();
    const plist = join(dir, "App", "App", "Info.plist");
    const text = readFileSync(plist, "utf8");
    const start = text.indexOf("<key>UIApplicationSceneManifest</key>");
    const end = text.indexOf("<key>UILaunchStoryboardName</key>");
    expect(start).toBeGreaterThan(-1);
    writeFileSync(plist, text.slice(0, start) + text.slice(end));
    const result = check(dir);
    expect(result.code).toBe(1);
    expect(result.output).toContain("no UIApplicationSceneManifest");
  });

  it("refuses an AppDelegate that does not connect scenes", () => {
    const dir = freshProject();
    const file = join(dir, "App", "App", "AppDelegate.swift");
    writeFileSync(file, readFileSync(file, "utf8").replace("configurationForConnecting", "configurationRemoved"));
    const result = check(dir);
    expect(result.code).toBe(1);
    expect(result.output).toContain("configurationForConnecting");
  });

  it("checks the project before archiving and the built app before upload", () => {
    const recipe = readFileSync(join(root, "codemagic.yaml"), "utf8");
    const ios = recipe.slice(recipe.indexOf("ios-testflight:"), recipe.indexOf("android-internal:"));
    const afterSync = ios.indexOf("node scripts/verify-ios-scene.mjs ios");
    const afterEdits = ios.lastIndexOf("node scripts/verify-ios-scene.mjs ios");
    const archive = ios.indexOf("xcode-project build-ipa");
    const builtCheck = ios.indexOf("UISceneDelegateClassName");
    const publishing = ios.indexOf("publishing:");
    expect(afterSync).toBeGreaterThan(ios.indexOf("bunx cap sync ios"));
    expect(afterEdits).toBeGreaterThan(ios.indexOf("CFBundleURLSchemes"));
    expect(afterEdits).toBeLessThan(archive);
    expect(builtCheck).toBeGreaterThan(archive);
    expect(builtCheck).toBeLessThan(publishing);
  });
});
