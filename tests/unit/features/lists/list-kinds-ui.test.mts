import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListPreviewCard } from "@/features/lists/components/list-preview-card";
import { DraftsWorkspace } from "@/features/drafts/components/drafts-workspace";
import type { DraftSummary } from "@/features/drafts/drafts";
import { commentContextEyebrow } from "@/features/comments/components/comment-context-card";
import type { CommentTarget } from "@/features/comments/comment-types";
import type { ListKind, TierShape } from "@/features/lists/lists-types";

/**
 * The pyramid and the bingo card (migration 0142) everywhere around their
 * boards: made from the same dialog as the other kinds, drawn as what they
 * are on a card, offered by every filter that names kinds, and named by
 * their own word wherever a list's kind is said.
 */

const source = (file: string) =>
  readFile(new URL(`../../../../src/${file}`, import.meta.url), "utf8");

/** Formatting taken out, so a rewrap does not fail an assertion. */
const flat = (text: string) => text.replace(/\s+/g, "");

function card(kind: ListKind, tierShape: TierShape = "ROWS") {
  return renderToStaticMarkup(
    createElement(ListPreviewCard, {
      list: {
        id: `list-${kind}-${tierShape}`,
        name: "Quadro",
        description: null,
        visibility: "PUBLIC" as const,
        kind,
        tierShape,
        bingoCells: kind === "BINGO" ? Array(25).fill(null) : undefined,
        count: 0,
      },
      covers: [],
      tierRows: kind === "TIERLIST" ? [] : undefined,
      lang: "pt-BR" as const,
    }),
  );
}

const modeOf = (html: string) => /data-mode="([^"]+)"/.exec(html)?.[1];

test("a card says which board it is, and only a collection fans covers", () => {
  const collection = card("COLLECTION");
  assert.equal(modeOf(collection), "collection");
  assert.match(collection, /list-preview-stack/);
  const rows = card("TIERLIST");
  assert.equal(modeOf(rows), "tierlist");
  const pyramid = card("TIERLIST", "PYRAMID");
  assert.equal(modeOf(pyramid), "pyramid");
  const bingo = card("BINGO");
  assert.equal(modeOf(bingo), "bingo");
  // A board is drawn as its own miniature, never as a stack of covers: a
  // card that fanned a bingo's games would say "a list" about a grid.
  for (const board of [rows, pyramid, bingo])
    assert.doesNotMatch(board, /list-preview-stack/);
  // Only the kind the shape belongs to reads it: a shape sent with a
  // collection by mistake still draws a collection.
  assert.equal(modeOf(card("COLLECTION", "PYRAMID")), "collection");
});

test("a list is made as one of four formats, the pyramid as a tier list of its shape", async () => {
  const form = await source("features/lists/components/create-list-form.tsx");
  for (const value of ["COLLECTION", "TIERLIST", "PYRAMID", "BINGO"])
    assert.match(form, new RegExp(`<RadioGroupItem value="${value}"`));
  // The API has no PYRAMID kind: a pyramid is kind TIERLIST with the shape.
  assert.match(
    flat(form),
    /kind:format==="PYRAMID"\?"TIERLIST":format,\.\.\.\(format==="PYRAMID"\?\{tier_shape:"PYRAMID"\}:\{\}\)/,
  );
  // Ranking stays a collection's alone.
  assert.match(flat(form), /ranked:format==="COLLECTION"&&ranked/);
  assert.match(flat(form), /\{format==="COLLECTION"&&\(<ListRankSwitch/);
  // Every board opens in its editor, as a tier list did.
  assert.match(flat(form), /format!=="COLLECTION"\|\|asDraft/);
  // One under another on a phone, two by two from 621px.
  assert.match(form, /className="m-0 grid gap-2 border-0 p-0 sm:grid-cols-2"/);
  for (const words of [
    "Só 15 vagas: 1 no topo, 5 na base. Cada escolha conta.",
    "Only 15 spots: 1 at the top, 5 at the base. Every pick counts.",
    "Solo 15 lugares: 1 arriba, 5 en la base. Cada elección cuenta.",
    "Uma cartela 5x5 de jogos para os amigos marcarem.",
    "A 5x5 card of games for your friends to mark.",
    "Un cartón de 5x5 con juegos para que tus amigos marquen.",
  ])
    assert.ok(form.includes(words), `the form lost "${words}"`);
  assert.match(form, /<Pyramid size=\{17\}/);
  assert.match(form, /<Grid3x3 size=\{17\}/);
});

test("the tierlist's card never ends on a letter alone", async () => {
  const form = await source("features/lists/components/create-list-form.tsx");
  // Two by two at 1440 the card's words have 147px, and the Portuguese
  // broke as "Arraste os jogos da / biblioteca para tiers de S a / D.":
  // the range is joined by no-break spaces in every language, so the line
  // breaker takes it as one word wherever the card is, and the Portuguese
  // lost its "os" to fit two lines there.
  for (const words of [
    "Arraste jogos da biblioteca para tiers de S\\u00a0a\\u00a0D.",
    "Drag your library games into tiers from S\\u00a0to\\u00a0D.",
    "Arrastra los juegos de la biblioteca a tiers de S\\u00a0a\\u00a0D.",
  ])
    assert.ok(form.includes(words), `the form lost "${words}"`);
  assert.doesNotMatch(form, /\bS (?:a|to) D\b/);
});

test("a draft's count is never cut: its pill steps aside for it, as the word of who sees a list does", () => {
  const render = (draft: boolean, count = 5) =>
    renderToStaticMarkup(
      createElement(ListPreviewCard, {
        list: {
          id: `list-draft-${draft}`,
          name: "Bingo rascunho",
          description: null,
          visibility: "PRIVATE" as const,
          kind: "BINGO" as const,
          bingoCells: Array(25).fill(null),
          count,
          draft,
        },
        covers: [],
        lang: "pt-BR" as const,
      }),
    );
  const classesOf = (html: string, pattern: RegExp) =>
    (pattern.exec(html)?.[1] ?? "").split(" ");
  // Two to a row on a 390px phone the card is 175px, and a draft's count
  // was cut to "5." beside "Rascunho": it never shrinks now.
  const count = classesOf(render(true), /<span class="([^"]*)">5 jogos</);
  assert.ok(count.includes("flex-none"), "the draft's count can shrink");
  assert.ok(!count.some((name) => /truncate|min-w-0/.test(name)));
  // A published list's line may also hold the report flag and the staff's
  // shield, and a whole count ran under the heart on the home's narrow
  // cards: it is cut there, as it was.
  const published = classesOf(render(false), /<span class="([^"]*)">5 jogos</);
  assert.ok(published.includes("min-w-0") && published.includes("truncate"));
  assert.ok(!published.includes("flex-none"));
  // One game is "1 jogo", not "1 jogos".
  assert.match(render(false, 1), />1 jogo</);
  const html = render(true);
  // The pill whole from 224px, its word for screen readers under it...
  const pill = classesOf(
    html,
    /<span class="([^"]*\baward-preview-draft\b[^"]*)">Rascunho<\/span>/,
  );
  assert.ok(pill.includes("flex-none"));
  assert.ok(pill.includes("@max-[14rem]/facts:sr-only"));
  // ...and the drafts' mark in its place from 168px to 224px, under which
  // the count stands alone, as it does beside a published list's mark.
  const mark = classesOf(
    html,
    /Rascunho<\/span><svg[^>]*class="([^"]*lucide-file-pen[^"]*)"/,
  );
  for (const name of [
    "hidden",
    "flex-none",
    "@min-[10.5rem]/facts:@max-[14rem]/facts:block",
  ])
    assert.ok(mark.includes(name), `the draft's mark lost ${name}`);
  assert.match(render(false), /@max-\[10\.5rem\]\/facts:sr-only/);
});

test("the settings offer the ranking switch to a collection only", async () => {
  const controls = await source(
    "features/lists/components/list-owner-controls.tsx",
  );
  assert.match(
    flat(controls),
    /constrankable=\(list\.kind\?\?"COLLECTION"\)==="COLLECTION";/,
  );
  assert.match(flat(controls), /\{rankable&&\(<ListRankSwitch/);
});

test("every filter that names kinds offers the bingo card, and pyramids come with tier lists", async () => {
  const [collection, byUsername, workspace, blocks, search] = await Promise.all(
    [
      source("features/lists/components/lists-collection.tsx"),
      source("features/lists/components/lists-by-username.tsx"),
      source("features/lists/components/lists-owner-workspace.tsx"),
      source("features/profile/studio/block-forms.tsx"),
      source("features/catalog/components/entity-search-client.tsx"),
    ],
  );
  assert.match(
    flat(collection),
    /\{value:"BINGO"asconst,label:"Bingo",icon:Grid3x3\}/,
  );
  // A link with ?mode=BINGO opens on it.
  assert.match(
    collection,
    /\["RANKED", "COLLECTION", "TIERLIST", "BINGO"\]\.includes\(mode/,
  );
  for (const page of [byUsername, workspace])
    assert.match(flat(page), /"COLLECTION","TIERLIST","BINGO",\]\);/);
  assert.match(flat(blocks), /value:"BINGO",icon:Grid3x3,/);
  // No filter offers a pyramid of its own: it is a tier list.
  for (const file of [collection, byUsername, workspace, blocks])
    assert.doesNotMatch(file, /"PYRAMID"/);
  // The search's Lists tab holds the bingo cards with the collections, as
  // its count does; the Tierlists tab keeps asking for tier lists.
  assert.match(
    search,
    /kind: scope === "tierlists" \? "TIERLIST" : "COLLECTION,BINGO"/,
  );
});

test("the add-to-list picker shows a card as a bingo, and a full one closed with its reason", async () => {
  const picker = await source(
    "features/lists/components/add-game-to-list-dialog.tsx",
  );
  assert.match(picker, /kind\?: "COLLECTION" \| "RANKED" \| "BINGO";/);
  // Full is 24 games, and only for adding: a game on a full card can still
  // be taken off it.
  assert.match(
    flat(picker),
    /list\.kind==="BINGO"&&!list\.containsGame&&\(list\.count\?\?0\)>=BINGO_GAMES/,
  );
  // Closed rather than disabled, so it stays reachable with its reason, and
  // pressing it writes nothing.
  assert.match(picker, /aria-disabled=\{full \|\| undefined\}/);
  assert.match(picker, /data-full=\{full \|\| undefined\}/);
  assert.match(
    flat(picker),
    /if\(rows\[list\.id\]==="saving"\|\|creating\|\|cardFull\(list\)\)return;/,
  );
  for (const words of ["Cartela cheia", "Card full", "Cartón lleno"])
    assert.ok(picker.includes(words), `the picker lost "${words}"`);
  // A card filled since the picker opened is refused with its reason, and
  // its row closes rather than offering the same refusal again.
  assert.match(picker, /result\.error\.extra\.reason === "card_full"/);
  assert.match(flat(picker), /count:full\?BINGO_GAMES:list\.count/);
});

test("drafts name a pyramid and a bingo card by what they will be", () => {
  const draft = (
    id: string,
    list_kind: ListKind,
    list_tier_shape: TierShape = "ROWS",
  ): DraftSummary => ({
    kind: "list",
    id,
    public_id: `p${id}`,
    title: `Rascunho ${id}`,
    updated_at: "2026-10-30T00:00:00.000Z",
    game: null,
    list_kind,
    list_tier_shape,
    image_url: null,
  });
  const html = renderToStaticMarkup(
    createElement(DraftsWorkspace, {
      lang: "pt-BR" as const,
      initial: {
        data: [
          draft("1", "COLLECTION"),
          draft("2", "TIERLIST"),
          draft("3", "TIERLIST", "PYRAMID"),
          draft("4", "BINGO"),
        ],
        counts: { list: 4 },
        matching: 4,
        has_more: false,
      },
    }),
  );
  const rows = [...html.matchAll(/<small>(.*?)<\/small>/g)].map((match) =>
    match[1].replace(/<[^>]+>/g, ""),
  );
  assert.deepEqual(rows, ["Lista", "Tierlist", "Pirâmide", "Bingo"]);
});

test("a comment's context names a bingo card as one", () => {
  const target = (variant: CommentTarget["variant"]): CommentTarget => ({
    on: "list",
    id: "list",
    public_id: "list",
    path: "lists/list",
    variant,
    title: "Quadro",
    game: null,
    thumbnail_url: null,
    contains_spoilers: false,
    sensitive: false,
    comments_scope: "EVERYONE",
    author: {
      id: "a",
      username: "ana",
      display_name: null,
      avatar_url: null,
      verified: false,
      comment_scope: "EVERYONE",
    },
    viewer_follows_author: false,
  });
  assert.equal(commentContextEyebrow(target("bingo"), "pt-BR"), "Bingo");
  assert.equal(commentContextEyebrow(target("tierlist"), "en"), "Tier list");
  assert.equal(commentContextEyebrow(target("collection"), "pt-BR"), "Lista");
});

test("moderation, the year page and the create menu name the new kinds", async () => {
  const [report, year, quick, byUsername] = await Promise.all([
    source("features/moderation/components/report-target.tsx"),
    source("app/[lang]/(platform)/u/[username]/year/[year]/page.tsx"),
    source("components/layout/quick-create-action.tsx"),
    source("features/lists/components/lists-by-username.tsx"),
  ]);
  assert.match(flat(report), /target\.list_kind==="BINGO"\?"Bingo"/);
  assert.match(
    flat(year),
    /list\.tier_shape==="PYRAMID"\?tri\(lang,"Pirâmide","Pyramid","Pirámide"\)/,
  );
  assert.match(flat(year), /list\.kind==="BINGO"\?"Bingo"/);
  for (const words of [
    "Monte uma coleção, ranking, tierlist, pirâmide ou bingo",
    "Build a collection, ranking, tier list, pyramid, or bingo card",
    "Crea una colección, ranking, tierlist, pirámide o bingo",
  ])
    assert.ok(quick.includes(words), `the create menu lost "${words}"`);
  assert.match(byUsername, /tierlists e bingos publicados/);
});
