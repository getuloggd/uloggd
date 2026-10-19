/**
 * node scripts/deploy/check-linux-addon.mjs <file.node> [--max-glibc 2.28]
 *
 * What can be known about a Node-API module built for the Linux server
 * without loading it on Linux: an x86-64 ELF shared object that defines
 * `napi_register_module_v1` in its dynamic symbols, the shared libraries it
 * needs (only glibc's own: a C++ runtime must be linked in, the server has
 * none to lend), and the newest glibc symbol version it asks for. Read from
 * the ELF tables, not by searching the bytes for names.
 *
 * Prints one line and exits 0, or names what is wrong and exits 1.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

const GLIBC_LIBRARIES = new Set([
  "libc.so.6",
  "libm.so.6",
  "libpthread.so.0",
  "libdl.so.2",
  "librt.so.1",
  "libgcc_s.so.1",
  "ld-linux-x86-64.so.2",
]);

function fail(message) {
  console.error(`check-linux-addon: ${message}`);
  process.exit(1);
}

function compareVersions(a, b) {
  const left = a.split(".").map(Number);
  const right = b.split(".").map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
}

export function inspectLinuxAddon(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 64 || view.getUint32(0) !== 0x7f454c46)
    throw new Error("not an ELF object");
  if (bytes[4] !== 2 || bytes[5] !== 1)
    throw new Error("not a 64-bit little-endian ELF object");
  if (view.getUint16(16, true) !== 3) throw new Error("not a shared object");
  if (view.getUint16(18, true) !== 0x3e) throw new Error("not x86-64");

  const sectionOffset = Number(view.getBigUint64(0x28, true));
  const sectionSize = view.getUint16(0x3a, true);
  const sectionCount = view.getUint16(0x3c, true);
  if (!sectionOffset || sectionSize < 64)
    throw new Error("has no section headers");
  const sections = [];
  for (let i = 0; i < sectionCount; i++) {
    const at = sectionOffset + i * sectionSize;
    if (at + 64 > bytes.length)
      throw new Error("section headers run past the end");
    sections.push({
      type: view.getUint32(at + 4, true),
      offset: Number(view.getBigUint64(at + 24, true)),
      size: Number(view.getBigUint64(at + 32, true)),
      link: view.getUint32(at + 40, true),
      info: view.getUint32(at + 44, true),
    });
  }
  const text = (table, offset) => {
    const start = table.offset + offset;
    let end = start;
    while (end < table.offset + table.size && bytes[end] !== 0) end++;
    return Buffer.from(bytes.subarray(start, end)).toString("latin1");
  };

  const needed = [];
  for (const section of sections.filter((s) => s.type === 6)) {
    const strings = sections[section.link];
    for (
      let at = section.offset;
      at + 16 <= section.offset + section.size;
      at += 16
    ) {
      const tag = view.getBigInt64(at, true);
      if (tag === 0n) break;
      if (tag === 1n)
        needed.push(text(strings, Number(view.getBigUint64(at + 8, true))));
    }
  }

  let entry = false;
  for (const section of sections.filter((s) => s.type === 11)) {
    const strings = sections[section.link];
    for (
      let at = section.offset;
      at + 24 <= section.offset + section.size;
      at += 24
    ) {
      const binding = bytes[at + 4] >> 4;
      const defined = view.getUint16(at + 6, true) !== 0;
      if (
        defined &&
        (binding === 1 || binding === 2) &&
        text(strings, view.getUint32(at, true)) === "napi_register_module_v1"
      )
        entry = true;
    }
  }

  const versions = new Set();
  for (const section of sections.filter((s) => s.type === 0x6ffffffe)) {
    const strings = sections[section.link];
    let at = section.offset;
    for (let i = 0; i < section.info; i++) {
      const count = view.getUint16(at + 2, true);
      let aux = at + view.getUint32(at + 8, true);
      for (let j = 0; j < count; j++) {
        const name = text(strings, view.getUint32(aux + 8, true));
        const match = /^GLIBC_(\d+(?:\.\d+)+)$/.exec(name);
        if (match) versions.add(match[1]);
        aux += view.getUint32(aux + 12, true);
      }
      at += view.getUint32(at + 12, true);
    }
  }
  const glibc = [...versions].sort(compareVersions).at(-1) ?? null;
  return { entry, needed, glibc };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const file = process.argv[2];
  if (!file)
    fail("usage: check-linux-addon.mjs <file.node> [--max-glibc 2.28]");
  const maxIndex = process.argv.indexOf("--max-glibc");
  const maxGlibc = maxIndex > 0 ? process.argv[maxIndex + 1] : null;
  let bytes;
  try {
    bytes = readFileSync(file);
  } catch {
    fail(`${file} does not exist`);
  }
  let report;
  try {
    report = inspectLinuxAddon(bytes);
  } catch (error) {
    fail(`${basename(file)} is ${error.message}`);
  }
  if (!report.entry)
    fail(`${basename(file)} does not export napi_register_module_v1`);
  const foreign = report.needed.filter((name) => !GLIBC_LIBRARIES.has(name));
  if (foreign.length)
    fail(
      `${basename(file)} needs ${foreign.join(", ")}, which the server may not have`,
    );
  if (maxGlibc && report.glibc && compareVersions(report.glibc, maxGlibc) > 0)
    fail(
      `${basename(file)} needs glibc ${report.glibc}, newer than ${maxGlibc}`,
    );
  console.log(
    `${basename(file)}: ELF x86-64, Node-API entry present, needs glibc ${report.glibc ?? "(none)"}, links ${report.needed.join(" ") || "nothing"}, ${(bytes.length / 1048576).toFixed(1)} MiB`,
  );
}
