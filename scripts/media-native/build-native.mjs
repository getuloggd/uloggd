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
 * --linux: the module for the Square Cloud server (Linux x64, glibc), built
 * with zig through cargo-zigbuild, from Windows (deploy:local) and on Linux
 * (the deploy workflow) alike. zig links openh264's C++ runtime into the
 * module, so it needs nothing from the server but glibc, and builds against
 * an old glibc: one recipe, one artifact, whatever machine builds it. The
 * toolchain is the one Install-CrossToolchain (scripts/local/common.ps1)
 * keeps under .migration-artifacts/tools/cross-venv; the workflows create
 * the same virtualenv with the same pinned versions. The result is checked
 * from its ELF tables (scripts/deploy/check-linux-addon.mjs).
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { delimiter, join } from "node:path";

const root = join(import.meta.dirname, "..", "..");
const workspace = join(root, "media-native");
const linux = process.argv.includes("--linux");

// Qirvox's zig-built module needs glibc 2.30 and runs on the replicas; this
// one may not ask for more.
const MAX_GLIBC = "2.30";

function cargo(args, env = process.env) {
  execFileSync("cargo", args, { cwd: workspace, stdio: "inherit", env });
}

if (linux) {
  const windows = process.platform === "win32";
  const tools = join(
    root,
    ".migration-artifacts",
    "tools",
    "cross-venv",
    windows ? "Scripts" : "bin",
  );
  const zigbuild = join(
    tools,
    windows ? "cargo-zigbuild.exe" : "cargo-zigbuild",
  );
  // On Windows zig is the zig.cmd wrapper Install-CrossToolchain writes; on
  // Linux cargo-zigbuild runs the virtualenv's `python3 -m ziglang`.
  if (!existsSync(zigbuild) || (windows && !existsSync(join(tools, "zig.cmd"))))
    throw new Error(
      `zig and cargo-zigbuild are missing from ${tools}: run npm run ci:local -- -Linux once on Windows, or create the virtualenv as .github/workflows/media-native.yml does`,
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
      MAX_GLIBC,
    ],
    { stdio: "inherit" },
  );
  console.log(`wrote ${target}`);
} else {
  // index.js loads a module for linux-x64 and win32-x64 only.
  if (process.platform !== "win32")
    throw new Error(
      "on Linux build with --linux (the module is linked by zig, see above); there is no build for other platforms",
    );
  cargo(["build", "--release", "-p", "uloggd-media-node"]);
  const target = join(workspace, "node", "uloggd-media.win32-x64-msvc.node");
  copyFileSync(
    join(workspace, "target", "release", "uloggd_media_node.dll"),
    target,
  );
  console.log(`wrote ${target}`);
}
