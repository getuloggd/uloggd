/**
 * npm run qirvox:build
 *
 * Builds Qirvox in release mode (the Node-API module, the qirvox CLI and the
 * HTTP server) and places the module where qirvox/node/index.js looks for
 * it. Needs a Rust
 * toolchain; the build for another platform (the Linux server) is a CI job,
 * see docs/qirvox/integration.md.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync } from "node:fs";
import { join } from "node:path";

execFileSync(
  "cargo",
  [
    "build",
    "--release",
    "-p",
    "qirvox-node",
    "-p",
    "qirvox-bench",
    "-p",
    "qirvox-server",
  ],
  { cwd: "qirvox", stdio: "inherit" },
);
const built = {
  win32: "qirvox_node.dll",
  darwin: "libqirvox_node.dylib",
  linux: "libqirvox_node.so",
}[process.platform];
if (!built) throw new Error(`no build rule for ${process.platform}`);
let libc = "";
if (process.platform === "linux")
  libc = process.report.getReport().header.glibcVersionRuntime
    ? "-gnu"
    : "-musl";
const target = join(
  "qirvox/node",
  `qirvox.${process.platform}-${process.arch}${libc}.node`,
);
copyFileSync(join("qirvox/target/release", built), target);
console.log(`wrote ${target}`);
