// uloggd-media's Node-API module for this platform, built by
// `npm run media:native:build` (scripts/media-native/build-native.mjs):
// uloggd-media.linux-x64-gnu.node on the server, win32-x64-msvc in
// development. Written by hand rather than generated: there are two
// platforms and no fallbacks to choose between.
//
// A refusal from the module is an Error whose message starts with its code
// ("clip_codec: H.264 profile 244..."); it is lifted into `error.code` here,
// so callers never parse messages.
"use strict";

const { join } = require("node:path");

const BINARIES = {
  "linux-x64": "uloggd-media.linux-x64-gnu.node",
  "win32-x64": "uloggd-media.win32-x64-msvc.node",
};

const binary = BINARIES[`${process.platform}-${process.arch}`];
if (!binary)
  throw new Error(
    `uloggd-media has no build for ${process.platform}-${process.arch}`,
  );
const native = require(join(__dirname, binary));

const CODE = /^(clip_[a-z]+): /;

function lift(error) {
  const match =
    error instanceof Error && typeof error.message === "string"
      ? CODE.exec(error.message)
      : null;
  if (match) error.code = match[1];
  return error;
}

function guard(run) {
  try {
    return run();
  } catch (error) {
    throw lift(error);
  }
}

module.exports = {
  probeClip(bytes) {
    const probe = guard(() => native.probeClip(bytes));
    return { ...probe, audioCodec: probe.audioCodec ?? null };
  },
  sanitizeClip(bytes) {
    return guard(() => native.sanitizeClip(bytes));
  },
  async clipFrames(bytes, timestampsMs, maxSide) {
    try {
      return await native.clipFrames(bytes, timestampsMs, maxSide);
    } catch (error) {
      throw lift(error);
    }
  },
  selfTest() {
    return guard(() => native.selfTest());
  },
};
