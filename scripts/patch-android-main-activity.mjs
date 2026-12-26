#!/usr/bin/env node
/**
 * Lets passkeys (fingerprint, face or screen lock) work inside the Android app.
 *
 * Android's in-app web view keeps passkeys switched off unless the app asks for them. This rewrites the generated
 * MainActivity to ask, and adds the one library it needs. The link between the app and pullbidlive.com that
 * Android also requires is already published at /.well-known/assetlinks.json (get_login_creds).
 * Idempotent. `--check` only verifies.
 *
 *   node scripts/patch-android-main-activity.mjs [androidDir] [--check]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const check = args.includes("--check");
const root = args.find((a) => !a.startsWith("--")) || "android";
const activityPath = `${root}/app/src/main/java/com/pullbidlive/app/MainActivity.java`;
const gradlePath = `${root}/app/build.gradle`;
const MARK = "WEB_AUTHENTICATION_SUPPORT_FOR_APP";
const DEP = 'implementation "androidx.webkit:webkit:$androidxWebkitVersion"';

const ACTIVITY = `package com.pullbidlive.app;

import android.os.Bundle;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Passkeys: allowed for this app and the website it is linked to. Older web views simply skip this.
        if (getBridge() != null && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) {
            WebSettingsCompat.setWebAuthenticationSupport(
                getBridge().getWebView().getSettings(),
                WebSettingsCompat.${MARK}
            );
        }
    }
}
`;

for (const path of [activityPath, gradlePath]) {
  if (!existsSync(path)) { console.error(`✖ ${path} not found`); process.exit(1); }
}
const activity = readFileSync(activityPath, "utf8");
const gradle = readFileSync(gradlePath, "utf8");
const done = activity.includes(MARK) && gradle.includes(DEP);
if (check) {
  if (!done) { console.error("✖ Android passkey support is not applied to the generated project."); process.exit(1); }
  console.log("✓ Android passkey support is applied.");
  process.exit(0);
}
if (!activity.includes(MARK)) {
  if (!/class MainActivity extends BridgeActivity\s*\{\s*\}/.test(activity)) {
    console.error("✖ MainActivity is not the generated empty class; refusing to overwrite it."); process.exit(1);
  }
  writeFileSync(activityPath, ACTIVITY);
}
if (!gradle.includes(DEP)) {
  const anchor = "implementation project(':capacitor-android')";
  if (!gradle.includes(anchor)) { console.error("✖ Could not find where to add the web view library in app/build.gradle."); process.exit(1); }
  writeFileSync(gradlePath, gradle.replace(anchor, `${anchor}\n    ${DEP}`));
}
console.log("✓ Android passkey support applied.");
