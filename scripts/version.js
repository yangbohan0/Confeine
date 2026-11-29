#!/usr/bin/env node
/*
 * Set the app version for both stores in one step.
 *
 *   node scripts/version.js            # show the current versions
 *   node scripts/version.js 1.0.1      # new version; build numbers go up by one
 *   node scripts/version.js 1.0.1 12   # new version with an exact build number
 *
 * Changes package.json, android/app/build.gradle (versionName, versionCode) and
 * the Xcode project (MARKETING_VERSION, CURRENT_PROJECT_VERSION). Every upload to
 * App Store Connect or Google Play needs a build number it has not seen before.
 */
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const files = {
  pkg: path.join(ROOT, "package.json"),
  gradle: path.join(ROOT, "android", "app", "build.gradle"),
  xcode: path.join(ROOT, "ios", "App", "App.xcodeproj", "project.pbxproj"),
};
const read = (f) => fs.readFileSync(f, "utf8");
const pkg = JSON.parse(read(files.pkg));
let gradle = read(files.gradle), xcode = read(files.xcode);

const cur = {
  version: pkg.version,
  android: { name: (gradle.match(/versionName "([^"]+)"/) || [])[1], code: +(gradle.match(/versionCode (\d+)/) || [])[1] },
  ios: { name: (xcode.match(/MARKETING_VERSION = ([^;]+);/) || [])[1], build: +(xcode.match(/CURRENT_PROJECT_VERSION = (\d+);/) || [])[1] },
};
const [version, buildArg] = process.argv.slice(2);
if (!version) {
  console.log(`package.json ${cur.version} | Android ${cur.android.name} (${cur.android.code}) | iOS ${cur.ios.name} (${cur.ios.build})`);
  process.exit(0);
}
if (!/^\d+\.\d+(\.\d+)?$/.test(version)) { console.error("Version must look like 1.0 or 1.0.1"); process.exit(1); }
const build = buildArg ? +buildArg : Math.max(cur.android.code || 0, cur.ios.build || 0) + 1;
if (!Number.isInteger(build) || build < 1) { console.error("Build number must be a positive whole number"); process.exit(1); }

pkg.version = version.split(".").length === 2 ? version + ".0" : version;
fs.writeFileSync(files.pkg, JSON.stringify(pkg, null, 2) + "\n");
fs.writeFileSync(files.gradle, gradle.replace(/versionName "[^"]+"/, `versionName "${version}"`).replace(/versionCode \d+/, `versionCode ${build}`));
fs.writeFileSync(files.xcode, xcode.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`).replace(/CURRENT_PROJECT_VERSION = \d+;/g, `CURRENT_PROJECT_VERSION = ${build};`));
console.log(`Version ${version}, build ${build} (Android versionCode and iOS build number).`);
