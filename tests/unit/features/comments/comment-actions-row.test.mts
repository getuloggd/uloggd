import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import type {
  CommentRow,
  CommentSource,
} from "@/features/comments/comment-types";
import {
  CommentBranch,
  type CommentMenuExtras,
} from "@/features/comments/components/comment-branch.tsx";
import { useCommentBlock } from "@/features/comments/components/comment-block.tsx";
import {
  commentActionWordClass,
  CommentLike,
  commentLikeWidthClass,
} from "@/features/comments/components/comment-parts.tsx";
import { useCommentThread } from "@/features/comments/components/use-comment-thread";

await loadRichText();

/**
 * The actions under a comment, one model on every surface (owner,
 * 2026-10-26: "não faz sentido ter o botão responder ali se logo abaixo ja
 * tem a caixa pra vc comentar, olha as incoerências e redundâncias"): the
 * like with its count, Responder where an answer is written in place, and
 * the more menu with everything else, each action once. Editar and Excluir
 * were buttons in the row after a divider under an item's comment, and the
 * opened comment drew another set again in a spread-out bar.
 *
 * The more menu's rows are drawn once it opens, so a rendering cannot list
 * them; the right-click menu's copies of them can (`data-context-menu-only`,
 * the same rows, `useCommentMenu`), and the source holds the rest.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const ROW = "src/features/comments/components/comment-branch.tsx";
const AUTHOR = "author-uuid";
const OWNER = "owner-uuid";

const row = (overrides: Partial<CommentRow> = {}): CommentRow => ({
  id: "c1",
  public_id: "RowComm001",
  parent_id: null,
  author_id: AUTHOR,
  body: "Um comentário",
  deleted_at: null,
  created_at: "2026-10-01T12:00:00.000Z",
  updated_at: "2026-10-01T12:00:00.000Z",
  username: "ana",
  display_name: "Ana",
  avatar_url: null,
  verified: false,
  like_count: 3,
  liked_by_viewer: false,
  contains_spoilers: false,
  removed_by_staff: false,
  gif: null,
  ...overrides,
});

const ITEM: CommentSource = { on: "review", id: "r1", ownerId: OWNER };
const WALL: CommentSource = { on: "profile", id: "dona", ownerId: OWNER };

/**
 * One comment drawn by a thread for `viewerId`, with the extra rows given or
 * those a hook of the surface's makes (`useExtras`).
 */
function draw(
  viewerId: string | null,
  source: CommentSource = ITEM,
  menuExtras?: CommentMenuExtras,
  useExtras: () => CommentMenuExtras | undefined = () => undefined,
) {
  const comment = row();
  function Branch() {
    const extras = useExtras() ?? menuExtras;
    const controller = useCommentThread({
      source,
      viewerId,
      lang: "pt-BR",
      rows: [comment],
      refresh: () => {},
    });
    return createElement(CommentBranch, {
      node: {
        id: comment.id,
        row: comment,
        level: 0,
        replies: [],
        foldAt: 0,
        folded: 0,
        continued: 0,
      },
      ctx: {
        controller,
        canReply: Boolean(viewerId),
        baseDepth: 0,
        menuExtras: extras,
        onOpen: () => {},
      },
    });
  }
  return renderToStaticMarkup(createElement(Branch)).replace(/<!-- -->/g, "");
}

/** The row under the comment, as drawn. */
const footer = (html: string) => {
  const found = /<footer[^>]*profile-comment-actions[\s\S]*?<\/footer>/.exec(
    html,
  );
  assert.ok(found, "the row is drawn");
  return found[0];
};

/** What the right-click menu is offered out of sight: kind and words. */
const hiddenActions = (html: string) => {
  const box =
    /<span hidden="" data-context-menu-only="">([\s\S]*?)<\/span>/.exec(
      html,
    )?.[1];
  return [
    ...(box ?? "").matchAll(
      /<button[^>]*data-context-action="(\w+)"[^>]*>([^<]*)<\/button>/g,
    ),
  ].map((match) => `${match[1]}:${match[2]}`);
};

/** The buttons on screen in the row, by their hook or their name. */
const shownButtons = (html: string) =>
  [
    ...footer(html)
      .replace(/<span hidden=""[\s\S]*?<\/span>/, "")
      .matchAll(/<button[^>]*>/g),
  ].map((match) => {
    const tag = match[0];
    return (
      /data-context-action="(\w+)"/.exec(tag)?.[1] ??
      /aria-label="([^"]+)"/.exec(tag)?.[1] ??
      tag
    );
  });

test("a thread's row is the like, Responder and the more menu, for its author too", () => {
  const html = draw(AUTHOR);
  assert.deepEqual(shownButtons(html), [
    "like",
    "reply",
    "Mais ações do comentário",
  ]);
  // Editar and Excluir are the menu's, not buttons in the row.
  assert.doesNotMatch(
    footer(html).replace(/<span hidden=""[\s\S]*?<\/span>/, ""),
    />Editar<|>Excluir</,
  );
  assert.deepEqual(hiddenActions(html), ["edit:Editar", "delete:Excluir"]);
});

test("each reader's menu holds what is theirs to do, once", () => {
  // Another reader: report it; on a wall the wall's own row follows.
  assert.deepEqual(hiddenActions(draw("reader-uuid")), [
    "report:Denunciar comentário",
  ]);
  const block: CommentMenuExtras = () => [
    {
      key: "block",
      label: "Bloquear usuário",
      icon: null,
      danger: true,
      context: "block",
      onSelect: () => {},
    },
  ];
  assert.deepEqual(hiddenActions(draw("reader-uuid", WALL, block)), [
    "report:Denunciar comentário",
    "block:Bloquear usuário",
  ]);
  // The item's owner may delete another reader's comment, and report it.
  assert.deepEqual(hiddenActions(draw(OWNER)), [
    "delete:Excluir",
    "report:Denunciar comentário",
  ]);
  // Signed out: the like as a count, no Responder, and the menu with only
  // "Abrir comentário" and "Copiar link", which the right-click menu has of
  // its own.
  const visitor = draw(null);
  assert.deepEqual(shownButtons(visitor), ["Mais ações do comentário"]);
  assert.match(footer(visitor), /aria-label="3 curtidas"/);
  assert.deepEqual(hiddenActions(visitor), []);
});

test("the out-of-sight copies are hidden from the page and the keyboard", () => {
  const html = draw(AUTHOR);
  assert.match(html, /<span hidden="" data-context-menu-only="">/);
  for (const button of html
    .match(/<span hidden="" data-context-menu-only="">[\s\S]*?<\/span>/)?.[0]
    .match(/<button[^>]*>/g) ?? [])
    assert.match(button, /tabindex="-1"/);
});

test("the menu is grouped, its destructive rows in the danger tone, and runs a row once it has closed", async () => {
  const source = await read(ROW);
  // Reaching it, its author's, another reader's, staff's: separators
  // between the groups that have rows.
  assert.match(
    source,
    /return \[reach, own, others, moderation\]\.filter\(\(group\) => group\.length\);/,
  );
  assert.match(source, /\{index > 0 && <DropdownMenu\.Separator \/>\}/);
  assert.match(source, /tone=\{action\.danger \? "danger" : undefined\}/);
  for (const key of ["delete", "moderate"])
    assert.match(
      source,
      new RegExp(`key: "${key}",[\\s\\S]{0,160}?danger: true,`),
      key,
    );
  // "Abrir comentário" except where the row already goes to the comment's
  // page: on that page, and on an earlier comment of its chain whose
  // Responder opens it (as its time does); "Copiar link do comentário"
  // everywhere, staying open to say it copied.
  assert.match(source, /if \(!opensPage\)\s*reach\.push\(\{\s*key: "open",/);
  assert.match(
    source,
    /const showReply = !focus && canReply && canReplyAt\(controller\.kind, depth\);\s*const groups = useCommentMenu\(\s*controller,\s*comment,\s*focus \|\| \(showReply && Boolean\(onReply\)\),/,
  );
  assert.match(source, /key: "copy",[\s\S]{0,600}?keepOpen: true,/);
  // Staff's removal, only for staff and never on their own comment.
  assert.match(
    source,
    /const staff = useStaffRemovable\(comment\.author_id\);[\s\S]*?const moderation: CommentMenuAction\[\] = staff/,
  );
  assert.match(
    source,
    /onSelect: \(\) => controller\.setModerating\(comment\)/,
  );
  // Deleting asks first, in the thread's confirmation.
  assert.match(source, /onSelect: \(\) => controller\.askDelete\(comment\)/);
  // A row that opens a form or a question runs after the menu has closed.
  assert.match(
    source,
    /onOpenChangeComplete=\{\(open\) => \{[\s\S]{0,160}?if \(!open && run\) window\.requestAnimationFrame\(run\);/,
  );
  assert.match(source, /closeOnClick=\{!action\.keepOpen\}/);
});

test("below 700px Responder's word is read out rather than drawn", async () => {
  assert.equal(commentActionWordClass, "max-[700px]:sr-only");
  const source = await read(ROW);
  assert.match(
    source,
    /<CommentActionTip label=\{t\.reply\}>[\s\S]{0,900}?<span className=\{commentActionWordClass\}>\{t\.reply\}<\/span>/,
  );
  // The more menu is icon-only everywhere, with its name and a tooltip.
  assert.match(
    source,
    /const moreLabel = tri\(\s*lang,\s*"Mais ações do comentário",\s*"More comment actions",\s*"Más acciones del comentario",?\s*\);/,
  );
  assert.match(
    source,
    /<Tooltip label=\{moreLabel\}>\s*<DropdownMenu\.Trigger asChild>\s*<button\s+className=\{cn\(\s*"profile-comment-more",[\s\S]{0,500}?aria-label=\{moreLabel\}/,
  );
});

test("the tooltip names an icon-only action, and only where it is icon-only", async () => {
  const parts = await read(
    "src/features/comments/components/comment-parts.tsx",
  );
  assert.match(
    parts,
    /<Tooltip label=\{label\} className="min-\[700px\]:hidden">/,
  );
  const tooltip = await read("src/components/ui/tooltip.tsx");
  assert.match(
    tooltip,
    /className=\{cn\("app-tooltip-positioner", className\)\}/,
  );
});

test("no stylesheet reaches the row, and its buttons are migrated controls", async () => {
  const css = (await read("src/features/profile/styles/profile.css")).replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  assert.doesNotMatch(css, /\.profile-comment-actions\b/);
  const source = await read(ROW);
  assert.match(source, /data-context-action="reply"\s+data-ui/);
  assert.match(source, /data-context-action=\{action\.context\}\s+data-ui/);
  // No divider and no second row for the author's controls any more.
  assert.doesNotMatch(source, /commentToolsClass|border-l border-line/);
});

test("the right-click menu offers a comment's menu rows, and nothing else hidden", async () => {
  const menu = await read(
    "src/features/context-menu/components/site-context-menu.tsx",
  );
  assert.match(
    menu,
    /\(!button\.getClientRects\(\)\.length &&\s*!button\.closest\("\[data-context-menu-only\]"\)\)/,
  );
  assert.match(
    menu,
    /danger:\s*kind === "delete" \|\| kind === "moderate" \|\| kind === "block",/,
  );
});

test("an item's thread counts its likes as numbers before a like adds to them", async () => {
  // The list answers a post's like count as text (PostgreSQL's bigint); the
  // like button adds to it at once, so "2" turned 21 and an unlike drew no
  // count at all until the like's own answer arrived.
  const file = "src/features/comments/components/content-comments.tsx";
  const source = await read(file);
  assert.match(
    source,
    /api\.get<\{ data: CommentRow\[\] \}>\(`\/comments\?\$\{query\}`\)[\s\S]{0,600}?like_count: Number\(row\.like_count\)/,
    file,
  );
});

test("copying a comment's link has one name in its more menu and in the right-click menu", async () => {
  // The right-click menu over a comment also offers "Copiar link" for the
  // link under the pointer (at least the author's name), so the comment's
  // own is named as the comment's, in both menus.
  const words =
    /"Copiar link do comentário",\s*"Copy comment link",\s*"Copiar enlace del comentario",?/;
  assert.match(
    await read(ROW),
    new RegExp(String.raw`key: "copy",[\s\S]{0,500}?` + words.source),
  );
  assert.match(
    await read("src/features/context-menu/components/site-context-menu.tsx"),
    new RegExp(
      String.raw`id: "comment-link",\s*label: text\(\s*` + words.source,
    ),
  );
});

test("a wall's block is one row for another signed-in reader, on the wall and on a wall comment's page", async () => {
  const block = (viewerId: string | null) => () =>
    useCommentBlock({ lang: "pt-BR", viewerId, onBlocked: () => {} })
      .menuExtras;
  assert.deepEqual(
    hiddenActions(draw("reader-uuid", WALL, undefined, block("reader-uuid"))),
    ["report:Denunciar comentário", "block:Bloquear usuário"],
  );
  assert.deepEqual(
    hiddenActions(draw(AUTHOR, WALL, undefined, block(AUTHOR))),
    ["edit:Editar", "delete:Excluir"],
  );
  assert.deepEqual(hiddenActions(draw(null, WALL, undefined, block(null))), []);
  assert.match(
    await read("src/features/comments/components/comment-block.tsx"),
    /key: "block",[\s\S]{0,240}?danger: true,\s*context: "block",/,
  );
  // The wall and a wall comment's page draw the same row and question.
  const wall = await read(
    "src/features/comments/components/profile-comments.tsx",
  );
  assert.match(wall, /menuExtras=\{block\.menuExtras\}/);
  assert.match(wall, /<CommentBlockDialog \{\.\.\.block\.dialog\} \/>/);
  const page = await read("src/features/comments/components/comment-page.tsx");
  assert.match(
    page,
    /const menuExtras = target\.on === "profile" \? block\.menuExtras : undefined;/,
  );
  // The earlier comments, the opened one and its replies all take it.
  assert.equal(page.match(/menuExtras=\{menuExtras\}/g)?.length, 4);
  assert.match(page, /<CommentBlockDialog \{\.\.\.block\.dialog\} \/>/);
  // Once the opened comment's author (or the wall's owner) is blocked the
  // page has nothing to show: the wall, without them.
  assert.match(
    page,
    /author\.id === data\.author_id \|\| author\.id === target\.author\.id\s*\? router\.replace\(`\/\$\{lang\}\/\$\{target\.path\}#\$\{PROFILE_COMMENTS_ANCHOR\}`\)\s*: void reload\(\)/,
  );
});

test("the like keeps a figure's width with no likes, so a first like moves nothing beside it", () => {
  // The button's 10px sides and 1px edges, the 13px heart, the 6px gap and
  // one tabular figure; the heart alone sits in the middle of it.
  assert.equal(commentLikeWidthClass, "min-w-[calc(2.5625rem+1ch)]");
  for (const [canLike, count] of [
    [true, 0],
    [true, 1],
    [false, 0],
    [false, 2],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(CommentLike, {
        lang: "pt-BR",
        count,
        liked: false,
        canLike,
        onToggle: () => {},
      }),
    );
    const tag = /^<(?:button|span)[^>]*>/.exec(html)?.[0] ?? "";
    assert.match(
      tag,
      /min-w-\[calc\(2\.5625rem\+1ch\)\]/,
      `${canLike} ${count}`,
    );
    assert.match(tag, /justify-center/, `${canLike} ${count}`);
    // No figure at zero: Twitter's heart alone.
    if (!count) assert.doesNotMatch(html, /<span>\d/);
  }
});
