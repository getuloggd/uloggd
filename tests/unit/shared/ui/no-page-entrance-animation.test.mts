import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { Reveal } from "@/components/ui/reveal.tsx";

/**
 * A page appears; only what is on it moves.
 *
 * The owner's rule (2026-10-14), in his words: "todas as páginas não pode ter
 * animação de fadein nem nada, só os elementos da página, pq se não fica
 * estranho as página flickando durante renderização". A page, its frame, its
 * hero, its panels and the cards it is first painted with arrive in their
 * final state. Next swaps the loading placeholder for a new element, and
 * Motion writes its starting frame into the server's HTML, so an entrance on
 * any of them showed as the page blinking while it rendered.
 *
 * What still moves is what the person opens or presses, or what arrives live
 * once the page is shown: dialogs, menus, toasts, tooltips, press feedback, an
 * item they just added, skeleton pulses, spinners, the splash screen. The
 * question that tells the two apart: does it run because the page (or part of
 * its first content) rendered or was navigated to? Then it goes. The rule is
 * written down in docs/architecture/frontend-styling.md, under "Motion".
 */

const ROOT = process.cwd();

async function sources(dir: string, pattern: RegExp) {
  const found: string[] = [];
  for (const entry of await readdir(path.join(ROOT, dir), {
    recursive: true,
  })) {
    if (pattern.test(entry))
      found.push(path.join(dir, entry).split(path.sep).join("/"));
  }
  return found.sort();
}

const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every stylesheet under src, comments removed, keyed by file. */
async function stylesheets() {
  const sheets = new Map<string, string>();
  for (const file of await sources("src", /\.css$/))
    sheets.set(file, withoutComments(await read(file)));
  return sheets;
}

/**
 * The text of every string in the TypeScript under src: class names, inline
 * styles and Motion props are where an animation name can appear, and a
 * comment that tells the history of a removed one is not a use.
 */
async function scriptStrings() {
  const strings = new Map<string, string>();
  for (const file of await sources("src", /\.tsx?$/)) {
    const source = ts.createSourceFile(
      file,
      await read(file),
      ts.ScriptTarget.Latest,
      true,
      file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const parts: string[] = [];
    const visit = (node: ts.Node) => {
      if (
        ts.isStringLiteralLike(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      )
        parts.push(node.text);
      ts.forEachChild(node, visit);
    };
    visit(source);
    strings.set(file, parts.join("\n"));
  }
  return strings;
}

/**
 * A keyframe name as a whole word. Hyphens and letters continue a name, so
 * `portal-in` is not found inside `developer-portal-index`; an underscore
 * does not, because Tailwind writes `animate-[portal-in_240ms_both]`.
 */
const named = (name: string) =>
  new RegExp(`(?<![A-Za-z0-9-])${name}(?![A-Za-z0-9-])`, "g");

const keyframesIn = (css: string) =>
  [...css.matchAll(/@keyframes\s+([\w-]+)\s*\{/g)].map((match) => match[1]);

/** The innermost rules of a sheet, so a rule inside `@media` is found too. */
function rules(css: string) {
  const found: { selectors: string[]; body: string }[] = [];
  for (const [, prelude, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const selectors: string[] = [];
    let depth = 0;
    let current = "";
    // Commas inside :where() or :has() do not end a selector.
    for (const char of prelude.split(";").at(-1) ?? "") {
      if (char === "(") depth++;
      if (char === ")") depth--;
      if (char === "," && depth === 0) {
        selectors.push(current);
        current = "";
      } else current += char;
    }
    selectors.push(current);
    found.push({
      selectors: selectors.map((one) => one.trim().replace(/\s+/g, " ")),
      body,
    });
  }
  return found;
}

/** The values of a rule's `animation` and `animation-name` declarations. */
const animations = (body: string) =>
  body
    .split(";")
    .map((declaration) =>
      /^\s*animation(?:-name)?\s*:([\s\S]*)$/.exec(declaration),
    )
    .filter((match) => match !== null)
    .map((match) => match[1].replace(/!important/, "").trim());

test("no route renders through a template", async () => {
  // A layout stays mounted across navigations; a template is mounted again on
  // every one, and the only thing that shows is the entrance it replays.
  assert.deepEqual(await sources("src/app", /(^|[\\/])template\.[jt]sx?$/), []);
});

test("the page entrances that were removed stay removed", async () => {
  // Each of these brought part of a page in from transparent on first paint:
  // the route's wait state and a game's tab panel (game-tab-in), the developer
  // portal's page and its cards and the wallet's minerals (portal-in,
  // portal-card-in), the search results, their entries, a list's items and
  // the search page's side rail (catalog-panel-in, catalog-rail-in), and a
  // profile's status bubble (profile-thought-in). A keyframe that comes back
  // under one of these names is one of them coming back.
  const removed = [
    "game-tab-in",
    "portal-in",
    "portal-card-in",
    "catalog-panel-in",
    "catalog-rail-in",
    "profile-thought-in",
  ];
  const found: string[] = [];
  for (const texts of [await stylesheets(), await scriptStrings()])
    for (const [file, text] of texts)
      for (const name of removed)
        if (named(name).test(text)) found.push(`${file}: ${name}`);
  assert.deepEqual(found, []);
});

test("no keyframe outlives its last animation", async () => {
  // Removing an entrance means removing its keyframe. One left behind with no
  // user is dead code, and when it starts from opacity 0 it is a page fade
  // waiting for the next person who reaches for one.
  const sheets = await stylesheets();
  const strings = await scriptStrings();
  const css = [...sheets.values()].join("\n");
  const script = [...strings.values()].join("\n");
  const orphans: string[] = [];
  for (const [file, sheet] of sheets)
    for (const name of keyframesIn(sheet)) {
      const definitions = keyframesIn(css).filter((one) => one === name);
      const uses =
        (css.match(named(name))?.length ?? 0) -
        definitions.length +
        (script.match(named(name))?.length ?? 0);
      if (uses === 0) orphans.push(`${file}: @keyframes ${name}`);
    }
  assert.deepEqual(orphans, []);
});

test("the parts of a page that rose in with it stay still", async () => {
  // The selectors whose entrance was taken away, each with the only motion it
  // may keep. The keyframes some of them used (catalog-hero-in,
  // catalog-chip-in) are still there for what opens on demand (the phone
  // search sheet, a list's add-game row), so the guard is on the selector.
  const still = new Map<string, string[]>([
    // The search page's hero, its filter chips, its results and side rail.
    [".catalog-search-hero", []],
    [".catalog-active-filters button", []],
    [".catalog-results-panel", []],
    [".catalog-result-entry", []],
    [".catalog-context-rail", []],
    // A game page's tab panel mounts with the page and with a ?tab= link.
    [".game-tab-panel", []],
    // A list's items, staggered on first paint.
    [".list-items-grid .ranked-list-item", []],
    // A profile's status bubble keeps its slow idle float, which starts
    // after the page is shown and never from transparent.
    [".profile-thought-bubble", ["profile-thought-float"]],
  ]);
  const sheets = await stylesheets();
  const keyframes = keyframesIn([...sheets.values()].join("\n"));
  const moving: string[] = [];
  for (const [file, sheet] of sheets)
    for (const rule of rules(sheet))
      for (const selector of rule.selectors) {
        const allowed = still.get(selector);
        if (!allowed) continue;
        for (const value of animations(rule.body))
          for (const name of keyframes)
            if (named(name).test(value) && !allowed.includes(name))
              moving.push(`${file}: ${selector} { animation: ${name} }`);
      }
  assert.deepEqual(moving, []);
});

test("a control already pressed when the page renders does not pop", async () => {
  // The pop confirms a press. On a toggle that is simply pressed (liked,
  // played, the active view) it played on every load, so it waits for the
  // control the person is on.
  const unfocused: string[] = [];
  for (const [file, sheet] of await stylesheets())
    for (const rule of rules(sheet))
      for (const selector of rule.selectors)
        if (
          /aria-pressed="?true"?/.test(selector) &&
          animations(rule.body).some((value) => value !== "none") &&
          !selector.includes(":focus")
        )
          unfocused.push(`${file}: ${selector}`);
  assert.deepEqual(unfocused, []);
});

test("a thread's loading placeholders come in with the page, still", async () => {
  // A comment someone has just sent rises into its thread, which is the
  // person's own action. The pair that holds a thread's place while it loads
  // is the page's: it is drawn with `loading`, its marker, and that one
  // never takes the rise.
  const parts = await read(
    "src/features/comments/components/comment-parts.tsx",
  );
  assert.match(
    parts,
    /!loading &&\s*"animate-\[review-panel-in_var\(--motion-enter\)_var\(--ease-out\)_both\]"/,
  );
  assert.equal(parts.match(/animate-\[review-panel-in/g)?.length, 1);
  for (const file of [
    "src/features/comments/components/content-comments.tsx",
    "src/features/comments/components/profile-comments.tsx",
  ]) {
    const source = await read(file);
    assert.equal(
      source.match(/<PendingComment lang=\{lang\} loading \/>/g)?.length,
      2,
      file,
    );
    assert.doesNotMatch(source, /<PendingComment lang=\{lang\} \/>/, file);
  }
  // No stylesheet animates the placeholder any more.
  for (const [file, sheet] of await stylesheets())
    assert.doesNotMatch(sheet, /\.profile-comment-pending/, file);
});

test("server HTML painted with the page is the final frame, not a first one", async () => {
  // Reveal used to send its rows at opacity 0 and fade them in on hydration;
  // the feeds still wrap their entries in it.
  const row = renderToStaticMarkup(
    createElement(
      Reveal,
      // The children go in as the third argument, which the props type
      // cannot see.
      { as: "li", index: 4 } as Parameters<typeof Reveal>[0],
      "row",
    ),
  );
  assert.equal(row, "<li>row</li>");

  // The components the sweep stilled. Each is part of a page's first paint,
  // so none starts from transparent or staggers in.
  for (const file of [
    "src/features/connections/components/connection-card.tsx",
    "src/features/connections/components/steam-playing-card.tsx",
    "src/features/connections/components/twitch-live-card.tsx",
    "src/features/arcade/components/portal/arcade-screen.tsx",
    "src/features/developers/components/portal/portal-shell.tsx",
    "src/features/developers/components/portal/apps-grid.tsx",
    "src/features/wallet/components/wallet-workspace.tsx",
    "src/features/wallet/components/next-draw.tsx",
    "src/features/wallet/components/mineral-art.tsx",
  ]) {
    const text = await read(file);
    assert.doesNotMatch(text, /initial=\{[^}]*opacity:\s*0(?![.\d])/, file);
    assert.doesNotMatch(text, /animate-\[[\w-]+-in_/, file);
    assert.doesNotMatch(text, /animationDelay/, file);
  }
});

/**
 * Elements keyed on the address that also animate.
 *
 * A key read from `usePathname()` mounts the element again on every
 * navigation, which is how a page frame replays its entrance (the developer
 * portal's `<main>` did, keyed on `portalFrameKey(pathname)`). The address is
 * whatever `usePathname()` returns, anything derived from it, and anything
 * called `pathname`. A plain element or a Motion element keyed on it is a
 * frame remounted for its entrance; a component keyed on it to reset its own
 * state is fine as long as it carries no motion.
 */
function addressKeyedAnimations(file: string, text: string) {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const address = new Set(["pathname"]);
  const readsAddress = (node: ts.Node): boolean =>
    (ts.isIdentifier(node) && address.has(node.text)) ||
    (ts.isCallExpression(node) &&
      node.expression.getText(source) === "usePathname") ||
    (ts.forEachChild(node, readsAddress) ?? false);
  const bound = (name: ts.BindingName): string[] =>
    ts.isIdentifier(name)
      ? [name.text]
      : name.elements.flatMap((element) =>
          ts.isBindingElement(element) ? bound(element.name) : [],
        );

  const declarations: ts.VariableDeclaration[] = [];
  const collect = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node)) declarations.push(node);
    ts.forEachChild(node, collect);
  };
  collect(source);
  for (let grew = true; grew;) {
    grew = false;
    for (const declaration of declarations)
      if (declaration.initializer && readsAddress(declaration.initializer))
        for (const name of bound(declaration.name))
          if (!address.has(name)) {
            address.add(name);
            grew = true;
          }
  }

  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attributes = node.attributes.properties.filter(ts.isJsxAttribute);
      const key = attributes.find(
        (attribute) => attribute.name.getText(source) === "key",
      );
      const tag = node.tagName.getText(source);
      if (
        key?.initializer &&
        readsAddress(key.initializer) &&
        (/^[a-z]/.test(tag) ||
          /^(motion|m)\./.test(tag) ||
          attributes.some(
            (attribute) =>
              ["initial", "animate", "exit", "variants"].includes(
                attribute.name.getText(source),
              ) || /animate-|animation/.test(attribute.getText(source)),
          ))
      ) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart());
        found.push(`${file}:${line + 1} <${tag} ${key.getText(source)}>`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test("the address check finds a route-keyed frame and lets a reset through", () => {
  // The portal's old frame, and a Motion fade keyed on a renamed address.
  assert.equal(
    addressKeyedAnimations(
      "frame.tsx",
      `const frameKey = (pathname: string) => pathname;
      export function Shell({ children }) {
        const pathname = usePathname();
        return <main key={frameKey(pathname)} className="min-w-0">{children}</main>;
      }`,
    ).length,
    1,
  );
  assert.equal(
    addressKeyedAnimations(
      "fade.tsx",
      `export function Fade({ children }) {
        const here = usePathname() ?? "/";
        const slot = here.split("/")[2];
        return <motion.div key={slot} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>{children}</motion.div>;
      }`,
    ).length,
    1,
  );
  // A form reset on navigation, and list items keyed on their own data.
  assert.deepEqual(
    addressKeyedAnimations(
      "reset.tsx",
      `export function Page({ items }) {
        const pathname = usePathname();
        return <>
          <Composer key={pathname} />
          <ul>{items.map((item) => <li key={item.href}>{item.label}</li>)}</ul>
        </>;
      }`,
    ),
    [],
  );
});

test("nothing keyed on the address animates", async () => {
  const found: string[] = [];
  for (const file of await sources("src", /\.tsx$/))
    found.push(...addressKeyedAnimations(file, await read(file)));
  assert.deepEqual(found, []);
});

test("the loops drawn with a page are the ambient decoration and the sign-in picture's pan, and they stay there", async () => {
  // The owner's exception of 2026-10-22: the decoration over the accent's
  // gradient (the sign-in pages, the welcome, Contato's panel) moves from
  // the page's first paint. It is allowed by name, as a loop that is never
  // an entrance (ambient-backdrop.test.mts holds its frames to that), and
  // only there: a page frame, a hero or a card that took these keyframes
  // would be a page moving because it rendered.
  //
  // The owner's request of 2026-10-24 adds one loop of the same kind: the
  // sign-in picture's slow pan (`ambient-pan`), under the same guards
  // (transform only, its first frame where the picture is drawn, stopped
  // by reduced motion; access-frame.test.mts holds it to that), on that
  // picture alone. Each loop keeps to its own component: the pan to
  // `AccessArtFill`, the decoration's loops to `AmbientBackdrop`.
  const loops = keyframesIn(
    [...(await stylesheets()).values()].join("\n"),
  ).filter((name) => name.startsWith("ambient-"));
  assert.ok(loops.length > 0);
  assert.ok(loops.includes("ambient-pan"));
  const home = (name: string) =>
    name === "ambient-pan"
      ? "src/features/auth/components/access-frame.tsx"
      : "src/components/shared/ambient-backdrop.tsx";
  const elsewhere: string[] = [];
  for (const texts of [await stylesheets(), await scriptStrings()])
    for (const [file, text] of texts)
      for (const name of loops)
        if (
          named(name).test(text) &&
          file !== "src/styles/motion.css" &&
          file !== home(name)
        )
          elsewhere.push(`${file}: ${name}`);
  assert.deepEqual(elsewhere, []);
});
