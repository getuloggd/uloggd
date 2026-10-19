/**
 * npm run media:native:build [-- --linux]
 *
 * Builds uloggd-media (media-native/, the clip validator, remuxer and
 * keyframe decoder) in release mode and places its Node-API module where
 * media-native/node/index.js looks for it:
 * `uloggd-media.<platform>-<arch>-<abi>.node`. Needs a Rust toolchain; the
 * C decoders (libvpx, openh264) are compiled from vendored sources by the
 * crates themselves.
 *
 * --linux, on Windows: the module for the Square Cloud server (Linux x64,
 * glibc), cross compiled with zig through cargo-zigbuild, the toolchain
 * Install-CrossToolchain (scripts/local/common.ps1) keeps under
 * .migration-artifacts/tools/cross-venv, then checked as an ELF object that
 * exports the Node-API entry, links nothing but glibc and needs no newer
 * glibc than Qirvox's (scripts/deploy/check-linux-addon.mjs). On Linux it
 * is the ordinary build.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const root = join(import.meta.dirname, "..", "..");
const workspace = join(root, "media-native");
const linux = process.argv.includes("--linux");
const cross = linux && process.platform !== "linux";

// Qirvox's zig-built module needs glibc 2.30 and runs on the replicas; this
// one may not ask for more.
const MAX_CROSS_GLIBC = "2.30";

function cargo(args, env = process.env) {
  execFileSync("cargo", args, { cwd: workspace, stdio: "inherit", env });
}

if (cross) {
  const tools = join(
    root,
    ".migration-artifacts",
    "tools",
    "cross-venv",
    "Scripts",
  );
  if (
    !existsSync(join(tools, "cargo-zigbuild.exe")) ||
    !existsSync(join(tools, "zig.cmd"))
  )
    throw new Error(
      `zig and cargo-zigbuild are missing from ${tools}: run npm run ci:local -- -Linux once, which installs them`,
    );
  const env = {
    ...process.env,
    PATH: `${tools}${delimiter}${process.env.PATH}`,
  };
  execFileSync("rustup", ["target", "add", "x86_64-unknown-linux-gnu"], {
    stdio: "ignore",
  });
  cargo(
    [
      "zigbuild",
      "--release",
      "-p",
      "uloggd-media-node",
      "--target",
      "x86_64-unknown-linux-gnu",
    ],
    env,
  );
  const target = join(workspace, "node", "uloggd-media.linux-x64-gnu.node");
  copyFileSync(
    join(
      workspace,
      "target",
      "x86_64-unknown-linux-gnu",
      "release",
      "libuloggd_media_node.so",
    ),
    target,
  );
  execFileSync(
    process.execPath,
    [
      join(root, "scripts", "deploy", "check-linux-addon.mjs"),
      target,
      "--max-glibc",
      MAX_CROSS_GLIBC,
    ],
    { stdio: "inherit" },
  );
  console.log(`wrote ${target}`);
} else {
  cargo(["build", "--release", "-p", "uloggd-media-node"]);
  const built = {
    win32: "uloggd_media_node.dll",
    darwin: "libuloggd_media_node.dylib",
    linux: "libuloggd_media_node.so",
  }[process.platform];
  if (!built) throw new Error(`no build rule for ${process.platform}`);
  const abi = { win32: "-msvc", linux: "-gnu", darwin: "" }[process.platform];
  const target = join(
    workspace,
    "node",
    `uloggd-media.${process.platform}-${process.arch}${abi}.node`,
  );
  copyFileSync(join(workspace, "target", "release", built), target);
  console.log(`wrote ${target}`);
}
