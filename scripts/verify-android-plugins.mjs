#!/usr/bin/env node
/**
 * Fails the Android build when a phone feature the website relies on is not wired into the app.
 *
 * Why: the app is a shell around https://pullbidlive.com. When the shell lacks a feature the site calls, the site
 * shows "<Feature> plugin is not implemented on android" (seen with SocialLogin on a physical device, Dec 2026).
 * A missing feature must stop the build, never reach a phone.
 *
 *   node scripts/verify-android-plugins.mjs project          after `cap sync android`
 *   node scripts/verify-android-plugins.mjs bundle <file>    after Gradle, on the .aab or .apk that ships
 */
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

/** Feature name the website asks for -> the Android class that provides it. */
export const REQUIRED = {
  App: "com.capacitorjs.plugins.app.AppPlugin",
  Browser: "com.capacitorjs.plugins.browser.BrowserPlugin",
  Camera: "com.capacitorjs.plugins.camera.CameraPlugin",
  Filesystem: "com.capacitorjs.plugins.filesystem.FilesystemPlugin",
  Haptics: "com.capacitorjs.plugins.haptics.HapticsPlugin",
  Keyboard: "com.capacitorjs.plugins.keyboard.KeyboardPlugin",
  Preferences: "com.capacitorjs.plugins.preferences.PreferencesPlugin",
  PushNotifications: "com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin",
  Share: "com.capacitorjs.plugins.share.SharePlugin",
  SocialLogin: "ee.forgr.capacitor.social.login.SocialLoginPlugin",
  SplashScreen: "com.capacitorjs.plugins.splashscreen.SplashScreenPlugin",
  StatusBar: "com.capacitorjs.plugins.statusbar.StatusBarPlugin",
};

function fail(lines) {
  console.error("✖ Android feature check FAILED");
  for (const line of lines) console.error(`    - ${line}`);
  console.error("  The app would show \"plugin is not implemented on android\" for these. Build stopped.");
  process.exit(1);
}

function checkProject(root = "android") {
  const problems = [];
  const listPath = `${root}/app/src/main/assets/capacitor.plugins.json`;
  if (!existsSync(listPath)) fail([`${listPath} is missing (did "cap sync android" run?)`]);
  const listed = new Set(JSON.parse(readFileSync(listPath, "utf8")).map((entry) => entry.classpath));
  const gradle = existsSync(`${root}/app/capacitor.build.gradle`) ? readFileSync(`${root}/app/capacitor.build.gradle`, "utf8") : "";
  for (const [name, classpath] of Object.entries(REQUIRED)) {
    if (!listed.has(classpath)) problems.push(`${name}: ${classpath} is not in capacitor.plugins.json`);
  }
  if (!/capgo-capacitor-social-login/.test(gradle)) problems.push("SocialLogin: the app's Gradle file does not include the sign-in module");
  if (problems.length) fail(problems);
  console.log(`✓ Android project lists all ${Object.keys(REQUIRED).length} required features (${[...listed].length} registered).`);
}

function checkBundle(file) {
  if (!file || !existsSync(file)) fail([`built file not found: ${file ?? "(none given)"}`]);
  // Compiled classes live in .dex files inside the bundle; a class name appears there as Lpkg/Name;
  const dex = execFileSync("unzip", ["-p", file, "*.dex"], { maxBuffer: 1024 * 1024 * 1024 });
  const problems = [];
  for (const [name, classpath] of Object.entries(REQUIRED)) {
    if (!dex.includes(Buffer.from(`L${classpath.replaceAll(".", "/")};`))) problems.push(`${name}: ${classpath} is not compiled into ${file}`);
  }
  const list = execFileSync("unzip", ["-p", file, "*assets/capacitor.plugins.json"], { maxBuffer: 16 * 1024 * 1024 }).toString();
  if (!list.includes(REQUIRED.SocialLogin)) problems.push("SocialLogin: missing from the capacitor.plugins.json packed in the built file");
  if (problems.length) fail(problems);
  console.log(`✓ ${file} contains all ${Object.keys(REQUIRED).length} required features.`);
}

const [mode, arg] = process.argv.slice(2);
if (mode === "project") checkProject(arg || "android");
else if (mode === "bundle") checkBundle(arg);
else { console.error("Usage: verify-android-plugins.mjs project [dir] | bundle <file.aab|apk>"); process.exit(1); }
