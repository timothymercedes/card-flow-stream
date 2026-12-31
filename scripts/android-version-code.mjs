#!/usr/bin/env node
/**
 * Gives every Android build its own, always higher version code, and proves the signed file that ships carries it.
 *
 * Why: Google Play refuses a version code it has already seen. The old step used `sed -i "s/…/"`, which the macOS
 * build machine rejects, and hid the failure with `|| true`, so build after build shipped version code 1.
 * This script uses no sed, works the same on macOS and Linux, and stops the build on any versioning problem.
 *
 *   node scripts/android-version-code.mjs set [androidDir]       before Gradle: writes the code into app/build.gradle
 *   node scripts/android-version-code.mjs verify <file.aab>      after Gradle: reads the code back out of the signed .aab
 *
 * The code is PROJECT_BUILD_NUMBER (Codemagic's project-wide build counter, which only goes up) plus
 * ANDROID_VERSION_CODE_OFFSET (default 1). Raise the offset only if Google Play already holds a higher code.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";

/** Google Play's highest accepted version code. */
export const MAX_VERSION_CODE = 2_100_000_000;

function fail(message) {
  console.error(`✖ Android version code: ${message}`);
  console.error("  Build stopped so a file Google Play would refuse is never produced or handed out.");
  process.exit(1);
}

function wholeNumber(name, raw, fallback) {
  const text = (raw ?? "").trim();
  if (text === "") {
    if (fallback !== undefined) return fallback;
    fail(`${name} is not set. Codemagic sets it on every build; without it no unique version code can be chosen.`);
  }
  if (!/^\d+$/.test(text)) fail(`${name} must be a whole number, got "${text}".`);
  return Number(text);
}

/** The version code this build must carry. Same answer in the "set" and "verify" steps of one build. */
function expectedVersionCode() {
  const build = wholeNumber("PROJECT_BUILD_NUMBER", process.env.PROJECT_BUILD_NUMBER);
  const offset = wholeNumber("ANDROID_VERSION_CODE_OFFSET", process.env.ANDROID_VERSION_CODE_OFFSET, 1);
  const code = build + offset;
  if (!Number.isSafeInteger(code) || code < 2) fail(`computed version code ${code} is not above 1, which Google Play already holds.`);
  if (code > MAX_VERSION_CODE) fail(`computed version code ${code} is above Google Play's limit of ${MAX_VERSION_CODE}.`);
  // The highest code Google Play already holds, when the build names it. A build at or below it would be refused on upload.
  const uploaded = wholeNumber("ANDROID_HIGHEST_UPLOADED_VERSION_CODE", process.env.ANDROID_HIGHEST_UPLOADED_VERSION_CODE, 0);
  if (code <= uploaded) {
    fail(`computed version code ${code} is not above ${uploaded}, the highest Google Play already holds. Raise ANDROID_VERSION_CODE_OFFSET to at least ${uploaded - build + 1}.`);
  }
  return code;
}

function setVersionCode(root = "android") {
  const code = expectedVersionCode();
  const file = [join(root, "app", "build.gradle"), join(root, "app", "build.gradle.kts")].find((path) => existsSync(path));
  if (!file) fail(`no app/build.gradle found under "${root}" (did "cap add android" run?).`);
  const pattern = /(\bversionCode\b[ \t]*=?[ \t]*)\d+/g;
  const before = readFileSync(file, "utf8");
  const found = before.match(pattern) ?? [];
  if (found.length === 0) fail(`${file} has no "versionCode <number>" line to update.`);
  writeFileSync(file, before.replace(pattern, `$1${code}`));
  // Read the file back: the step succeeds only when every versionCode line now holds the new number.
  const after = [...readFileSync(file, "utf8").matchAll(/\bversionCode\b[ \t]*=?[ \t]*(\d+)/g)].map((m) => Number(m[1]));
  if (after.length !== found.length || after.some((value) => value !== code)) {
    fail(`${file} still reads versionCode ${after.join(", ")} after the update; expected ${code}.`);
  }
  console.log(`✓ ${file}: versionCode set to ${code} (was ${found.map((line) => line.replace(/\D+/g, "")).join(", ")}).`);
}

// ---- Reading the manifest packed inside an .aab (protocol-buffer form of AndroidManifest.xml) ----

function readVarint(buf, at) {
  let value = 0n;
  let shift = 0n;
  let pos = at;
  for (;;) {
    if (pos >= buf.length) throw new Error("manifest ended in the middle of a number");
    const byte = buf[pos++];
    value |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return { value, pos };
    shift += 7n;
    if (shift > 63n) throw new Error("manifest holds a malformed number");
  }
}

/** One level of a protocol-buffer message: [{ field, wire, value }] where value is a bigint or a Buffer. */
function readFields(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const tag = readVarint(buf, pos);
    pos = tag.pos;
    const field = Number(tag.value >> 3n);
    const wire = Number(tag.value & 7n);
    if (wire === 0) {
      const v = readVarint(buf, pos);
      pos = v.pos;
      fields.push({ field, wire, value: v.value });
    } else if (wire === 2) {
      const len = readVarint(buf, pos);
      const end = len.pos + Number(len.value);
      if (end > buf.length) throw new Error("manifest holds a field longer than the file");
      fields.push({ field, wire, value: buf.subarray(len.pos, end) });
      pos = end;
    } else if (wire === 1) {
      fields.push({ field, wire, value: buf.subarray(pos, pos + 8) });
      pos += 8;
    } else if (wire === 5) {
      fields.push({ field, wire, value: buf.subarray(pos, pos + 4) });
      pos += 4;
    } else {
      throw new Error(`manifest uses an unknown field type (${wire})`);
    }
  }
  return fields;
}

const bytesOf = (fields, field) => fields.find((f) => f.field === field && f.wire === 2)?.value;
const textOf = (fields, field) => bytesOf(fields, field)?.toString("utf8") ?? "";

/**
 * Attributes of the root <manifest> element.
 * XmlNode{1: element}; XmlElement{3: name, 4: attribute*}; XmlAttribute{2: name, 3: value, 6: compiled_item};
 * Item{7: prim}; Primitive{6: decimal int, 7: hexadecimal int}.
 */
export function manifestAttributes(proto) {
  const element = bytesOf(readFields(proto), 1);
  if (!element) throw new Error("manifest has no root element");
  const root = readFields(element);
  if (textOf(root, 3) !== "manifest") throw new Error(`manifest root element is <${textOf(root, 3)}>, not <manifest>`);
  const out = {};
  for (const entry of root) {
    if (entry.field !== 4 || entry.wire !== 2) continue;
    const attribute = readFields(entry.value);
    const name = textOf(attribute, 2);
    let value = textOf(attribute, 3);
    if (value === "") {
      const item = bytesOf(attribute, 6);
      const prim = item ? bytesOf(readFields(item), 7) : undefined;
      const number = prim ? readFields(prim).find((f) => (f.field === 6 || f.field === 7) && f.wire === 0) : undefined;
      if (number) value = String(number.value);
    }
    out[name] = value;
  }
  return out;
}

function verifyBundle(file) {
  const code = expectedVersionCode();
  if (!file || !existsSync(file)) fail(`built file not found: ${file ?? "(none given)"}`);
  if (!file.endsWith(".aab")) fail(`"${file}" is not an .aab; the version check reads the bundle Google Play receives.`);

  let names;
  let proto;
  try {
    names = execFileSync("unzip", ["-Z1", file], { maxBuffer: 64 * 1024 * 1024 }).toString().split("\n");
    proto = execFileSync("unzip", ["-p", file, "base/manifest/AndroidManifest.xml"], { maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    fail(`could not open ${file}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }

  let attributes;
  try {
    attributes = manifestAttributes(proto);
  } catch (error) {
    fail(`could not read the manifest inside ${file}: ${error instanceof Error ? error.message : String(error)}`);
  }

  const problems = [];
  const actual = attributes.versionCode ?? "";
  if (!/^\d+$/.test(actual)) problems.push(`the bundle's manifest has no readable versionCode (found "${actual}")`);
  else if (Number(actual) !== code) problems.push(`the bundle carries versionCode ${actual}, but this build must carry ${code}`);

  const wantedPackage = (process.env.PACKAGE_NAME ?? "").trim();
  if (wantedPackage && attributes.package !== wantedPackage) {
    problems.push(`the bundle's package is "${attributes.package ?? ""}", expected "${wantedPackage}"`);
  }

  // Signed: the bundle must hold a signature file and a signature block, and the JDK must accept them.
  const hasList = names.some((name) => /^META-INF\/[^/]+\.SF$/i.test(name));
  const hasBlock = names.some((name) => /^META-INF\/[^/]+\.(RSA|EC|DSA)$/i.test(name));
  if (!hasList || !hasBlock) problems.push("the bundle is not signed (no signature files in META-INF)");
  const signer = spawnSync("jarsigner", ["-verify", file], { encoding: "utf8" });
  if (signer.error) {
    // Codemagic machines always have the JDK; only a developer's own machine may lack it.
    if (process.env.CM_BUILD_ID || process.env.CI) problems.push("jarsigner is not available, so the bundle's signature could not be checked");
    else console.warn("! jarsigner not found on this machine; signature files are present but were not cryptographically checked.");
  } else if (signer.status !== 0 || !/jar verified/i.test(`${signer.stdout}${signer.stderr}`)) {
    problems.push(`jarsigner refused the bundle's signature: ${`${signer.stdout}${signer.stderr}`.trim().split("\n")[0] ?? "no reason given"}`);
  }

  if (problems.length) fail(`${file} failed its checks:\n    - ${problems.join("\n    - ")}`);
  console.log(`✓ ${file}: signed, package ${attributes.package}, versionCode ${actual}, versionName ${attributes.versionName ?? "(none)"}.`);
}

const [mode, arg] = process.argv.slice(2);
if (mode === "set") setVersionCode(arg || "android");
else if (mode === "verify") verifyBundle(arg);
else if (mode !== undefined || process.argv[1]?.endsWith("android-version-code.mjs")) {
  console.error("Usage: android-version-code.mjs set [androidDir] | verify <file.aab>");
  process.exit(1);
}
