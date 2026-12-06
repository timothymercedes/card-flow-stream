#!/usr/bin/env node
// Capacitor's generated AppDelegate never hands Apple's push device token to
// the app, so PushNotifications.register() stays silent and no iPhone is ever
// registered. This adds the two UIApplicationDelegate callbacks from the
// Capacitor push guide; they post the notifications the push plugin listens
// for. Run after `cap add ios` / `cap sync ios`.
//
// Usage: node scripts/patch-ios-push.mjs [iosDir=ios] [--check]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const REGISTERED = "didRegisterForRemoteNotificationsWithDeviceToken";
const FAILED = "didFailToRegisterForRemoteNotificationsWithError";

export const PUSH_DELEGATE_METHODS = `
    // PullBid Live: hand Apple's push device token to the Capacitor push plugin.
    func application(_ application: UIApplication, ${REGISTERED} deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, ${FAILED} error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
`;

/** Problems that would leave an iPhone unable to register for push. */
export function findPushProblems(source) {
  const problems = [];
  if (!/import\s+Capacitor\b/.test(source)) problems.push("AppDelegate.swift does not import Capacitor");
  if (!new RegExp(`${REGISTERED}[^{]*\\{[^}]*\\.capacitorDidRegisterForRemoteNotifications`).test(source)) {
    problems.push("AppDelegate.swift does not forward the push device token to Capacitor");
  }
  if (!new RegExp(`${FAILED}[^{]*\\{[^}]*\\.capacitorDidFailToRegisterForRemoteNotifications`).test(source)) {
    problems.push("AppDelegate.swift does not forward push registration failures to Capacitor");
  }
  return problems;
}

/** Returns the AppDelegate source with the push callbacks; unchanged when already present. */
export function patchAppDelegate(source) {
  if (source.includes(REGISTERED) || source.includes(FAILED)) return source;
  if (!/class\s+AppDelegate\b[^{]*UIApplicationDelegate[^{]*\{/.test(source)) {
    throw new Error("AppDelegate.swift has no AppDelegate class to patch");
  }
  const end = source.lastIndexOf("}");
  if (end < 0) throw new Error("AppDelegate.swift has no closing brace");
  return `${source.slice(0, end).replace(/\s*$/, "\n")}${PUSH_DELEGATE_METHODS}}\n`;
}

function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes("--check");
  const iosDir = args.find((a) => !a.startsWith("--")) ?? "ios";
  const file = join(iosDir, "App", "App", "AppDelegate.swift");
  if (!existsSync(file)) {
    console.error(`iOS push check FAILED: ${file} is missing`);
    process.exit(1);
  }
  let source = readFileSync(file, "utf8");
  if (!checkOnly) {
    const patched = patchAppDelegate(source);
    if (patched !== source) {
      writeFileSync(file, patched);
      source = patched;
      console.log("Added push token forwarding to AppDelegate.swift");
    }
  }
  const problems = findPushProblems(source);
  if (problems.length) {
    console.error("iOS push check FAILED:");
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log("iOS push check passed: AppDelegate forwards the device token and registration errors.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
