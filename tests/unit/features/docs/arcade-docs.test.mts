import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { icons } from "lucide-react";
import {
  DOCS_ARCADE,
  DOCS_SECTIONS,
  RESOURCES,
  type Endpoint,
} from "@/features/docs/api-reference.ts";
import {
  ARCADE_REFUSALS,
  ARCADE_REVIEW_REASONS,
  ARCADE_URL_DENIED_DETAILS,
} from "@/features/arcade/contracts.ts";
import {
  ERROR_CODES,
  HostCloseCode,
} from "../../../../packages/arcade-sdk/src/protocol.ts";
import {
  DATA_EVENTS,
  DEFAULT_JWKS_URL,
  EVENT_TOKEN_TYPE,
  IDENTITY_TOKEN_TYPE,
} from "../../../../packages/arcade-sdk/src/server/jwt.ts";
import { TOKEN_ERROR_CODES } from "../../../../scripts/testing/arcade-verifier-scenarios.mts";
import {
  GLOBAL_NAME,
  IIFE_FILE,
} from "../../../../packages/arcade-sdk/scripts/build-steps.mjs";

/**
 * The Arcade developer docs promise things other files decide: which routes
 * refuse keys, the SDK's error and close codes, the reasons a reviewer can
 * give. Each of those has a source in code, and a page that drifted from it
 * would be read by a developer as the rule. These hold the pages to them.
 */

const ROOT = process.cwd();
const ARCADE_DOCS = path.join(ROOT, "content/docs/arcade");
const ROUTES = path.join(ROOT, "src/app/api/v1");
const LOCALES = ["", ".en", ".es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

const CONTENT = path.join(ROOT, "content/docs");
const SUFFIX = { "pt-BR": "", en: ".en", es: ".es" } as const;

const EXAMPLES = path.join(ROOT, "packages/arcade-sdk/examples");
/**
 * The verifiers the docs may publish whole. The rest of the examples folder
 * is servers, whose regions the page shows, and conformance runners, which
 * are for the harness and not for games.
 */
const VERIFIERS = [
  "packages/arcade-sdk/examples/python/uloggd_arcade.py",
  "packages/arcade-sdk/examples/go/arcade/arcade.go",
  "packages/arcade-sdk/examples/dotnet/UloggdArcade.cs",
];
/**
 * The verifiers the page publishes today, by heading id: each passed the
 * conformance harness (`npm run arcade-sdk:examples -- --require=<language>`)
 * with its own toolchain, and its server shows both endpoints. Go and C# are
 * written but wait for theirs (`docs/architecture/arcade.md` 13), so a page
 * that embeds one fails here until it is proven and added.
 */
const PUBLISHED = [
  {
    id: "python",
    verifier: "packages/arcade-sdk/examples/python/uloggd_arcade.py",
    server: "packages/arcade-sdk/examples/python/app.py",
  },
];
/** What running or building an example by hand leaves beside it (.gitignore). */
const BUILD_OUTPUT = new Set(["__pycache__", ".venv", "bin", "obj"]);

const read = (file: string) => readFile(file, "utf8");
const page = (name: string, locale: string) =>
  read(path.join(ARCADE_DOCS, `${name}${locale}.mdx`));

/** Every page and meta file of the docs, in every language. */
async function contentFiles(dir = CONTENT): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await contentFiles(full)));
    else if (/\.mdx$|(^|[\\/])meta(\.(en|es))?\.json$/.test(full))
      found.push(full);
  }
  return found;
}

/** Every file of the verifier examples, as it would be copied or published. */
async function exampleFiles(dir = EXAMPLES): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!BUILD_OUTPUT.has(entry.name))
        found.push(...(await exampleFiles(full)));
    } else found.push(full);
  }
  return found;
}

/**
 * A page's `<include>` elements, as written, and what each one embeds: the
 * file (from the project root when `cwd` is set) and the region, if any.
 * Prettier puts a long include's path on a line of its own, and fumadocs
 * reads it either way, so an element may span lines. One that does not parse
 * names no file, and the tests below say so.
 */
function includes(text: string) {
  const source = text.replace(/\r/g, "");
  return [...source.matchAll(/<include\b/g)].map(({ index }) => {
    const match = /^<include\b([^>]*)>\s*([^<]*?)\s*<\/include>/.exec(
      source.slice(index),
    );
    const [file, region] = (match?.[2] ?? "").split("#");
    const element =
      match?.[0] ?? source.slice(index, source.indexOf("\n", index));
    return { element, cwd: /\bcwd\b/.test(match?.[1] ?? ""), file, region };
  });
}

/** "", ".en" or ".es": the language a content file is written in. */
function localeOf(file: string) {
  const match = /\.(en|es)\.(mdx|json)$/.exec(file);
  return match ? `.${match[1]}` : "";
}

/** The lines outside code fences, where headings and prose live. */
function prose(text: string) {
  let fenced = false;
  return text.split("\n").filter((line) => {
    if (/^\s*```/.test(line)) fenced = !fenced;
    else if (!fenced) return true;
    return false;
  });
}

const fences = (text: string) =>
  text.split("\n").filter((line) => /^\s*```/.test(line)).length;

/** The stable ids a page gives its headings: `## Title [#id]`. */
const headingIds = (text: string) =>
  prose(text).flatMap(
    (line) => /^#{1,6} .*\[#([^\]]+)\]\s*$/.exec(line)?.slice(1) ?? [],
  );

/** A heading's section of a page: its lines up to the next heading as high. */
function sectionOf(text: string, id: string) {
  const lines = text.split("\n");
  const start = lines.findIndex((line) =>
    new RegExp(`^#{1,6} .*\\[#${id}\\]\\s*$`).test(line),
  );
  if (start < 0) return null;
  const depth = /^#+/.exec(lines[start])![0].length;
  const end = lines.findIndex(
    (line, at) =>
      at > start && /^#+ /.test(line) && /^#+/.exec(line)![0].length <= depth,
  );
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

/**
 * The file a docs section is written in, for one language: `arcade` is the
 * Arcade index, `errors` a start page, `` the docs root. Null for a section
 * with no page of its own (the generated resources index).
 */
async function pageFile(section: string, locale: string) {
  const candidates = section
    ? [
        path.join(CONTENT, "(start)", `${section}${locale}.mdx`),
        path.join(CONTENT, `${section}${locale}.mdx`),
        path.join(CONTENT, section, `index${locale}.mdx`),
      ]
    : [path.join(CONTENT, "(start)", `index${locale}.mdx`)];
  for (const file of candidates)
    if (
      await access(file).then(
        () => true,
        () => false,
      )
    )
      return file;
  return null;
}

test("every Arcade page is written in three languages, and the tab lists exactly those", async () => {
  const names = ["index", ...DOCS_ARCADE];
  const files = (await readdir(ARCADE_DOCS)).filter((file) =>
    file.endsWith(".mdx"),
  );
  const onDisk = new Set(
    files.map((file) => file.replace(/(\.(en|es))?\.mdx$/, "")),
  );
  assert.deepEqual([...onDisk].sort(), [...names].sort());
  for (const name of names)
    for (const locale of LOCALES)
      assert.ok(
        files.includes(`${name}${locale}.mdx`),
        `content/docs/arcade/${name}${locale}.mdx is missing`,
      );
  for (const locale of ["", ".en", ".es"]) {
    const meta = JSON.parse(
      await read(path.join(ARCADE_DOCS, `meta${locale}.json`)),
    ) as { pages: string[]; root?: boolean };
    assert.deepEqual(meta.pages, names, `meta${locale}.json lists the pages`);
    assert.equal(meta.root, true, "Arcade is a tab of its own");
    const top = JSON.parse(
      await read(path.join(ROOT, "content/docs", `meta${locale}.json`)),
    ) as { pages: string[] };
    assert.ok(
      top.pages.includes("arcade"),
      `the docs' meta${locale}.json shows the tab`,
    );
  }
});

async function routeFiles(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await routeFiles(full)));
    else if (entry.name === "route.ts") found.push(full);
  }
  return found;
}

/** `app/api/v1/arcade/apps/[slug]/route.ts` is `/api/v1/arcade/apps/{slug}`. */
function pathOf(file: string) {
  return (
    "/api/v1/" +
    path
      .relative(ROUTES, path.dirname(file))
      .split(path.sep)
      .map((part) => (part.startsWith("[") ? `{${part.slice(1, -1)}}` : part))
      .join("/")
  );
}

/** Each exported handler of the v1 Arcade routes, with the options it was built with. */
async function arcadeHandlers() {
  const found: {
    method: string;
    path: string;
    sessionOnly: boolean;
    recentSignIn: boolean;
  }[] = [];
  for (const file of await routeFiles(ROUTES)) {
    const route = pathOf(file);
    if (!route.split("/").includes("arcade")) continue;
    const source = await read(file);
    const exports = [
      ...source.matchAll(/export const (GET|POST|PATCH|PUT|DELETE)\b/g),
    ];
    exports.forEach((match, index) => {
      const chunk = source.slice(match.index, exports[index + 1]?.index);
      found.push({
        method: match[1],
        path: route,
        sessionOnly: /\bsessionOnly: true\b/.test(chunk),
        recentSignIn: /\brecentSignIn: true\b/.test(chunk),
      });
    });
  }
  return found;
}

function documented(method: string, route: string): Endpoint {
  const endpoint = RESOURCES.flatMap((resource) => resource.endpoints).find(
    (one) => one.method === method && one.path === route,
  );
  assert.ok(endpoint, `${method} ${route} is in the reference`);
  return endpoint;
}

test("the reference says which Arcade routes refuse keys and which want a fresh sign-in", async () => {
  const handlers = await arcadeHandlers();
  assert.ok(handlers.length > 0, "found the Arcade routes");
  for (const handler of handlers) {
    const [pt, en, es] = documented(handler.method, handler.path).summary;
    const name = `${handler.method} ${handler.path}`;
    if (handler.sessionOnly || handler.recentSignIn) {
      assert.match(pt, /Apenas sessão/, `${name} says session only in pt-BR`);
      assert.match(en, /Session only/, `${name} says session only in en`);
      assert.match(es, /Solo sesión/, `${name} says session only in es`);
    } else {
      assert.match(pt, /Públic/, `${name} says it is public in pt-BR`);
      assert.match(en, /Public/, `${name} says it is public in en`);
      assert.match(es, /Públic/, `${name} says it is public in es`);
    }
    for (const text of [pt, en, es])
      assert.equal(
        text.includes("reauthentication_required"),
        handler.recentSignIn,
        `${name} names reauthentication_required exactly when it wants a fresh sign-in`,
      );
  }
});

test("the SDK reference names every error code and every close code the SDK has", async () => {
  for (const locale of LOCALES) {
    const text = await page("sdk", locale);
    for (const code of ERROR_CODES)
      assert.ok(text.includes(`\`${code}\``), `sdk${locale}.mdx names ${code}`);
    for (const code of Object.values(HostCloseCode))
      assert.ok(text.includes(`\`${code}\``), `sdk${locale}.mdx names ${code}`);
  }
});

test("the review policy lists every refusal reason the review console offers", async () => {
  for (const locale of LOCALES) {
    const text = await page("review", locale);
    for (const reason of ARCADE_REVIEW_REASONS)
      assert.ok(
        text.includes(`\`${reason}\``),
        `review${locale}.mdx lists ${reason}`,
      );
  }
});

// A `url_denied` that says why (0130, 0131) is only useful to a developer who
// can look the why up: each detail the API can send, and the domain age
// refusal, are explained on the hosting page.
test("the hosting page explains every detail a url_denied can carry, and the domain age refusal", async () => {
  for (const locale of LOCALES) {
    const text = await page("hosting", locale);
    for (const word of [...ARCADE_URL_DENIED_DETAILS, "domain_too_new"])
      assert.ok(
        text.includes(`\`${word}\``),
        `hosting${locale}.mdx explains ${word}`,
      );
  }
});

// The report hold criteria are published, their figures are not
// (docs/architecture/arcade.md 10.4): a threshold, a window or a weight a
// developer can read is one a brigade can aim at.
test("the report holds section gives the criteria without a single figure", async () => {
  for (const locale of LOCALES) {
    const section = sectionOf(await page("review", locale), "report-holds");
    assert.ok(section, `review${locale}.mdx has [#report-holds]`);
    assert.doesNotMatch(
      section,
      /\d/,
      `review${locale}.mdx [#report-holds] publishes a figure`,
    );
  }
});

test("the Arcade reference names only reasons the API can give", async () => {
  const known = new Set<string>(Object.values(ARCADE_REFUSALS).flat());
  // Beside a reason, the extra members a refusal can carry.
  const extras = new Set(["field", "detail", "retry_after"]);
  for (const locale of LOCALES) {
    const text = await read(
      path.join(ROOT, "content/docs/resources", `arcade${locale}.mdx`),
    );
    // Prettier pads the cells, so the status sits among spaces.
    const rows = text
      .split("\n")
      .filter((line) => /^\|\s*[45]\d\d\s*\|/.test(line));
    assert.ok(rows.length >= 5, `arcade${locale}.mdx has the refusal table`);
    for (const row of rows) {
      const reasons = row.split("|").at(-2) ?? "";
      for (const [, word] of reasons.matchAll(/`([a-z_]+)`/g))
        assert.ok(
          known.has(word) || extras.has(word),
          `arcade${locale}.mdx names ${word}, which no refusal carries`,
        );
    }
  }
});

// The public coordinates are published on the identity page once the owner
// generates the keys; the private member never is, anywhere. The verifier
// examples are published too, by the verifiers page, and are written in
// languages that quote either way.
test("no Arcade page or verifier example publishes a private key", async () => {
  const privateMember = /["']d["']\s*:/;
  for (const name of ["index", ...DOCS_ARCADE])
    for (const locale of LOCALES)
      assert.doesNotMatch(
        await page(name, locale),
        privateMember,
        `${name}${locale}.mdx shows a private key member`,
      );
  const examples = await exampleFiles();
  assert.ok(examples.length > 0, "found the verifier examples");
  for (const file of examples)
    assert.doesNotMatch(
      await read(file),
      privateMember,
      `${path.relative(ROOT, file)} shows a private key member`,
    );
});

// Every page of the docs, not only Arcade's: the start pages link into it.
// The verifier examples are text a reader sees on the verifiers page.
test("the docs, the reference, the docs links and the verifier examples carry no em dash", async () => {
  const files = [
    ...(await readdir(ARCADE_DOCS)).map((file) => path.join(ARCADE_DOCS, file)),
    ...LOCALES.map((locale) =>
      path.join(ROOT, "content/docs/resources", `arcade${locale}.mdx`),
    ),
    ...(await contentFiles()),
    path.join(ROOT, "src/features/docs/api-reference.ts"),
    path.join(ROOT, "src/features/docs/docs-links.ts"),
    ...(await exampleFiles()),
  ];
  for (const file of files)
    assert.ok(
      !(await read(file)).includes(EM_DASH),
      `${path.relative(ROOT, file)} has an em dash`,
    );
});

// The portal links into these pages by heading id (src/features/docs/
// docs-links.ts), in whichever language the reader has, so an id is the same
// in all three and no heading goes without one.
test("every heading of an Arcade page has a stable id, the same in all three languages", async () => {
  for (const name of ["index", ...DOCS_ARCADE]) {
    const [pt, en, es] = await Promise.all(
      LOCALES.map((locale) => page(name, locale)),
    );
    const ids = headingIds(pt);
    assert.ok(ids.length > 0, `${name}.mdx gives its headings ids`);
    assert.equal(new Set(ids).size, ids.length, `${name}.mdx repeats an id`);
    for (const [locale, text] of [
      ["", pt],
      [".en", en],
      [".es", es],
    ] as const) {
      for (const line of prose(text).filter((one) => /^#{2,6} /.test(one)))
        assert.match(
          line,
          /\[#[a-z0-9]+(-[a-z0-9]+)*\]\s*$/,
          `${name}${locale}.mdx: "${line}" has no [#id] in English kebab case`,
        );
      assert.deepEqual(
        headingIds(text),
        ids,
        `${name}${locale}.mdx has the heading ids of ${name}.mdx, in order`,
      );
      assert.equal(
        fences(text),
        fences(pt),
        `${name}${locale}.mdx has as many code fences as ${name}.mdx`,
      );
    }
  }
});

test("every docs link in the docs reaches a docs page, and every anchor an id on it", async () => {
  const link =
    /\]\(((?:\/(pt-BR|en|es))?\/developers\/docs(?:\/([^)#\s]*))?(?:#([^)\s]*))?)\)/g;
  let checked = 0;
  for (const file of (await contentFiles()).filter((one) =>
    one.endsWith(".mdx"),
  )) {
    const text = await read(file);
    for (const [, href, lang, raw = "", anchor] of text.matchAll(link)) {
      const section = raw.replace(/\/+$/, "");
      const where = `${path.relative(ROOT, file)} links ${href}`;
      assert.ok(
        section === "" || DOCS_SECTIONS.has(section),
        `${where}, which is no docs page`,
      );
      checked++;
      if (anchor === undefined) continue;
      const locale = lang
        ? SUFFIX[lang as keyof typeof SUFFIX]
        : localeOf(file);
      const target = await pageFile(section, locale);
      assert.ok(target, `${where}, an anchor on a page with no file`);
      assert.ok(
        headingIds(await read(target)).includes(anchor),
        `${where}, but ${path.relative(ROOT, target)} has no [#${anchor}]`,
      );
    }
  }
  assert.ok(checked > 0, "found the docs links");
});

// fumadocs names icons by their lucide-react export, and an unknown name only
// warns during the build ("Unknown icon"), leaving a tab or page without one.
test("every docs icon is one lucide-react has", async () => {
  let checked = 0;
  for (const file of await contentFiles()) {
    const text = await read(file);
    const name = file.endsWith(".json")
      ? (JSON.parse(text) as { icon?: string }).icon
      : /^icon:\s*(\S+)\s*$/m.exec(
          /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "",
        )?.[1];
    if (!name) continue;
    checked++;
    assert.ok(
      Object.hasOwn(icons, name),
      `${path.relative(ROOT, file)} names the icon ${name}, which lucide-react does not have`,
    );
  }
  assert.ok(checked > 0, "found the docs icons");
});

// The identity page publishes the public keys a pinned verifier copies, so a
// malformed kid or coordinate there would be copied too. The pinning example
// carries only keys the current table still lists.
test("the identity page lists well-formed public keys, and pins only those", async () => {
  const kids = (text: string) =>
    [
      ...text.matchAll(/`(arc-[^`]*)`/g),
      ...text.matchAll(/\bkid["']?\s*:\s*"([^"]*)"/g),
    ].map((match) => match[1]);
  const coordinates = (text: string) =>
    [...text.matchAll(/["']?\b[xy]["']?\s*:\s*"([^"]*)"/g)].map(
      (match) => match[1],
    );
  for (const locale of LOCALES) {
    const text = await page("identity", locale);
    const current = sectionOf(text, "current-keys");
    assert.ok(current, `identity${locale}.mdx has [#current-keys]`);
    assert.ok(kids(current).length > 0, `identity${locale}.mdx lists a key`);
    for (const kid of kids(current))
      assert.match(
        kid,
        /^arc-\d{4}-(0[1-9]|1[0-2])$/,
        `identity${locale}.mdx lists the kid ${kid}`,
      );
    for (const value of coordinates(current))
      assert.match(
        value,
        /^[A-Za-z0-9_-]{43}$/,
        `identity${locale}.mdx publishes a coordinate that is not 43 base64url characters`,
      );
    const pinning = sectionOf(text, "pinning");
    if (!pinning) continue;
    for (const value of [...kids(pinning), ...coordinates(pinning)])
      assert.ok(
        current.includes(`"${value}"`) || current.includes(`\`${value}\``),
        `identity${locale}.mdx pins ${value}, which the current keys do not list`,
      );
  }
});

// The verifiers page embeds the example files rather than copying them, so
// the code a reader copies is the code the conformance harness ran. Code is
// the same in every language by construction: each locale carries the same
// include elements, byte for byte.
test("the verifiers page embeds the same example files in every language, and only ones that exist", async () => {
  const [pt, en, es] = await Promise.all(
    LOCALES.map((locale) => page("verifiers", locale)),
  );
  const embedded = includes(pt);
  for (const [locale, text] of [
    [".en", en],
    [".es", es],
  ] as const)
    assert.deepEqual(
      includes(text).map((one) => one.element),
      embedded.map((one) => one.element),
      `verifiers${locale}.mdx has the include elements of verifiers.mdx`,
    );
  for (const { element: line, cwd, file, region } of embedded) {
    assert.ok(file, `"${line}" names no file`);
    assert.ok(cwd, `"${line}" resolves from the page, not the project root`);
    assert.ok(
      file.startsWith("packages/arcade-sdk/examples/") &&
        !/conformance/i.test(file),
      `"${line}" embeds ${file}, which is no verifier example`,
    );
    const source = await read(path.join(ROOT, file)).catch(() => null);
    assert.ok(source !== null, `"${line}" embeds ${file}, which is missing`);
    if (region === undefined) {
      assert.ok(
        VERIFIERS.includes(file),
        `"${line}" embeds the whole of ${file}, which is not a verifier`,
      );
      continue;
    }
    for (const marker of ["region", "end ?region"])
      assert.match(
        source,
        new RegExp(`^\\s*(?:#|//)\\s*#?${marker}\\s+${region}\\s*$`, "m"),
        `${file} has no ${marker.replace(" ?", "")} ${region}`,
      );
  }
});

test("the verifiers page publishes exactly the proven verifiers, each with its sign-in and events endpoints", async () => {
  for (const locale of LOCALES) {
    const text = await page("verifiers", locale);
    const embedded = includes(text);
    const name = `verifiers${locale}.mdx`;
    assert.deepEqual(
      embedded
        .filter((one) => one.region === undefined)
        .map((one) => one.file)
        .sort(),
      PUBLISHED.map((one) => one.verifier).sort(),
      `${name} embeds whole the proven verifiers, and no other`,
    );
    for (const { file } of embedded)
      assert.ok(
        PUBLISHED.some((one) =>
          file.startsWith(`${path.posix.dirname(one.verifier)}/`),
        ),
        `${name} embeds ${file}, from a language not yet proven`,
      );
    const events = sectionOf(text, "event-tokens");
    assert.ok(events, `${name} has [#event-tokens]`);
    for (const { id, verifier, server } of PUBLISHED) {
      const section = sectionOf(text, id);
      assert.ok(section, `${name} has a [#${id}] section`);
      for (const [where, file, region] of [
        [section, verifier, undefined],
        [section, server, "session"],
        [events, server, "events"],
      ] as const)
        assert.ok(
          includes(where).some(
            (one) => one.file === file && one.region === region,
          ),
          `${name} embeds ${region ? `${file}#${region}` : file} in the wrong section, or not at all`,
        );
    }
  }
});

test("the verifiers page names every refusal code a verifier gives", async () => {
  for (const locale of LOCALES) {
    const text = await page("verifiers", locale);
    for (const code of TOKEN_ERROR_CODES)
      assert.ok(
        text.includes(`\`${code}\``),
        `verifiers${locale}.mdx names ${code}`,
      );
  }
});

// A verifier the page may publish speaks the Node SDK's vocabulary: its
// refusal codes, both token types, the four events and the one key set.
test("every verifier the docs may publish carries the SDK's codes, types, events and key set", async () => {
  const words = [
    ...TOKEN_ERROR_CODES,
    IDENTITY_TOKEN_TYPE,
    EVENT_TOKEN_TYPE,
    ...DATA_EVENTS,
    DEFAULT_JWKS_URL,
  ];
  for (const file of VERIFIERS) {
    const source = await read(path.join(ROOT, file));
    for (const word of words)
      assert.ok(source.includes(`"${word}"`), `${file} has no "${word}"`);
  }
});

/** The SDK's version, as npm publishes it. */
async function sdkVersion() {
  const manifest = JSON.parse(
    await read(path.join(ROOT, "packages/arcade-sdk/package.json")),
  ) as { version: string };
  return manifest.version;
}

/**
 * A page's prose cut into what a reader takes as one statement: a paragraph,
 * a list item, a table row or a heading. Code is left out.
 */
function statements(text: string) {
  const found: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length > 0) found.push(current.join(" "));
    current = [];
  };
  for (const line of prose(text)) {
    if (!line.trim() || /^\s*(#{1,6} |[-*] |\d+\. |\|)/.test(line)) flush();
    if (line.trim()) current.push(line.trim());
  }
  flush();
  return found;
}

// The script-tag build is copied out of the package by hand, so its file name
// and its global are what a developer searches for. Both come from the build.
test("the SDK and engines pages name the script-tag build's file and global", async () => {
  for (const name of ["sdk", "engines"])
    for (const locale of LOCALES) {
      const text = await page(name, locale);
      for (const word of [IIFE_FILE, GLOBAL_NAME])
        assert.ok(text.includes(word), `${name}${locale}.mdx names ${word}`);
    }
});

// A version bump without the docs fails here: the tarball a developer without
// npm downloads, and the version the preview status announces.
test("the SDK pages point at the tarball of the current version, and the index names it", async () => {
  const version = await sdkVersion();
  const tarball = `https://registry.npmjs.org/@uloggd/arcade-sdk/-/arcade-sdk-${version}.tgz`;
  for (const locale of LOCALES) {
    assert.ok(
      (await page("sdk", locale)).includes(tarball),
      `sdk${locale}.mdx names ${tarball}`,
    );
    const status = sectionOf(await page("index", locale), "preview-status");
    assert.ok(
      status?.includes(version),
      `index${locale}.mdx [#preview-status] names SDK ${version}`,
    );
  }
});

test("the identity pages show the CommonJS import of the verifier", async () => {
  for (const locale of LOCALES)
    assert.ok(
      (await page("identity", locale)).includes(
        'require("@uloggd/arcade-sdk/server")',
      ),
      `identity${locale}.mdx shows require("@uloggd/arcade-sdk/server")`,
    );
});

// The verifiers page publishes each language once it is proven, so the
// identity page sends readers there and promises no date for the rest. Only
// that section is read: the page also announces the next key rotation, which
// is planned, and rightly says so.
test("the identity pages send other languages to the verifiers page, and call nothing there planned", async () => {
  for (const locale of LOCALES) {
    const section = sectionOf(await page("identity", locale), "any-language");
    assert.ok(section, `identity${locale}.mdx has [#any-language]`);
    assert.ok(
      section.includes("](/developers/docs/arcade/verifiers)"),
      `identity${locale}.mdx [#any-language] links the verifiers page`,
    );
    assert.doesNotMatch(
      section,
      /\bplanned\b|planejad|previst/i,
      `identity${locale}.mdx [#any-language] still calls something planned`,
    );
  }
});

// What a production server must keep off, in each verifier's own words.
test("the testing pages name the mock and test-mode options of every verifier", async () => {
  const options = [
    "allowMock",
    "allowTestMode",
    "allow_mock",
    "allow_test_mode",
    "WithMockTokens",
    "WithoutTestMode",
    "AllowMock",
    "AllowTestMode",
  ];
  for (const locale of LOCALES) {
    const text = await page("testing", locale);
    for (const option of options)
      assert.ok(
        text.includes(`\`${option}`),
        `testing${locale}.mdx names ${option}`,
      );
  }
});

// The development URL ships with these pages: a sentence still promising a
// local or tunnelled test later would contradict the section that documents
// it. Read statement by statement, so "planned" elsewhere on a page (the next
// key rotation, opening links) is not mistaken for it.
test("no Arcade page calls testing on localhost or through a tunnel planned", async () => {
  for (const name of ["index", ...DOCS_ARCADE])
    for (const locale of LOCALES)
      for (const statement of statements(await page(name, locale)))
        if (/\bplanned\b|planejad|previst/i.test(statement))
          assert.doesNotMatch(
            statement,
            /localhost|\blocal\b|t[uú]ne(?:l|is)|tunnel/i,
            `${name}${locale}.mdx still calls local or tunnel testing planned: "${statement}"`,
          );
});
