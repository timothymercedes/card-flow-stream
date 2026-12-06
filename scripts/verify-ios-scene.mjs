#!/usr/bin/env node
// Fails the iOS build when the generated Xcode project has not adopted Apple's
// scene lifecycle. Without it iOS 27 kills the app at launch
// (UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption), which shows
// as a black screen that closes at once. Run after `cap add ios` / `cap sync`
// and again after the Info.plist edits, before archiving.
//
// Usage: node scripts/verify-ios-scene.mjs [iosDir=ios] [packageRoot=.]
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const MIN_CAPACITOR_IOS = [8, 5, 0];
export const MIN_IOS_DEPLOYMENT_TARGET = "15.0";

export function versionAtLeast(version, min) {
  const parts = String(version).split("-")[0].split(".").map((n) => Number.parseInt(n, 10));
  for (let i = 0; i < 3; i += 1) {
    const have = parts[i] ?? 0;
    const need = min[i] ?? 0;
    if (Number.isNaN(have)) return false;
    if (have !== need) return have > need;
  }
  return true;
}

function read(path) {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

/** Returns the list of problems; an empty list means the project is ready. */
export function findSceneProblems(iosDir = "ios", packageRoot = ".") {
  const problems = [];
  const app = join(iosDir, "App", "App");

  const pkg = read(join(packageRoot, "node_modules", "@capacitor", "ios", "package.json"));
  if (!pkg) {
    problems.push("@capacitor/ios is not installed");
  } else {
    const version = JSON.parse(pkg).version;
    if (!versionAtLeast(version, MIN_CAPACITOR_IOS)) {
      problems.push(`@capacitor/ios ${version} is older than ${MIN_CAPACITOR_IOS.join(".")} (no scene lifecycle support)`);
    }
  }

  const plist = read(join(app, "Info.plist"));
  if (!plist) {
    problems.push("Info.plist is missing");
  } else {
    if (!plist.includes("<key>UIApplicationSceneManifest</key>")) {
      problems.push("Info.plist has no UIApplicationSceneManifest");
    }
    if (!plist.includes("<key>UIWindowSceneSessionRoleApplication</key>")) {
      problems.push("Info.plist scene manifest has no UIWindowSceneSessionRoleApplication configuration");
    }
    if (!/<key>UISceneDelegateClassName<\/key>\s*<string>[^<]*SceneDelegate<\/string>/.test(plist)) {
      problems.push("Info.plist scene configuration does not name the SceneDelegate class");
    }
  }

  const scene = read(join(app, "SceneDelegate.swift"));
  if (!scene) {
    problems.push("SceneDelegate.swift is missing");
  } else {
    if (!/class\s+SceneDelegate\b[^{]*UIWindowSceneDelegate/.test(scene)) {
      problems.push("SceneDelegate.swift does not declare a UIWindowSceneDelegate");
    }
    if (!scene.includes("CAPBridgeViewController")) {
      problems.push("SceneDelegate.swift does not create the Capacitor web view (CAPBridgeViewController)");
    }
    if (!/SceneDelegateProxy\.shared\.scene\([^)]*openURLContexts/.test(scene)) {
      problems.push("SceneDelegate.swift does not forward opened URLs to Capacitor (sign-in return, custom scheme)");
    }
    if (!/SceneDelegateProxy\.shared\.scene\([^)]*continue:/.test(scene)) {
      problems.push("SceneDelegate.swift does not forward universal links to Capacitor");
    }
  }

  const appDelegate = read(join(app, "AppDelegate.swift"));
  if (!appDelegate) {
    problems.push("AppDelegate.swift is missing");
  } else if (!appDelegate.includes("configurationForConnecting") || !appDelegate.includes("SceneDelegate.self")) {
    problems.push("AppDelegate.swift does not connect scenes to SceneDelegate (configurationForConnecting)");
  }

  const pbx = read(join(iosDir, "App", "App.xcodeproj", "project.pbxproj"));
  if (!pbx) {
    problems.push("App.xcodeproj/project.pbxproj is missing");
  } else {
    if (!pbx.includes("SceneDelegate.swift in Sources")) {
      problems.push("SceneDelegate.swift is not compiled into the App target");
    }
    const targets = [...pbx.matchAll(/IPHONEOS_DEPLOYMENT_TARGET = ([0-9.]+);/g)].map((m) => m[1]);
    if (targets.length === 0 || targets.some((t) => t !== MIN_IOS_DEPLOYMENT_TARGET)) {
      problems.push(`iOS deployment target is ${[...new Set(targets)].join(", ") || "unset"}, expected ${MIN_IOS_DEPLOYMENT_TARGET}`);
    }
  }

  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = findSceneProblems(process.argv[2] ?? "ios", process.argv[3] ?? ".");
  if (problems.length > 0) {
    console.error("iOS scene lifecycle check FAILED. This build would crash at launch on iOS 27:");
    for (const p of problems) console.error(` - ${p}`);
    process.exit(1);
  }
  console.log("iOS scene lifecycle check passed: scene manifest, SceneDelegate and AppDelegate hook are in place (iOS 15+).");
}
