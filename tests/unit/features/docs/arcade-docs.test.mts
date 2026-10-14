import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import {
  DOCS_ARCADE,
  RESOURCES,
  type Endpoint,
} from "@/features/docs/api-reference.ts";
import {
  ARCADE_REFUSALS,
  ARCADE_REVIEW_REASONS,
} from "@/features/arcade/contracts.ts";
import {
  ERROR_CODES,
  HostCloseCode,
} from "../../../../packages/arcade-sdk/src/protocol.ts";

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

const read = (file: string) => readFile(file, "utf8");
const page = (name: string, locale: string) =>
  read(path.join(ARCADE_DOCS, `${name}${locale}.mdx`));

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
// generates the keys; the private member never is, anywhere.
test("no Arcade page publishes a private key", async () => {
  for (const name of ["index", ...DOCS_ARCADE])
    for (const locale of LOCALES)
      assert.doesNotMatch(
        await page(name, locale),
        /"d"\s*:/,
        `${name}${locale}.mdx shows a private key member`,
      );
});

test("the Arcade docs and the reference carry no em dash", async () => {
  const files = [
    ...(await readdir(ARCADE_DOCS)).map((file) => path.join(ARCADE_DOCS, file)),
    ...LOCALES.map((locale) =>
      path.join(ROOT, "content/docs/resources", `arcade${locale}.mdx`),
    ),
    path.join(ROOT, "src/features/docs/api-reference.ts"),
  ];
  for (const file of files)
    assert.ok(
      !(await read(file)).includes(EM_DASH),
      `${path.relative(ROOT, file)} has an em dash`,
    );
});
