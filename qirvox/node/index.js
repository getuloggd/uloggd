// Loads the native build for this platform: qirvox.<platform>-<arch>[-musl].node,
// written by `npm run qirvox:build` (scripts/qirvox/build-native.mjs).
"use strict";

const { join } = require("node:path");
const { existsSync } = require("node:fs");

function libc() {
  if (process.platform !== "linux") return "";
  const report = process.report?.getReport?.();
  return report?.header?.glibcVersionRuntime ? "-gnu" : "-musl";
}

const name = `qirvox.${process.platform}-${process.arch}${libc()}.node`;
const path = join(__dirname, name);
if (!existsSync(path))
  throw new Error(
    `Qirvox has no native build for this platform (${name}). Build it with npm run qirvox:build.`,
  );
module.exports = require(path);
