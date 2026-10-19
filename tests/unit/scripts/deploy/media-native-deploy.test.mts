import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { inspectLinuxAddon } from "../../../../scripts/deploy/check-linux-addon.mjs";

/**
 * uloggd-media's module reaches the server like Qirvox's: built for Linux by
 * zig, copied beside the standalone server, required by both deploy-tree
 * checks, archived, and waited for on the first replica. And the check that
 * reads a module's ELF tables tells a loadable one from the rest.
 */
const read = (file: string) =>
  readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const required = (source: string) =>
  /required='\n([\s\S]*?)'/
    .exec(source)![1]
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
/** The licence notices of the decoders compiled into the module. */
const NOTICES = ["libvpx-LICENSE", "libvpx-PATENTS", "openh264-LICENSE"].map(
  (name) => `.next/standalone/media-native/node/notices/${name}`,
);

test("the workflow and the local verify step require the same tree, the module included", () => {
  const workflow = required(read(".github/workflows/deploy.yml"));
  const local = required(read("scripts/deploy/verify-deploy-tree.sh"));
  assert.deepEqual(workflow, local);
  for (const entry of [
    ".next/standalone/media-native/node/index.js",
    ".next/standalone/media-native/node/package.json",
    ".next/standalone/media-native/node/uloggd-media.linux-x64-gnu.node",
    ...NOTICES,
  ])
    assert.ok(local.includes(entry), entry);
  for (const source of [
    read(".github/workflows/deploy.yml"),
    read("scripts/deploy/verify-deploy-tree.sh"),
  ])
    assert.match(
      source,
      /node scripts\/deploy\/check-linux-addon\.mjs square-deploy\/\.next\/standalone\/media-native\/node\/uloggd-media\.linux-x64-gnu\.node --max-glibc 2\.30/,
    );
});

test("the packager copies the module beside the standalone server, or stops", () => {
  const script = read("scripts/deploy/package-square.sh");
  assert.match(
    script,
    /media_dir="\$\{out\}\/\.next\/standalone\/media-native\/node"/,
  );
  assert.match(
    script,
    /cp "\$\{root\}\/media-native\/node\/index\.js" "\$\{root\}\/media-native\/node\/package\.json" "\$\{root\}\/media-native\/node\/uloggd-media\.linux-x64-gnu\.node" "\$\{media_dir\}\/"/,
  );
  assert.match(
    script,
    /media-native\/node\/uloggd-media\.linux-x64-gnu\.node is missing[^\n]*\n\s*exit 1/,
  );
});

test("the decoders' licence notices travel with the module", () => {
  const script = read("scripts/deploy/package-square.sh");
  for (const [source, notice] of [
    ["media-native/vpx-sys/libvpx/LICENSE", "libvpx-LICENSE"],
    ["media-native/vpx-sys/libvpx/PATENTS", "libvpx-PATENTS"],
    ["media-native/core/openh264-LICENSE", "openh264-LICENSE"],
  ]) {
    assert.ok(
      script.includes(
        `cp "\${root}/${source}" "\${media_dir}/notices/${notice}"`,
      ),
      notice,
    );
    assert.ok(read(source).length > 0, source);
  }
  assert.match(read("media-native/core/openh264-LICENSE"), /Cisco Systems/);
  const deploy = read("scripts/local/deploy.ps1");
  for (const notice of NOTICES)
    assert.ok(deploy.includes(`"${notice}"`), notice);
});

test("deploy:local builds, archives and waits for the module; the workflow builds it with zig", () => {
  const ci = read("scripts/local/ci.ps1");
  assert.match(
    ci,
    /ValidateSet\("app", "build", "qirvox", "media", "examples"\)/,
  );
  assert.match(
    ci,
    /if \(\$Linux\) \{ Invoke-Step "media-native: cross build \(linux-x64-gnu\)" \{ Build-LinuxMediaNative \} \}/,
  );
  const deploy = read("scripts/local/deploy.ps1");
  assert.match(
    deploy,
    /"\.next\/standalone\/media-native\/node\/uloggd-media\.linux-x64-gnu\.node"\) \{/,
  );
  assert.match(deploy, /\$checks\.clips -eq \$false/);
  const workflow = read(".github/workflows/deploy.yml");
  assert.match(workflow, /npm run media:native:build -- --linux/);
  assert.match(workflow, /ziglang==0\.16\.0 cargo-zigbuild==0\.23\.4/);
  assert.match(
    read("scripts/local/common.ps1"),
    /ziglang==0\.16\.0 cargo-zigbuild==0\.23\.4/,
  );
});

/** A minimal ELF64 shared object: dynamic strings, symbols, needs and versions. */
function elf({
  machine = 0x3e,
  needed = ["libc.so.6"],
  entry = true,
  glibc = ["2.17", "2.30"],
}: {
  machine?: number;
  needed?: string[];
  entry?: boolean;
  glibc?: string[];
} = {}) {
  const names = [
    ...needed,
    "napi_register_module_v1",
    ...glibc.map((v) => `GLIBC_${v}`),
  ];
  const offsets = new Map<string, number>();
  let strings = "\0";
  for (const name of names) {
    offsets.set(name, strings.length);
    strings += `${name}\0`;
  }
  const dynstr = Buffer.from(strings, "latin1");
  const dynsym = Buffer.alloc(48);
  dynsym.writeUInt32LE(offsets.get("napi_register_module_v1")!, 24);
  dynsym[28] = (1 << 4) | 2;
  dynsym.writeUInt16LE(entry ? 5 : 0, 30);
  const dynamic = Buffer.alloc(16 * (needed.length + 1));
  needed.forEach((name, index) => {
    dynamic.writeBigInt64LE(1n, index * 16);
    dynamic.writeBigUInt64LE(BigInt(offsets.get(name)!), index * 16 + 8);
  });
  const verneed = Buffer.alloc(16 + 16 * glibc.length);
  verneed.writeUInt16LE(1, 0);
  verneed.writeUInt16LE(glibc.length, 2);
  verneed.writeUInt32LE(offsets.get(needed[0]) ?? 0, 4);
  verneed.writeUInt32LE(16, 8);
  glibc.forEach((version, index) => {
    const at = 16 + index * 16;
    verneed.writeUInt32LE(offsets.get(`GLIBC_${version}`)!, at + 8);
    verneed.writeUInt32LE(index + 1 < glibc.length ? 16 : 0, at + 12);
  });
  const parts = [dynstr, dynsym, dynamic, verneed];
  const sections: Array<[number, number, number, number, number]> = [];
  let offset = 64;
  const types = [3, 11, 6, 0x6ffffffe];
  parts.forEach((part, index) => {
    sections.push([types[index], offset, part.length, 1, index === 3 ? 1 : 0]);
    offset += part.length;
  });
  const header = Buffer.alloc(64);
  header.writeUInt32BE(0x7f454c46, 0);
  header[4] = 2;
  header[5] = 1;
  header[6] = 1;
  header.writeUInt16LE(3, 16);
  header.writeUInt16LE(machine, 18);
  header.writeBigUInt64LE(BigInt(offset), 0x28);
  header.writeUInt16LE(64, 0x34);
  header.writeUInt16LE(64, 0x3a);
  header.writeUInt16LE(sections.length + 1, 0x3c);
  const table = Buffer.alloc(64 * (sections.length + 1));
  sections.forEach(([type, at, size, link, info], index) => {
    const base = 64 * (index + 1);
    table.writeUInt32LE(type, base + 4);
    table.writeBigUInt64LE(BigInt(at), base + 24);
    table.writeBigUInt64LE(BigInt(size), base + 32);
    table.writeUInt32LE(link, base + 40);
    table.writeUInt32LE(info, base + 44);
  });
  return Buffer.concat([header, ...parts, table]);
}

test("a module's ELF tables say what it needs", () => {
  assert.deepEqual(inspectLinuxAddon(elf()), {
    entry: true,
    needed: ["libc.so.6"],
    glibc: "2.30",
  });
  assert.equal(inspectLinuxAddon(elf({ entry: false })).entry, false);
  assert.deepEqual(
    inspectLinuxAddon(elf({ needed: ["libc.so.6", "libstdc++.so.6"] })).needed,
    ["libc.so.6", "libstdc++.so.6"],
  );
  assert.equal(
    inspectLinuxAddon(elf({ glibc: ["2.34", "2.4", "2.17"] })).glibc,
    "2.34",
  );
  assert.throws(() => inspectLinuxAddon(elf({ machine: 0xb7 })), /not x86-64/);
  assert.throws(
    () => inspectLinuxAddon(Buffer.from("MZ not an ELF at all, a Windows DLL")),
    /not an ELF/,
  );
});
