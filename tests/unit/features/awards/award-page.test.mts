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
import {
  PathnameContext,
  SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { StaffProvider } from "@/features/moderation/components/staff-context";
import { tabCountClass } from "@/components/ui/tabs";
import { statusPillClass } from "@/components/ui/status-pill";
import { listPreviewFrameClass } from "@/features/lists/components/list-preview-card";
import { cardNoteClass } from "@/components/shared/card-caption";
import type {
  AwardAnswer,
  AwardCategory,
  AwardPreview,
} from "@/features/awards/awards";

/**
 * An edition's page and its card (2026-10-20). The owner: the preview was
 * too small for its frame, the "2026 · Meus vencedores" eyebrow over the
 * title was tiny, and the categories' numbers had to be the site's count
 * badge, lilac with white text, rather than "01" in thin accent text.
 */

// The card and the page bring stylesheets, which Node cannot read; the
// components are loaded as CommonJS in this process.
createRequire(import.meta.url).extensions[".css"] = (module) => {
  module.exports = {};
};
const { AwardDetail } =
  await import("@/features/awards/components/award-detail");
const { AwardPreviewCard } =
  await import("@/features/awards/components/award-preview-card");
const { AwardDetailSkeleton } =
  await import("@/features/awards/components/award-skeleton");
const { AwardSettings } =
  await import("@/features/awards/components/award-settings");
// The rules and the descriptions are drawn by the lazy `RichText`, whose
// server drawing waits for the renderer: loaded before anything renders.
const { loadRichText } =
  await import("@/components/shared/rich-text/lazy-rich-text");
await loadRichText();

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

function render(node: ReactNode, search = "") {
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(
        PathnameContext.Provider,
        { value: "/pt-BR/awards/Award12345" },
        createElement(
          SearchParamsContext.Provider,
          { value: new URLSearchParams(search) as never },
          createElement(
            StaffProvider,
            { signedIn: true, viewerId: "reader" } as Parameters<
              typeof StaffProvider
            >[0],
            node,
          ),
        ),
      ),
    ),
  ).replace(/<!-- -->/g, "");
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const attr = (text: string) => text.replace(/&/g, "&amp;");

const category = (n: number, winner: number | null): AwardCategory => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  name: `Categoria ${n}`,
  description: "",
  max_nominees: 5,
  nominees: [n, n + 10, n + 20],
  winner,
});

function edition(
  overrides: Partial<AwardAnswer["data"]> = {},
  owned = false,
): AwardAnswer {
  const categories = [category(1, 11), category(2, null), category(3, 3)];
  return {
    data: {
      id: "a1",
      public_id: "Award12345",
      profile_id: "owner",
      version: 1,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-10-20T00:00:00.000Z",
      name: "The Erick Awards",
      year: 2026,
      mode: "PERSONAL",
      rules: "",
      source: "CATALOG",
      source_list_id: null,
      visibility: "PUBLIC",
      status: "PUBLISHED",
      categories,
      ...overrides,
    },
    owned,
    author: {
      id: "owner",
      username: "erereck",
      display_name: "erereck",
      avatar_url: null,
      verified: false,
      content_comment_scope: "EVERYONE",
    },
    social: {
      like_count: 0,
      liked_by_viewer: false,
      comment_count: 0,
      viewer_follows: false,
    },
    games: [1, 2, 3, 11, 12, 13, 21, 22, 23].map((id) => ({
      id,
      name: `Game ${String(id).padStart(2, "0")}`,
      slug: `game-${id}`,
      coverUrl: `/test-covers/${id}.jpg`,
    })),
    invalid_ids: [],
    source_list: null,
  };
}

const page = (answer: AwardAnswer, search = "") =>
  render(
    createElement(AwardDetail, {
      initial: answer,
      viewerId: answer.owned ? "owner" : "reader",
      lang: "pt-BR",
    }),
    search,
  );

test("an edition opens on its title, with no eyebrow over it", () => {
  const html = page(edition());
  // The header's first element is the title, as on a list's page.
  assert.match(
    html,
    /<header class="list-detail-header"><h1 class="[^"]*">The Erick Awards<\/h1>/,
  );
  // "Meus vencedores" is the default and says nothing; it was the eyebrow.
  assert.doesNotMatch(html, /Meus vencedores/);
  // The year is one of the facts now, beside the categories.
  assert.match(
    html,
    /<div class="list-detail-meta flex-wrap">[\s\S]*?2026<\/small>[\s\S]*?3 categorias<\/small>/,
  );
  // Of a year's games, the year is already in the source's line.
  const played = page(edition({ source: "PLAYED_YEAR" }));
  assert.equal(played.match(/2026/g)?.length, 1);
  assert.match(played, /Jogos registrados em 2026/);
});

test("a prediction and a draft say so in the site's status pill", () => {
  const pill = escape(attr(statusPillClass()));
  const predictions = page(edition({ mode: "PREDICTIONS" }));
  assert.match(
    predictions,
    new RegExp(
      `<span class="${pill}"><svg[^>]*>[\\s\\S]*?</svg>Previsões</span>`,
    ),
  );
  // Its winner is the owner's guess.
  assert.match(predictions, /Meu palpite/);
  assert.doesNotMatch(page(edition()), /Previsões/);
  const draft = page(edition({ status: "DRAFT" }, true));
  assert.match(
    draft,
    new RegExp(
      `<span class="${pill}"><svg[^>]*>[\\s\\S]*?</svg>Rascunho</span>`,
    ),
  );
  assert.doesNotMatch(draft, /awards-draft-chip/);
});

test("each category is numbered in the site's count badge, from 1", () => {
  const badge = (margin: string) =>
    escape(attr(tabCountClass({ className: margin })));
  const html = page(edition());
  for (const n of [1, 2, 3])
    assert.match(
      html,
      new RegExp(
        `<header class="[^"]*awards-category-header[^"]*"><span class="${badge("mt-0.75")}">${n}</span>`,
      ),
    );
  // The badge is the lilac one with white text, not thin accent text.
  assert.match(tabCountClass(), /\bbg-brand\b/);
  assert.match(tabCountClass(), /\btext-white\b/);
  assert.doesNotMatch(html, /awards-category-number|>0[1-3]</);
  // Beside the name's field in the editor.
  const editing = page(edition({}, true), "edit=1");
  assert.match(
    editing,
    new RegExp(
      `<header class="[^"]*awards-category-header[^"]*"><span class="${badge("mt-2.75")}">1</span>`,
    ),
  );
});

test("a reader sees each category's winner first; the editor keeps the alphabet", () => {
  const names = (html: string, from: string) =>
    [
      ...html
        .slice(html.indexOf(from))
        .matchAll(/class="awards-game-name[^"]*"[^>]*>(Game \d+)</g),
    ]
      .slice(0, 3)
      .map((match) => match[1]);
  const read = page(edition());
  assert.deepEqual(names(read, "Categoria 1"), [
    "Game 11",
    "Game 01",
    "Game 21",
  ]);
  assert.match(
    read,
    /<span class="awards-winner[^"]*"><svg[^>]*>[\s\S]*?<\/svg>Vencedor<\/span>/,
  );
  const editing = page(edition({}, true), "edit=1");
  assert.deepEqual(names(editing, 'value="Categoria 1"'), [
    "Game 01",
    "Game 11",
    "Game 21",
  ]);
});

test("the byline carries no level, even from an answer that still has one", () => {
  // The route still answers the author's standing for API clients, and it is
  // deprecated there; the site shows no level since 2026-10-21.
  const answer = edition();
  const html = page({
    ...answer,
    author: { ...answer.author, verified: true },
    standing: {
      level: 2,
      xp: 6,
      level_floor: 4,
      next_level_at: 9,
      sources: [],
    },
  } as AwardAnswer);
  // The link, then the verified mark, as `ListAuthor` draws them on a list's
  // page: nothing between the two.
  const byline = html.slice(
    html.indexOf('<span class="list-detail-author">'),
    html.indexOf('<div class="list-detail-meta'),
  );
  assert.match(
    byline,
    /^<span class="list-detail-author"><a [^>]*>[\s\S]*?por erereck<\/small><\/a><button class="verified-badge"/,
  );
  assert.doesNotMatch(html, /level-badge|N[íi]vel \d|detalhes de XP/);
});

test("the placeholder draws the page's header rows, without the eyebrow", () => {
  const html = render(createElement(AwardDetailSkeleton));
  assert.match(
    html,
    /<header class="list-detail-header" aria-hidden="true"><h1 class="[^"]*"><span class="skeleton-block/,
  );
  assert.match(html, /<div class="list-detail-meta flex-wrap">/);
});

const card = (overrides: Partial<AwardPreview> = {}) =>
  render(
    createElement(AwardPreviewCard, {
      award: {
        id: "33333333-3333-4333-8333-333333333333",
        public_id: "Award12345",
        name: "The Erick Awards",
        year: 2026,
        mode: "PERSONAL",
        status: "PUBLISHED",
        visibility: "PUBLIC",
        updated_at: "2026-10-20T00:00:00.000Z",
        rules: "",
        category_count: 9,
        winner_count: 2,
        author: {
          id: "owner",
          username: "erereck",
          display_name: "erereck",
          avatar_url: null,
          verified: false,
        },
        like_count: 0,
        liked_by_viewer: false,
        comment_count: 0,
        rows: [],
        ...overrides,
      },
      lang: "pt-BR",
    }),
  );

test("the card's picture is who won, numbered as the page numbers them", () => {
  const preview = (rows: AwardPreview["rows"]) => card({ rows });
  const cover = (id: number) => ({ id, url: `/test-covers/${id}.jpg` });
  const html = preview([
    { name: "Jogo do ano", winner: 1, covers: [cover(1), cover(2), cover(3)] },
    { name: "Narrativa", winner: null, covers: [cover(4), cover(5), cover(6)] },
    { name: "Vazia", winner: null, covers: [] },
  ]);
  // The list card's frame, so the shelf's placeholder is its size.
  assert.ok(html.includes(`class="${attr(listPreviewFrameClass)}`));
  // One cover for a winner; the field, two by two, while undecided; a
  // blank with no nominees. Each wears its number in the count badge.
  const badge = escape(
    attr(tabCountClass({ className: "absolute top-1 left-1" })),
  );
  for (const n of [1, 2, 3])
    assert.match(html, new RegExp(`<span class="${badge}">${n}</span>`));
  assert.match(html, /test-covers(?:\/|%2F)1\.jpg/);
  assert.doesNotMatch(html, /test-covers(?:\/|%2F)2\.jpg/);
  assert.match(
    html,
    /grid-cols-2 grid-rows-2[\s\S]*?test-covers(?:\/|%2F)4\.jpg[\s\S]*?test-covers(?:\/|%2F)6\.jpg/,
  );
  assert.match(html, /list-preview-blank border border-edge/);
  // No board: no tier stripe, no ring around a winner among nominees.
  assert.doesNotMatch(html, /--tier|inset-ring/);
  // With nothing to draw, the trophy across the frame.
  assert.match(
    preview([]),
    /list-preview-blank grid w-full place-items-center/,
  );
  // A category that was won, whose winner the catalogue has no picture
  // for: the reader leaves that cover out, but the row still names the
  // winner, so it is the blank cover with its number, not the field of
  // nominees as if nobody had won it.
  const pictureless = preview([
    { name: "Jogo do ano", winner: 7, covers: [cover(8), cover(9)] },
  ]);
  const cell = /<span class="([^"]*)">(.*?)<span class="[^"]*">1<\/span>/.exec(
    pictureless.slice(pictureless.indexOf("auto-fill")),
  );
  assert.ok(cell, "the category's cell");
  assert.match(cell[1], /list-preview-blank border border-edge/);
  assert.doesNotMatch(cell[1], /grid-cols-2/);
  assert.doesNotMatch(pictureless, /test-covers(?:\/|%2F)[89]\.jpg/);
  assert.match(pictureless, new RegExp(`<span class="${badge}">1</span>`));
});

/*
 * Phase 3 of the rich text rollout (docs/architecture/rich-text.md): an
 * edition's rules and a category's description are the caption dialect,
 * written in the compact field and drawn as rich text wherever they show,
 * never as their Markdown.
 */

/** Each `RichText` drawn: its classes and what it holds. */
const richTexts = (html: string) =>
  [
    ...html.matchAll(
      /<div data-rich-text="" class="([^"]*)">([\s\S]*?)<\/div>/g,
    ),
  ].map(([, classes, inner]) => ({
    classes: classes.replace(/&amp;/g, "&").split(" "),
    inner,
  }));

const read = (file: string) => readFile(file, "utf8");

test("an edition's rules and a category's description are drawn as rich text, in the look their paragraphs had", () => {
  const html = page(
    edition({
      rules: "Só jogos que **zerei**\n\nRemakes _contam_",
      categories: [
        { ...category(1, 11), description: "O **melhor** enredo" },
        category(2, null),
        category(3, 3),
      ],
    }),
  );
  const header = html.slice(
    html.indexOf('<header class="list-detail-header">'),
    html.indexOf("</header>"),
  );
  // The header's paragraph rule skips a rich text, so the text carries
  // its look: 620px at most, 8px above, 13px dim at 1.65.
  const [rules, ...others] = richTexts(header);
  assert.equal(others.length, 0);
  assert.equal(
    rules.inner,
    "<p>Só jogos que <strong>zerei</strong></p>\n<p>Remakes <em>contam</em></p>",
  );
  for (const token of [
    "mt-2",
    "max-w-155",
    "text-13",
    "leading-[1.65]",
    "text-dim",
  ])
    assert.ok(rules.classes.includes(token), token);
  const description = richTexts(html).find(({ inner }) =>
    inner.includes("enredo"),
  );
  assert.ok(description, "the category's description");
  assert.equal(description.inner, "<p>O <strong>melhor</strong> enredo</p>");
  for (const token of [
    "mt-1",
    "max-w-160",
    "text-13",
    "leading-normal",
    "text-muted",
  ])
    assert.ok(description.classes.includes(token), token);
  // The paragraphs keep the lines; nothing is pre-wrapped any more.
  assert.ok(!description.classes.includes("whitespace-pre-wrap"));
  assert.doesNotMatch(html, /\*\*|_contam_/);
  // No rules, no text under the author.
  const bare = page(edition());
  assert.equal(
    richTexts(bare.slice(bare.indexOf("<header"), bare.indexOf("</header>")))
      .length,
    0,
  );
});

test("the card draws the rules as rich text, cut at the note's two lines", () => {
  const html = card({ rules: "Só jogos que **zerei**\n\nRemakes contam" });
  const [note, ...others] = richTexts(html);
  assert.equal(others.length, 0);
  assert.equal(
    note.inner,
    "<p>Só jogos que <strong>zerei</strong></p>\n<p>Remakes contam</p>",
  );
  for (const token of cardNoteClass.split(" "))
    assert.ok(note.classes.includes(token), token);
  assert.doesNotMatch(html, /\*\*/);
  assert.equal(richTexts(card()).length, 0);
});

test("the rules and a category's description are written in the compact field", () => {
  // The settings, as both dialogs draw them: the field's own label, in
  // the look of the labels around it, over the caption's limit.
  for (const [lang, label] of [
    ["pt-BR", "Suas regras"],
    ["en", "Your rules"],
    ["es", "Tus reglas"],
  ] as const) {
    const settings = render(
      createElement(AwardSettings, {
        doc: { ...edition().data, rules: "Só **x**" },
        onChange() {},
        sourceName: null,
        onSourceName() {},
        lang,
      }),
    );
    const field =
      /<div data-compact-field="" class="[^"]*"><label id="([^"]+)-label" for="\1" class="[^"]*"><span class="text-13 font-medium text-muted">([^<]+)<\/span><\/label>/.exec(
        settings,
      );
    assert.ok(field, lang);
    assert.equal(field[2], label);
    assert.match(
      settings,
      new RegExp(
        `<textarea id="${escape(field[1])}" name="rules" [^>]*aria-labelledby="${escape(field[1])}-label"[^>]*rows="3">Só \\*\\*x\\*\\*</textarea>`,
      ),
    );
    // Counted as the database counts it: code points.
    assert.match(settings, />8\/5000<\/small>/);
  }

  // A category's description, named by a label only a screen reader
  // reads: an `aria-label` on the textarea would not reach the editor
  // that takes its place.
  const first = { ...category(1, 11), description: "O _melhor_" };
  const editing = page(
    edition({ categories: [first, category(2, null)] }, true),
    "edit=1",
  );
  const id = `award-category-${first.id}-description`;
  assert.match(
    editing,
    new RegExp(
      `<span id="${id}-label" hidden="">Descrição da categoria</span><div data-compact-field="" class="[^"]*\\bmt-2\\b`,
    ),
  );
  assert.match(
    editing,
    new RegExp(
      `<textarea id="${id}" [^>]*aria-labelledby="${id}-label"[^>]*rows="1">O _melhor_</textarea>`,
    ),
  );
  assert.doesNotMatch(editing, /aria-label="Descrição da categoria"/);
  assert.match(editing, />10\/1000<\/small>/);
  // Each category has its own.
  assert.equal(editing.match(/>Descrição da categoria</g)?.length, 2);
});

test("the forms send what the editors checked, and the share card the rules' words", async () => {
  // Both forms keep the edition in state and send it themselves, so each
  // takes the text from the field's checked save; a refused one sends
  // nothing.
  const create = await read("src/features/awards/components/award-create.tsx");
  assert.match(
    create,
    /rulesSave\.current\(\)[\s\S]*?if \(!rules\.ok\) return;[\s\S]*?parseAward\(\{\s*\.\.\.doc,\s*rules: rules\.text,/,
  );
  assert.match(create, /rulesSave=\{rulesSave\}/);
  const detail = await read("src/features/awards/components/award-detail.tsx");
  assert.match(
    detail,
    /settingsRulesSave\.current\(\)[\s\S]*?if \(!rules\.ok\) return;\s*setDoc\(\{\s*\.\.\.settingsDoc,\s*rules: rules\.text,/,
  );
  assert.match(detail, /rulesSave=\{settingsRulesSave\}/);
  assert.match(
    detail,
    /for \(const \[id, field\] of descriptionSaves\.current\) \{[\s\S]*?if \(!result\.ok\) return;[\s\S]*?setPending\(true\);[\s\S]*?description: descriptions\.get\(category\.id\) \?\? category\.description,[\s\S]*?api\.patch/,
  );
  assert.match(detail, /saveRef=\{save\}/);
  // The share card reads the words before the cut, so no marker shows and
  // none is left open by it.
  const og = await read(
    "src/app/[lang]/(platform)/awards/[id]/opengraph-image.tsx",
  );
  assert.match(
    og,
    /body: clamp\(markdownPlainText\(award\.rules, "caption"\), 140\)/,
  );
  assert.doesNotMatch(og, /clamp\(award\.rules/);
});
