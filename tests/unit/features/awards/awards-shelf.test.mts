import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * Somebody's awards shelf shows published editions only (2026-10-24). The
 * owner: "não faz sentido na premiações ter esse rascunhos sendo que já tem
 * página dos rascunhos e premiações está lá". The owner's "Status" select
 * (Todos, Publicadas, Rascunhos) and the hero's "Rascunhos" number are gone,
 * and an owner whose editions are all drafts is pointed at the drafts page
 * instead of being told they never made one.
 */

// The cards bring stylesheets, which Node cannot read.
createRequire(import.meta.url).extensions[".css"] = (module) => {
  module.exports = {};
};
const { AwardsCollection } =
  await import("@/features/awards/components/awards-collection");

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

function render(node: ReactNode) {
  return renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: router }, node),
  );
}

/** An empty shelf, as the page draws it with nothing published. */
function emptyShelf(lang: UiLang, owner: boolean, drafts: number) {
  return render(
    createElement(AwardsCollection, {
      lang,
      username: "ana",
      owner,
      heading: "Premiações",
      initial: { data: [], has_more: false, matching: 0 },
      grandTotal: 0,
      drafts,
    }),
  );
}

const read = (file: string) => readFile(file, "utf8");

test("an owner with drafts and nothing published is sent to the drafts page", () => {
  for (const [lang, said, link] of [
    [
      "pt-BR",
      "Você ainda não publicou nenhuma premiação. As que você começou estão nos ",
      "seus rascunhos",
    ],
    [
      "en",
      "You have not published any awards yet. The ones you started are in ",
      "your drafts",
    ],
    [
      "es",
      "Todavía no publicaste ningún premio. Los que empezaste están en ",
      "tus borradores",
    ],
  ] as const) {
    const html = emptyShelf(lang, true, 2);
    assert.ok(
      html.includes(
        `<p class="lists-search-empty">${said}<a class="text-link" href="/${lang}/drafts">${link}</a>.</p>`,
      ),
      `${lang}: ${html}`,
    );
    // Not "you never made one": they did, and they wait elsewhere.
    assert.doesNotMatch(
      html,
      /ainda não criou|have not made any|no creaste/,
      lang,
    );
  }
});

test("an owner with nothing at all, and a visitor, keep their own words", () => {
  const nothing = emptyShelf("pt-BR", true, 0);
  assert.match(
    nothing,
    /Você ainda não criou uma premiação\. Comece pelo botão acima\./,
  );
  assert.doesNotMatch(nothing, /\/drafts"/);
  // A visitor never hears about drafts, whatever the count says.
  const visitor = emptyShelf("pt-BR", false, 3);
  assert.match(visitor, /Nenhuma premiação publicada ainda\./);
  assert.doesNotMatch(visitor, /\/drafts"|rascunho/i);
});

test("the shelf orders and searches; it has no status select and no drafts", async () => {
  const html = emptyShelf("pt-BR", true, 2);
  // The order is the panel's one select, for the owner as for anybody.
  assert.equal(html.match(/role="combobox"/g)?.length, 1, html);
  assert.match(html, /aria-label="Ordenar"/);
  assert.doesNotMatch(html, /aria-label="(?:Status|Estado)"/);

  const collection = await read(
    "src/features/awards/components/awards-collection.tsx",
  );
  assert.doesNotMatch(collection, /"DRAFT"|"ALL"|statusOptions|FilePen/);
  assert.doesNotMatch(collection, /"Rascunhos",\s*"Drafts",\s*"Borradores"/);
  // Every page of the shelf asks for published editions, unconditionally:
  // no filter state decides the status any more.
  assert.match(collection, /\bstatus:\s*"PUBLISHED"/);
  assert.doesNotMatch(collection, /\b(?:next|filters|prev)\.status\b/);

  const shelf = await read("src/features/awards/components/awards-shelf.tsx");
  // The first page, rendered on the server, asks for the same.
  assert.match(shelf, /`\/awards\?[^`]*\bstatus=PUBLISHED\b[^`]*`/);
  // The hero has no "Rascunhos" number, and its editions and the shelf's
  // grand total are the published ones, for the owner too.
  assert.doesNotMatch(
    shelf,
    /tri\(\s*lang,\s*"Rascunhos"|FilePen|totals\.total\b/,
  );
  assert.match(shelf, /grandTotal=\{\s*totals\.published\s*\}/);
  // Its third number is its own, the public ones, not "Publicadas" again.
  assert.match(shelf, /"Públicas"[^}]*value:\s*totals\.public\b/);
  // Only the owner's empty shelf hears about drafts.
  assert.match(shelf, /drafts=\{\s*owner\s*\?\s*totals\.drafts\s*:\s*0\s*\}/);
});
