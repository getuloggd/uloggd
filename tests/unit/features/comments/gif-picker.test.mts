import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  GIF_HOME,
  GifPicker,
  GifViewBar,
  gifBackLabel,
  gifSearch,
  gifTile,
  gifTyped,
  gifUndoable,
  gifViewName,
  type GifView,
} from "@/features/comments/components/gif-picker";
import { klipyCategories } from "@/integrations/klipy/klipy-client";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The GIF picker's way around (docs/architecture/rich-text.md, "GIFs in
 * comments"): a tile, or what is typed, opens a view, and the row over its
 * results names it beside the way back to the tiles, as Discord's picker
 * does ("← Favoritos" there; the owner asked for it, 2026-10-26). Going
 * back is the tiles with the box empty, drawn from the categories already
 * held, so KLIPY is not asked again.
 */

const clean = (html: string) => html.replace(/<!-- -->/g, "");

const CHEFE: GifView = {
  kind: "search",
  q: "chefe final",
  name: "Chefe final",
};

const LANGS: UiLang[] = ["pt-BR", "en", "es"];

function bar(view: GifView, lang: UiLang = "pt-BR") {
  return clean(
    renderToStaticMarkup(
      createElement(GifViewBar, { view, lang, onBack: () => {} }),
    ),
  );
}

test("a tile opens its view, a category with its search in the box", () => {
  const trending = gifTile({ kind: "trending" });
  assert.deepEqual(trending, { term: "", view: { kind: "trending" } });
  const category = gifTile(CHEFE);
  assert.equal(category.term, "chefe final");
  assert.equal(category.view, CHEFE);
  // The box holds the category's own search: nothing new to ask once
  // typing would have rested.
  assert.equal(gifSearch(category), category);
  assert.ok(gifUndoable(trending) && gifUndoable(category));
});

test("going back is the tiles with the box empty, so nothing is asked again", () => {
  assert.deepEqual(GIF_HOME, { term: "", view: { kind: "home" } });
  assert.equal(gifUndoable(GIF_HOME), false);
  // Once back, the search the tile put in the box is gone: the rest after
  // typing has nothing to ask KLIPY for.
  assert.equal(gifSearch(GIF_HOME), GIF_HOME);
  // Had the tiles kept the category's term, the rest would have opened the
  // category again.
  const kept = { term: "chefe final", view: GIF_HOME.view };
  assert.deepEqual(gifSearch(kept).view, { kind: "search", q: "chefe final" });
});

test("typing over a view keeps it until the search is asked for, and emptying the box is the tiles", () => {
  const category = gifTile(CHEFE);
  const typing = gifTyped(category, "chefe");
  assert.equal(typing.term, "chefe");
  assert.equal(typing.view, CHEFE, "the category shows until typing rests");
  const searched = gifSearch(typing);
  // What was typed is a search of its own, named by its words.
  assert.deepEqual(searched.view, { kind: "search", q: "chefe" });
  assert.equal(gifViewName(searched.view, "pt-BR"), "chefe");
  assert.equal(gifSearch(searched), searched);
  // Spaces alone are an empty box.
  assert.deepEqual(gifTyped(searched, "  ").view, GIF_HOME.view);
  assert.equal(gifSearch(gifTyped(GIF_HOME, " ")).view, GIF_HOME.view);
});

test("the open view is named by its tile's words or what was typed", () => {
  assert.equal(gifViewName(GIF_HOME.view, "pt-BR"), null);
  assert.deepEqual(
    LANGS.map((lang) => gifViewName({ kind: "trending" }, lang)),
    ["Em alta", "Trending", "Tendencias"],
  );
  // A category by the name KLIPY gives it in the reader's language, not
  // its search.
  assert.equal(gifViewName(CHEFE, "en"), "Chefe final");
  assert.equal(gifViewName({ kind: "search", q: "boss" }, "en"), "boss");
});

test("the way back is named in three languages, with the site's tooltip and icon button", async () => {
  assert.deepEqual(LANGS.map(gifBackLabel), [
    "Voltar às categorias",
    "Back to categories",
    "Volver a las categorías",
  ]);
  for (const lang of LANGS) {
    const html = bar(CHEFE, lang);
    const button = /<button\b[^>]*>/.exec(html)?.[0] ?? "";
    assert.match(button, new RegExp(`aria-label="${gifBackLabel(lang)}"`));
    assert.match(button, /type="button"/);
    assert.match(button, /\sdata-ui="/);
    // The site's small icon button, 40px under a finger.
    assert.match(button, /\bsize-8\b/);
    assert.match(button, /pointer-coarse:size-10/);
    assert.doesNotMatch(html, /\stitle=/);
    // The name beside it, cut short rather than pushing the picker wider.
    assert.match(
      html,
      /<h3 class="[^"]*\bmin-w-0\b[^"]*">[\s\S]*?<span class="min-w-0 truncate">Chefe final<\/span><\/h3>/,
    );
  }
  assert.match(bar({ kind: "trending" }, "es"), />Tendencias<\/span><\/h3>/);
  // The tiles have no way back.
  assert.equal(bar(GIF_HOME.view), "");
  const source = await readFile(
    path.join(process.cwd(), "src/features/comments/components/gif-picker.tsx"),
    "utf8",
  );
  assert.match(source, /<Tooltip label=\{back\}>/);
  assert.match(source, /<ArrowLeft size=\{16\} aria-hidden \/>/);
});

test("the picker opens on the tiles, with no way back and nothing for Escape to undo", () => {
  const html = clean(
    renderToStaticMarkup(
      createElement(GifPicker, {
        lang: "pt-BR",
        autoFocus: false,
        onPick: () => {},
        onReady: () => {},
      }),
    ),
  );
  assert.doesNotMatch(html, /Voltar às categorias/);
  assert.doesNotMatch(html, /data-gif-view/);
  assert.doesNotMatch(html, /data-gif-escape/);
  assert.match(html, /<button[^>]*>.*?Em alta/);
});

test("the row over a view sits outside what scrolls, between the search row and the results", async () => {
  const source = await readFile(
    path.join(process.cwd(), "src/features/comments/components/gif-picker.tsx"),
    "utf8",
  );
  assert.match(
    source,
    /<PoweredByKlipy \/>\s*<\/div>\s*<GifViewBar view=\{view\} lang=\{lang\} onBack=\{\(\) => show\(GIF_HOME\)\} \/>\s*<div\s+ref=\{scroller\}/,
  );
  // Escape anywhere in the picker undoes first: the frame says so to the
  // popover, not only the box, and holds the focus a click on its name or
  // its gaps would otherwise give the popup, outside the picker.
  assert.match(
    source,
    /tabIndex=\{-1\}\s*className="col-start-1 row-start-1 flex min-h-0 flex-col focus:outline-none"\s*data-gif-escape=\{undoable \? "" : undefined\}\s*onKeyDown=\{escapeHome\}/,
  );
});

test("going back keeps the categories already loaded, without asking KLIPY again", async () => {
  // The picker asks for the categories when it opens and again only for a
  // new language or a retry, never because the view changed.
  const source = await readFile(
    path.join(process.cwd(), "src/features/comments/components/gif-picker.tsx"),
    "utf8",
  );
  assert.match(
    source,
    /klipyCategories\(\{ lang \}\)[\s\S]*?\n {2}\}, \[lang, attempt\]\);/,
  );
  // And the client keeps them while the page is open: a second opening of
  // the tiles is not a second call.
  const realFetch = globalThis.fetch;
  const realKey = process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
  let calls = 0;
  process.env.NEXT_PUBLIC_KLIPY_APP_KEY = "test-klipy-key";
  globalThis.fetch = (async () => {
    calls += 1;
    return Response.json({
      result: true,
      data: {
        categories: [{ category: "Chefe final", query: "chefe final" }],
      },
    });
  }) as typeof fetch;
  try {
    const first = await klipyCategories({ lang: "pt-BR" });
    const again = await klipyCategories({ lang: "pt-BR" });
    assert.equal(calls, 1);
    assert.equal(again, first);
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
    else process.env.NEXT_PUBLIC_KLIPY_APP_KEY = realKey;
  }
});
