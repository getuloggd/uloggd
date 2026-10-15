#!/usr/bin/env node
/**
 * Refreshes the vendored Public Suffix List that registrableDomain() reads
 * (src/server/net/public-suffix-data.ts).
 *
 *   npm run psl:update
 *
 * Run by hand on the workstation, then commit the module it writes. The
 * replicas never download the list: a build answers with the list it was
 * tested with, the same on every replica. A suffix added upstream since the
 * last refresh is read as an ordinary domain until the next one.
 *
 * Both sections are kept. A private suffix such as github.io is where one
 * owner's names end and the next owner's begin, which is what a registrable
 * domain is for. Every rule is converted to A-labels the way a URL's host is
 * (WHATWG domainToASCII), so a host and a rule compare as plain strings, and
 * the rules are sorted so a refresh diffs rule by rule. Nothing is written
 * when the download is short or holds a rule the matcher cannot read.
 */
import { createHash } from "node:crypto";
import { rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { domainToASCII, fileURLToPath } from "node:url";

/** The one address the list's maintainers ask consumers to pull it from. */
export const PUBLIC_SUFFIX_LIST_URL =
  "https://publicsuffix.org/list/public_suffix_list.dat";
/** About 10 000 rules today: a list under this is a truncated download. */
export const MIN_RULES = 5000;
const MAX_BYTES = 4 * 1024 * 1024;
const TARGET = fileURLToPath(
  new URL("../../src/server/net/public-suffix-data.ts", import.meta.url),
);

const LDH = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const SECTION = /^\/\/ ===(BEGIN|END) (ICANN|PRIVATE) DOMAINS===$/;

/**
 * One rule of the list as A-labels, keeping its `!` or `*.` prefix.
 * @param {string} rule
 */
function asciiRule(rule) {
  const exception = rule.startsWith("!");
  const body = exception ? rule.slice(1) : rule;
  const wildcard = !exception && body.startsWith("*.");
  const name = wildcard ? body.slice(2) : body;
  const ascii = domainToASCII(name);
  const labels = ascii.split(".");
  // The format allows a wildcard below the leftmost label, which no rule
  // uses and the matcher does not read: the LDH test refuses it, so the
  // update stops instead of dropping a rule. Comparing label counts catches
  // a name the host parser read as an IPv4 address.
  if (
    !ascii ||
    ascii.length > 253 ||
    labels.length !== name.split(".").length ||
    !labels.every((label) => LDH.test(label)) ||
    /^[0-9]+$/.test(labels[labels.length - 1]) ||
    (exception && labels.length < 2)
  )
    throw new Error(`rule not representable as A-labels: ${rule}`);
  return (exception ? "!" : wildcard ? "*." : "") + ascii;
}

/**
 * The rules of a public_suffix_list.dat, converted, unique and sorted.
 * Throws when a section is missing, a rule cannot be converted or there are
 * fewer than `minRules`.
 * @param {string} text
 * @param {{ minRules?: number }} [options]
 * @returns {string[]}
 */
export function publicSuffixRules(text, { minRules = MIN_RULES } = {}) {
  /** @type {Set<string>} */
  const rules = new Set();
  const counts = { ICANN: 0, PRIVATE: 0 };
  /** @type {"ICANN" | "PRIVATE" | null} */
  let section = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const marker = SECTION.exec(line);
    if (marker) {
      const [, edge, name] = marker;
      if (edge === "BEGIN" ? section !== null : section !== name)
        throw new Error(`unbalanced section marker: ${line}`);
      section = edge === "BEGIN" ? name : null;
      continue;
    }
    if (!line || line.startsWith("//")) continue;
    if (!section) throw new Error(`rule outside the sections: ${line}`);
    // The format reads a rule up to its first whitespace.
    rules.add(asciiRule(line.split(/\s/, 1)[0]));
    counts[section] += 1;
  }
  if (section) throw new Error(`section ${section} is not closed`);
  if (!counts.ICANN || !counts.PRIVATE)
    throw new Error("the ICANN or the PRIVATE section is missing");
  if (rules.size < minRules)
    throw new Error(`only ${rules.size} rules, expected at least ${minRules}`);
  return [...rules].sort();
}

/**
 * The list's own VERSION and COMMIT header lines, when it has them.
 * @param {string} text
 */
export function listRevision(text) {
  /** @param {string} name */
  const read = (name) =>
    new RegExp(`^// ${name}: ([A-Za-z0-9_.:-]{1,64})\\r?$`, "m").exec(
      text,
    )?.[1] ?? null;
  return { version: read("VERSION"), commit: read("COMMIT") };
}

/**
 * The TypeScript module for `rules`, formatted as Prettier leaves it.
 * @param {{ rules: string[], date: string, sha256: string,
 *   version?: string | null, commit?: string | null }} input
 */
export function renderModule({ rules, date, sha256, version, commit }) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date))
    throw new Error("date must be YYYY-MM-DD");
  if (!/^[0-9a-f]{64}$/.test(sha256))
    throw new Error("sha256 must be 64 hex digits");
  const revision = [
    version ? `// List version: ${version}` : null,
    commit ? `// List commit: ${commit}` : null,
  ].filter(Boolean);
  return [
    "// Generated by scripts/maintenance/update-public-suffix-list.mjs",
    `// (npm run psl:update) on ${date}. Do not edit by hand.`,
    "//",
    "// The Public Suffix List, ICANN and PRIVATE sections, one rule per line,",
    "// every name as A-labels. Read by registrable-domain.ts.",
    `// Source: ${PUBLIC_SUFFIX_LIST_URL}`,
    ...revision,
    `// SHA-256 of the downloaded file: ${sha256}`,
    "//",
    "// This Source Code Form is subject to the terms of the Mozilla Public",
    "// License, v. 2.0. If a copy of the MPL was not distributed with this",
    "// file, You can obtain one at https://mozilla.org/MPL/2.0/.",
    "",
    "export const PUBLIC_SUFFIX_LIST_SOURCE =",
    `  "${PUBLIC_SUFFIX_LIST_URL}";`,
    "/** The day the list was downloaded; null in the empty placeholder. */",
    `export const PUBLIC_SUFFIX_LIST_DATE: string | null = "${date}";`,
    "export const PUBLIC_SUFFIX_LIST_SHA256: string | null =",
    `  "${sha256}";`,
    `export const PUBLIC_SUFFIX_RULES = \`${rules.join("\n")}\`;`,
    "",
  ].join("\n");
}

async function main() {
  const response = await fetch(PUBLIC_SUFFIX_LIST_URL, {
    redirect: "error",
    headers: { "user-agent": "uloggd-psl-update/1" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok)
    throw new Error(`download answered HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("download larger than 4 MiB");
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const rules = publicSuffixRules(text);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const source = renderModule({
    rules,
    date: new Date().toISOString().slice(0, 10),
    sha256,
    ...listRevision(text),
  });
  // Written beside the target and renamed over it, so a failed write never
  // leaves half a module for the next build.
  const temporary = `${TARGET}.${process.pid}.tmp`;
  await writeFile(temporary, source);
  await rename(temporary, TARGET);
  console.log(
    `psl:update: ${rules.length} rules, sha256 ${sha256}, written to ${path.relative(process.cwd(), TARGET)}`,
  );
}

// Run, not imported: the unit tests import the converter.
if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(`psl:update: ${error.message}`);
    process.exit(1);
  });
