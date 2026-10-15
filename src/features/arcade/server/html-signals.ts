import type { ScriptHash, Signals } from "../contracts";
import { uloggdSkeleton } from "../url-rules";
import { trackerHostFor } from "./tracker-origins";

/**
 * Signals for reviewers from what a game's site served the checker
 * (docs/architecture/arcade.md 3.3, item 5): the origins its entry document
 * loads, frames, posts to and hints at, credential and payment fields,
 * ClickFix wording, known trackers, resemblance to uloggd, and the SDK
 * version it declares. Never verdicts: the console shows them as escaped,
 * capped text next to the release's declarations.
 *
 * The input is a stranger's bytes, up to 512 KiB of HTML and 4 MiB of
 * scripts, so every scan here moves forward through the text and never
 * revisits it: `indexOf` from the current position and character loops, no
 * regular expression over the document that could backtrack (the look-alike
 * fold replaces single characters, one class at a time, a slice at a time).
 * Output is capped at 50 items per list and 300 characters per string.
 *
 * The scripts the checker fetched are also listed with the hash of what they
 * served, so the staff diff shows a changed game bundle behind an unchanged
 * entry page. They are sorted by URL: the checker fetches a few at a time,
 * and two checks of the same site must not differ by which answered first.
 */

export const SIGNAL_ITEMS = 50;
export const SIGNAL_TEXT = 300;
/** How many same-origin scripts the collector offers for fetching. */
const SCRIPT_URLS = 16;
/** Script hashes kept, as many as the checker fetches. */
export const SCRIPT_HASHES = 8;
/** Attributes read per tag; the rest are skipped, not parsed. */
const TAG_ATTRIBUTES = 64;

class CappedList {
  private readonly items = new Set<string>();
  add(value: string | null | undefined) {
    if (!value || this.items.size >= SIGNAL_ITEMS) return;
    this.items.add(value.slice(0, SIGNAL_TEXT));
  }
  has(value: string) {
    return this.items.has(value);
  }
  get size() {
    return this.items.size;
  }
  values() {
    return [...this.items];
  }
}

function isNameCode(code: number) {
  return (
    (code >= 97 && code <= 122) || // a-z
    (code >= 65 && code <= 90) || // A-Z
    (code >= 48 && code <= 57) || // 0-9
    code === 45 || // -
    code === 58 || // :
    code === 95 // _
  );
}

function isSpaceCode(code: number) {
  return code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
}

type Tag = { name: string; attributes: Map<string, string> };

/** Raw-text elements: their content is not markup. */
const RAW_TEXT = new Set([
  "script",
  "style",
  "title",
  "textarea",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
]);

/**
 * One forward pass over the document. Calls `onTag` for each start tag,
 * `onRaw` with the content of raw-text elements, and `onText` with the text
 * between tags. Each position is read a bounded number of times: every
 * search starts where the last one ended.
 */
function scanMarkup(
  html: string,
  lower: string,
  visit: {
    onTag(tag: Tag): void;
    onRaw(name: string, content: string): void;
    onText(text: string): void;
  },
) {
  const length = html.length;
  let index = 0;
  while (index < length) {
    const open = html.indexOf("<", index);
    if (open < 0) {
      visit.onText(html.slice(index));
      return;
    }
    if (open > index) visit.onText(html.slice(index, open));
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      index = end < 0 ? length : end + 3;
      continue;
    }
    const next = html.charCodeAt(open + 1);
    if (next === 33 || next === 63) {
      // <!DOCTYPE ...>, <![CDATA[ ...>, <? ... >
      const end = html.indexOf(">", open + 2);
      index = end < 0 ? length : end + 1;
      continue;
    }
    let position = open + 1;
    const closing = next === 47; // "/"
    if (closing) position++;
    const nameStart = position;
    while (position < length && isNameCode(html.charCodeAt(position)))
      position++;
    if (position === nameStart) {
      visit.onText("<");
      index = open + 1;
      continue;
    }
    const name = lower.slice(nameStart, position);
    const attributes = new Map<string, string>();
    // Attributes, until a ">" outside quotes.
    while (position < length) {
      let code = html.charCodeAt(position);
      while (position < length && (isSpaceCode(code) || code === 47)) {
        position++;
        code = html.charCodeAt(position);
      }
      if (position >= length) break;
      if (code === 62) {
        position++;
        break;
      }
      const attributeStart = position;
      while (position < length) {
        code = html.charCodeAt(position);
        if (isSpaceCode(code) || code === 61 || code === 62 || code === 47)
          break;
        position++;
      }
      if (position === attributeStart) {
        // A stray "=" or similar: step over it.
        position++;
        continue;
      }
      const attribute = lower.slice(attributeStart, position);
      while (position < length && isSpaceCode(html.charCodeAt(position)))
        position++;
      let value = "";
      if (html.charCodeAt(position) === 61) {
        position++;
        while (position < length && isSpaceCode(html.charCodeAt(position)))
          position++;
        const quote = html.charCodeAt(position);
        if (quote === 34 || quote === 39) {
          const end = html.indexOf(quote === 34 ? '"' : "'", position + 1);
          value = html.slice(position + 1, end < 0 ? length : end);
          position = end < 0 ? length : end + 1;
        } else {
          const valueStart = position;
          while (position < length) {
            code = html.charCodeAt(position);
            if (isSpaceCode(code) || code === 62) break;
            position++;
          }
          value = html.slice(valueStart, position);
        }
      }
      if (attributes.size < TAG_ATTRIBUTES && !attributes.has(attribute))
        attributes.set(attribute, value);
    }
    index = position;
    if (closing) continue;
    visit.onTag({ name, attributes });
    if (RAW_TEXT.has(name)) {
      const end = lower.indexOf(`</${name}`, index);
      visit.onRaw(name, html.slice(index, end < 0 ? length : end));
      index = end < 0 ? length : end;
    }
  }
}

/**
 * Lowercase with every index unchanged, so positions found in the lowercase
 * copy slice the original. `toLowerCase` keeps the length for almost every
 * text; when a character such as U+0130 grows, only ASCII is folded.
 */
function lowerCase(text: string) {
  const lower = text.toLowerCase();
  return lower.length === text.length
    ? lower
    : text.replace(/[A-Z]+/g, (run) => run.toLowerCase());
}

function originOf(value: string | undefined, base: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

function hrefOf(value: string | undefined, base: string): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim(), base);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Collapses runs of whitespace and trims, for excerpts. */
function tidy(text: string) {
  let out = "";
  let space = false;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (isSpaceCode(code)) {
      space = out.length > 0;
      continue;
    }
    if (space) out += " ";
    space = false;
    out += text[index];
  }
  return out;
}

function excerpt(text: string, at: number) {
  return tidy(text.slice(Math.max(0, at - 60), at + 80));
}

// ClickFix wording: instructions to open Run, a shell or paste and press
// Enter. Lowercase; variants spelled out instead of a pattern with choices.
const CLICKFIX_TERMS = [
  "win+r",
  "win + r",
  "windows+r",
  "windows + r",
  "windows key + r",
  "win key + r",
  "powershell",
  "mshta",
  "cmd /c",
  "cmd.exe",
];
const PASTE_TERMS = ["ctrl+v", "ctrl + v", "cmd+v", "command + v"];
const PASTE_WINDOW = 200;
const PASTE_OCCURRENCES = SIGNAL_ITEMS;

// uloggd's own sign-in and sign-up lines, from the login panel
// (src/features/auth/components/login-panel.tsx) in its three locales,
// lowercase and without the closing period. Only the sentences that are
// uloggd's own: "Entrar" or "Forgot password" are on every login page.
const SIGN_IN_PHRASES = [
  "acesse sua biblioteca e continue de onde parou",
  "access your library and continue where you left off",
  "accede a tu biblioteca y continúa donde lo dejaste",
  "crie sua conta e comece a organizar seus jogos",
  "create your account and start organizing your games",
  "crea tu cuenta y empieza a organizar tus juegos",
];

// Named references that stand for an invisible character; numeric ones are
// decoded whatever they name. Lowercase, with their semicolon.
const INVISIBLE_REFERENCES = [
  "shy;",
  "zwj;",
  "zwnj;",
  "zerowidthspace;",
  "nobreak;",
];

function digitOf(code: number, hex: boolean) {
  if (code >= 48 && code <= 57) return code - 48;
  if (!hex) return -1;
  const lower = code | 0x20;
  return lower >= 97 && lower <= 102 ? lower - 87 : -1;
}

/**
 * Numeric character references, and the named ones for invisible
 * characters, decoded in one forward pass, so `&#117;loggd` and
 * `ul&shy;oggd` read as the browser shows them. Anything else is kept.
 */
function decodeReferences(text: string) {
  let out = "";
  let from = 0;
  for (;;) {
    const at = text.indexOf("&", from);
    if (at < 0) return out + text.slice(from);
    out += text.slice(from, at);
    from = at + 1;
    if (text.charCodeAt(from) === 35) {
      // &#NNN; or &#xHH;, the semicolon optional as browsers allow.
      const hex = (text.charCodeAt(from + 1) | 0x20) === 120;
      let cursor = from + (hex ? 2 : 1);
      let value = 0;
      let digits = 0;
      for (; digits < 7 && cursor < text.length; digits++, cursor++) {
        const digit = digitOf(text.charCodeAt(cursor), hex);
        if (digit < 0) break;
        value = value * (hex ? 16 : 10) + digit;
      }
      if (
        digits > 0 &&
        value > 0 &&
        value <= 0x10ffff &&
        (value < 0xd800 || value > 0xdfff)
      ) {
        out += String.fromCodePoint(value);
        from = text.charCodeAt(cursor) === 59 ? cursor + 1 : cursor;
        continue;
      }
    } else {
      const name = text.slice(from, from + 16).toLowerCase();
      const invisible = INVISIBLE_REFERENCES.find((reference) =>
        name.startsWith(reference),
      );
      if (invisible) {
        from += invisible.length;
        continue;
      }
    }
    out += "&";
  }
}

/**
 * How much text is folded at a time. The skeleton folds with NFKD, which can
 * make one character eighteen (U+FDFA), so a whole 512 KiB page at once
 * could hold some 9 million characters; a slice holds at most 18 times this.
 */
const FOLD_SLICE = 8192;
const NAME = "uloggd";

/**
 * Whether text names uloggd once folded (`uloggdSkeleton`, which reads
 * Cyrillic, Greek and Armenian look-alikes as Latin). The text goes through
 * in slices, each folded once, so the work is linear and the memory capped.
 * The skeleton reads each character on its own (a slice can only change the
 * order of stacked combining marks, which are never letters of the name),
 * and the last letters of each slice's skeleton are carried into the next,
 * so a name across a cut is still found. A cut never splits a surrogate
 * pair.
 */
function namesUloggd(text: string) {
  let carried = "";
  for (let start = 0; start < text.length;) {
    let end = Math.min(text.length, start + FOLD_SLICE);
    const next = text.charCodeAt(end);
    if (end < text.length && next >= 0xdc00 && next <= 0xdfff) end++;
    const skeleton = carried + uloggdSkeleton(text.slice(start, end));
    if (skeleton.includes(NAME)) return true;
    carried = skeleton.slice(-(NAME.length - 1));
    start = end;
  }
  return false;
}

/** Whether text names uloggd, or carries uloggd's own sign-in sentences. */
function resemblesUloggd(text: string) {
  if (namesUloggd(text)) return true;
  const lower = lowerCase(tidy(text));
  return SIGN_IN_PHRASES.some((phrase) => lower.includes(phrase));
}

const SDK_MARKERS = ["@uloggd/arcade-sdk@", "uloggd-arcade-sdk@"];

function sdkVersionIn(text: string): string | null {
  for (const marker of SDK_MARKERS) {
    const at = text.indexOf(marker);
    if (at < 0) continue;
    let end = at + marker.length;
    const limit = Math.min(text.length, end + 32);
    while (end < limit && /[0-9A-Za-z.+-]/.test(text[end])) end++;
    const version = text.slice(at + marker.length, end);
    if (/^\d/.test(version)) return version;
  }
  return null;
}

function isPaymentInput(attributes: Map<string, string>) {
  const autocomplete = (attributes.get("autocomplete") ?? "").toLowerCase();
  if (autocomplete.split(" ").some((token) => token.startsWith("cc-")))
    return true;
  const words = [
    attributes.get("name"),
    attributes.get("id"),
    attributes.get("placeholder"),
    attributes.get("aria-label"),
  ]
    .map((value) => (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""))
    .join(" ");
  return [
    "cardnumber",
    "ccnumber",
    "ccnum",
    "creditcard",
    "cvv",
    "cvc",
    "securitycode",
    "cardexpir",
    "expirydate",
    "numerodocartao",
    "numerodetarjeta",
  ].some((word) => words.includes(word));
}

/**
 * Collects the signals of one check: the entry document once, then each
 * same-origin script it offers. `result()` gives the contract's `Signals`.
 */
export function createSignalCollector(input: {
  pageUrl: string;
  declaredOrigins?: readonly string[];
}) {
  const pageOrigin = new URL(input.pageUrl).origin;
  const declared = new Set(
    (input.declaredOrigins ?? []).map((origin) => origin.toLowerCase()),
  );
  const scriptOrigins = new CappedList();
  const frameOrigins = new CappedList();
  const formActions = new CappedList();
  const connectHints = new CappedList();
  const metaRefresh = new CappedList();
  const clickfix = new CappedList();
  const trackers = new CappedList();
  const undeclared = new CappedList();
  const clickfixSeen = new Set<string>();
  const scriptUrls: string[] = [];
  const scriptHashes: ScriptHash[] = [];
  let passwordFields = 0;
  let paymentFields = 0;
  let lookalike = false;
  let sdkVersion: string | null = null;
  let scriptsScanned = 0;
  // What relative URLs resolve against: the page, until a <base href> says
  // otherwise, as the browser does.
  let base = input.pageUrl;
  let baseSet = false;

  function external(origin: string | null) {
    if (!origin || origin === pageOrigin) return null;
    const host = new URL(origin).hostname;
    const tracker = trackerHostFor(host);
    if (tracker) trackers.add(origin);
    if (!declared.has(origin)) undeclared.add(origin);
    return origin;
  }

  function addScriptUrl(value: string | undefined) {
    const href = hrefOf(value, base);
    if (!href) return;
    const origin = new URL(href).origin;
    if (origin === pageOrigin) {
      if (scriptUrls.length < SCRIPT_URLS && !scriptUrls.includes(href))
        scriptUrls.push(href);
    } else scriptOrigins.add(external(origin));
  }

  /** ClickFix wording, URL hosts of known trackers, and the SDK marker. */
  function scanText(text: string, lower: string) {
    for (const term of CLICKFIX_TERMS) {
      if (clickfixSeen.has(term)) continue;
      const at = lower.indexOf(term);
      if (at < 0) continue;
      clickfixSeen.add(term);
      clickfix.add(`${term}: ${excerpt(text, at)}`);
    }
    for (const term of PASTE_TERMS) {
      if (clickfixSeen.has(term)) continue;
      let at = lower.indexOf(term);
      for (let seen = 0; at >= 0 && seen < PASTE_OCCURRENCES; seen++) {
        const near = lower.slice(
          Math.max(0, at - PASTE_WINDOW),
          at + PASTE_WINDOW,
        );
        if (near.includes("enter")) {
          clickfixSeen.add(term);
          clickfix.add(`${term} + enter: ${excerpt(text, at)}`);
          break;
        }
        at = lower.indexOf(term, at + term.length);
      }
    }
    // Hosts after "//": scheme-relative and absolute URLs alike.
    let at = lower.indexOf("//");
    while (at >= 0 && trackers.size < SIGNAL_ITEMS) {
      let end = at + 2;
      const limit = Math.min(lower.length, end + 253);
      while (end < limit) {
        const code = lower.charCodeAt(end);
        if (
          (code >= 97 && code <= 122) ||
          (code >= 48 && code <= 57) ||
          code === 45 ||
          code === 46
        )
          end++;
        else break;
      }
      const host = lower.slice(at + 2, end);
      if (host.includes(".")) {
        const tracker = trackerHostFor(host);
        if (tracker) {
          const origin = `https://${host}`;
          trackers.add(origin);
          if (!declared.has(origin)) undeclared.add(origin);
        }
      }
      at = lower.indexOf("//", Math.max(end, at + 2));
    }
    sdkVersion ??= sdkVersionIn(text);
  }

  return {
    /** Same-origin script URLs the document loads, in order. */
    get scriptUrls(): readonly string[] {
      return scriptUrls;
    },

    document(html: string) {
      const lower = lowerCase(html);
      const visible: string[] = [];
      const named: string[] = [];
      scanMarkup(html, lower, {
        onTag({ name, attributes }) {
          const attribute = (key: string) => attributes.get(key);
          switch (name) {
            case "base": {
              // The first one with an href counts. Scripts under a foreign
              // base are listed by origin and never fetched: the same-origin
              // test stays against the page.
              const href = attribute("href");
              if (baseSet || !href?.trim()) break;
              baseSet = true;
              base = hrefOf(href, input.pageUrl) ?? base;
              external(originOf(base, base));
              break;
            }
            case "script":
              addScriptUrl(attribute("src"));
              break;
            case "iframe":
            case "frame":
            case "embed":
              frameOrigins.add(external(originOf(attribute("src"), base)));
              break;
            case "object":
              frameOrigins.add(external(originOf(attribute("data"), base)));
              break;
            case "form": {
              const action = attribute("action");
              if (action?.trim()) {
                const origin = originOf(action, base);
                // A form posting to its own origin is listed too: with a
                // password field beside it, that is the phishing shape.
                formActions.add(origin);
                external(origin);
              }
              break;
            }
            case "button":
            case "input": {
              const formAction = attribute("formaction");
              if (formAction?.trim()) {
                const origin = originOf(formAction, base);
                formActions.add(origin);
                external(origin);
              }
              if (name !== "input") break;
              const type = (attribute("type") ?? "").trim().toLowerCase();
              if (type === "password") passwordFields++;
              else if (isPaymentInput(attributes)) paymentFields++;
              break;
            }
            case "link": {
              const rel = ` ${(attribute("rel") ?? "").toLowerCase()} `;
              if (
                rel.includes(" preconnect ") ||
                rel.includes(" dns-prefetch ")
              )
                connectHints.add(external(originOf(attribute("href"), base)));
              else if (
                rel.includes(" modulepreload ") ||
                (rel.includes(" preload ") &&
                  (attribute("as") ?? "").toLowerCase() === "script")
              )
                addScriptUrl(attribute("href"));
              break;
            }
            case "img":
            case "source":
              // Tracking pixels: matched against the list, not listed.
              {
                const origin = originOf(attribute("src"), base);
                if (origin && trackerHostFor(new URL(origin).hostname))
                  external(origin);
              }
              break;
            case "meta": {
              const equiv = (attribute("http-equiv") ?? "").toLowerCase();
              const metaName = (attribute("name") ?? "").toLowerCase();
              const property = (attribute("property") ?? "").toLowerCase();
              const content = attribute("content") ?? "";
              if (equiv === "refresh") {
                const refresh = content.slice(0, 2048);
                const at = refresh.toLowerCase().indexOf("url=");
                if (at >= 0)
                  metaRefresh.add(
                    hrefOf(
                      refresh.slice(at + 4).replace(/^['"]|['"]$/g, ""),
                      base,
                    ) ?? refresh,
                  );
              } else if (metaName === "uloggd-arcade-sdk") {
                sdkVersion ??= content.trim().slice(0, 32) || null;
              } else if (
                metaName === "application-name" ||
                property === "og:title" ||
                property === "og:site_name"
              )
                named.push(content);
              break;
            }
          }
        },
        onRaw(name, content) {
          // Inline scripts are read with the rest of the document below.
          if (name === "title") named.push(content);
          else if (name === "textarea") visible.push(content);
        },
        onText(text) {
          visible.push(text);
        },
      });
      // Text naming uloggd, in the title or the page, or uloggd's own
      // sign-in sentences: impersonation is a refusal reason, and a sign-in
      // page wearing uloggd's name is the phishing reviewers look for.
      // Scripts are left out: the SDK itself names uloggd.com. The text is
      // read as the browser shows it: references decoded, and once more with
      // the text nodes joined, so markup splitting the word does not hide it.
      lookalike ||=
        resemblesUloggd(decodeReferences(named.join(" "))) ||
        resemblesUloggd(decodeReferences(visible.join(" "))) ||
        namesUloggd(decodeReferences(visible.join("")));
      scanText(html, lower);
    },

    script(source: string) {
      scriptsScanned++;
      scanText(source, lowerCase(source));
    },

    /** What one fetched script answered; its body is not kept, only hashed. */
    scriptHash(record: ScriptHash) {
      // Never more than the collector offered for fetching.
      if (scriptHashes.length >= SCRIPT_URLS) return;
      scriptHashes.push({
        url: record.url.slice(0, SIGNAL_TEXT),
        status: record.status,
        sha256: record.sha256,
        bytes: record.bytes,
        truncated: record.truncated,
      });
    },

    result(): Signals {
      return {
        script_origins: scriptOrigins.values(),
        frame_origins: frameOrigins.values(),
        form_actions: formActions.values(),
        connect_hints: connectHints.values(),
        meta_refresh: metaRefresh.values(),
        password_fields: passwordFields,
        payment_fields: paymentFields,
        clickfix: clickfix.values(),
        tracker_origins: trackers.values(),
        undeclared_origins: undeclared.values(),
        uloggd_lookalike: lookalike,
        sdk_version: sdkVersion,
        scripts_scanned: scriptsScanned,
        script_hashes: scriptHashes
          .toSorted((a, b) => (a.url < b.url ? -1 : a.url > b.url ? 1 : 0))
          .slice(0, SCRIPT_HASHES),
      };
    },
  };
}

/** The signals of a check that never got a document. */
export function emptySignals(): Signals {
  return {
    script_origins: [],
    frame_origins: [],
    form_actions: [],
    connect_hints: [],
    meta_refresh: [],
    password_fields: 0,
    payment_fields: 0,
    clickfix: [],
    tracker_origins: [],
    undeclared_origins: [],
    uloggd_lookalike: false,
    sdk_version: null,
    scripts_scanned: 0,
    script_hashes: [],
  };
}
