import { isIP } from "node:net";
import { domainToASCII } from "node:url";
import { PUBLIC_SUFFIX_RULES } from "./public-suffix-data";

/**
 * The registrable domain of a host: its public suffix plus one label, by the
 * Public Suffix List's algorithm (https://github.com/publicsuffix/list/wiki/Format).
 * `games.example.co.uk` gives `example.co.uk`, `me.github.io` gives itself.
 *
 * The Arcade reads it for what one owner controls: the domain whose
 * registration RDAP describes, and the `*.domain` pattern a ban or a deny
 * entry can cover (docs/architecture/arcade.md). Null means "no domain to
 * widen to": the host is itself a public suffix, an IP address, not a valid
 * name, or no list is vendored (the placeholder), and callers then keep to
 * the exact host. That is the safe side of every use: a pattern too narrow
 * misses a sibling host; one too wide would cover strangers.
 *
 * The answer is lowercase A-labels without the root dot, each label
 * letters, digits and inner hyphens, at most 253 characters. A host is
 * converted as a URL's is, so Unicode, upper case and a root dot are read the
 * way the browser reads them.
 *
 * Pure. The vendored list is parsed on the first call into module Sets;
 * tests inject their own rules in the same newline-joined A-label form.
 */

type Rules = {
  normal: Set<string>;
  /** `*.ck` as `ck`: any one label below it is a public suffix. */
  wildcard: Set<string>;
  /** `!www.ck` as `www.ck`: registrable, despite a wildcard above it. */
  exception: Set<string>;
};

const MAX_NAME = 253;
const HOST_LABEL = /^[a-z0-9_-]{1,63}$/;
const LDH = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function parseRules(text: string): Rules {
  const rules: Rules = {
    normal: new Set(),
    wildcard: new Set(),
    exception: new Set(),
  };
  for (const line of text.split("\n")) {
    const rule = line.trim().toLowerCase();
    if (!rule || rule.startsWith("//")) continue;
    if (rule.startsWith("!")) {
      if (rule.includes(".", 2)) rules.exception.add(rule.slice(1));
    } else if (rule.startsWith("*.")) rules.wildcard.add(rule.slice(2));
    // A wildcard below the leftmost label is never matched; the update
    // script refuses one.
    else if (!rule.includes("*")) rules.normal.add(rule);
  }
  return rules;
}

let listed: Rules | undefined;
let injected: { text: string; rules: Rules } | undefined;

function rulesFor(text: string | undefined): Rules {
  if (text === undefined) return (listed ??= parseRules(PUBLIC_SUFFIX_RULES));
  if (injected?.text !== text) injected = { text, rules: parseRules(text) };
  return injected.rules;
}

function asciiHost(host: string): string | null {
  if (typeof host !== "string" || host.length > 1024) return null;
  // `example.com.` is the same host as `example.com`.
  const bare = host.endsWith(".") ? host.slice(0, -1) : host;
  // domainToASCII parses its input as a URL's authority: it would cut at
  // `/`, `?`, `#` or `\`, drop a tab, decode `%41` and take a bracketed IPv6
  // literal. Only letters, digits, `.`, `-` and `_` may be ASCII in a name;
  // anything else is not a host, and Unicode is left to the parser.
  if (!bare || /[^a-zA-Z0-9._\-\u0080-\uffff]/.test(bare)) return null;
  // Empty when the parser refuses the host. An IPv4 address in any form it
  // accepts (`0x7f.1`, `2130706433`) comes back dotted, and is refused here.
  const ascii = domainToASCII(bare);
  if (!ascii || ascii.length > MAX_NAME || isIP(ascii)) return null;
  return ascii.split(".").every((label) => HOST_LABEL.test(label))
    ? ascii
    : null;
}

/** Index of the first label of the public suffix in `suffixes`. */
function publicSuffixStart(suffixes: string[], rules: Rules): number {
  // An exception rule prevails over every other match; its public suffix is
  // the rule without its leftmost label.
  for (let i = 0; i < suffixes.length - 1; i += 1)
    if (rules.exception.has(suffixes[i])) return i + 1;
  // Otherwise the matching rule with the most labels, scanning from the
  // longest suffix down.
  for (let i = 0; i < suffixes.length; i += 1)
    if (
      rules.normal.has(suffixes[i]) ||
      (i + 1 < suffixes.length && rules.wildcard.has(suffixes[i + 1]))
    )
      return i;
  // No rule: the list's default rule `*`, the last label alone.
  return suffixes.length - 1;
}

export function registrableDomain(host: string, rules?: string): string | null {
  const list = rulesFor(rules);
  if (!list.normal.size && !list.wildcard.size && !list.exception.size)
    return null;
  const name = asciiHost(host);
  if (!name) return null;
  const labels = name.split(".");
  const suffixes = labels.map((_, i) => labels.slice(i).join("."));
  const start = publicSuffixStart(suffixes, list);
  if (start === 0) return null;
  // The host may hold an underscore below its domain (`_dmarc`, a URL's
  // `my_site`), never in it: a domain that is not LDH has no registration.
  const domain = labels.slice(start - 1);
  return domain.every((label) => LDH.test(label)) ? domain.join(".") : null;
}
