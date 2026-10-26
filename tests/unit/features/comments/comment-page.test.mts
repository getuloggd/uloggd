import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import type {
  CommentConversation,
  CommentGif,
  CommentRow,
} from "@/features/comments/comment-types";
import { CommentPage } from "@/features/comments/components/comment-page";

// The words are drawn through the lazy boundary, whose renderer the server
// loads as the module is read; here it is waited for, as no request has to.
await loadRichText();

/**
 * A comment opened on its own page draws every comment's GIF, as a thread
 * does (docs/architecture/frontend-styling.md, "Comment threads"): the
 * earlier comments and the opened one (`PageComment`) and its replies
 * (`CommentBranch`, through `CommentThread`). Notifications, push, the
 * moderation console and the context menu all open this page, so a GIF
 * alone missing here would leave a comment with nothing under its name.
 * And every edit form holds the comment's GIF, so a save never keeps one
 * the form did not show.
 */

const GIF: CommentGif = {
  provider: "klipy",
  slug: "e2e-victory-dance",
  title: "Victory dance",
  width: 480,
  height: 270,
  mp4: "https://static.klipy.com/ii/e2e0victory/md/victory.mp4",
  webp: "https://static1.klipy.com/ii/e2e0victory/md/victory.webp",
  poster: "https://static2.klipy.com/ii/e2e0victory/md/victory.jpg",
};

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

function row(
  id: string,
  publicId: string,
  parent: string | null,
  extra: Partial<CommentRow> = {},
): CommentRow {
  return {
    id,
    public_id: publicId,
    parent_id: parent,
    author_id: "author",
    body: `Palavras de ${publicId}`,
    deleted_at: null,
    created_at: "2026-10-01T12:00:00.000Z",
    updated_at: "2026-10-01T12:00:00.000Z",
    username: "ana",
    display_name: "Ana",
    avatar_url: null,
    verified: false,
    like_count: 0,
    liked_by_viewer: false,
    contains_spoilers: false,
    removed_by_staff: false,
    gif: null,
    ...extra,
  };
}

const ROOT = row("c-root", "RootCom001", null, { gif: GIF });
// The opened comment is a GIF alone, which drew as a name over nothing.
const OPENED = row("c-open", "OpenCom001", "c-root", { body: "", gif: GIF });
const REPLY = row("c-reply", "ReplyCom01", "c-open", { gif: GIF });
const WORDS = row("c-words", "WordsCom01", "c-open");

const conversation: CommentConversation = {
  data: { ...OPENED, on: "review" },
  target: {
    on: "review",
    id: "review-uuid",
    public_id: "Review0001",
    path: "review/Review0001",
    variant: null,
    title: "Uma conversa",
    game: { igdb_id: 1, name: "Hades" },
    thumbnail_url: null,
    contains_spoilers: false,
    sensitive: false,
    comments_scope: "EVERYONE",
    author: {
      id: "owner",
      username: "dona",
      display_name: "Dona",
      avatar_url: null,
      verified: false,
      comment_scope: "EVERYONE",
    },
    viewer_follows_author: false,
  },
  ancestors: [ROOT],
  replies: [REPLY, WORDS],
};

const html = renderToStaticMarkup(
  createElement(
    AppRouterContext.Provider,
    { value: router },
    createElement(CommentPage, {
      lang: "pt-BR",
      viewerId: "reader",
      initial: conversation,
    }),
  ),
).replace(/<!-- -->/g, "");

/** One comment's article, as drawn (replies are drawn after it, not in it). */
function article(publicId: string) {
  const found = new RegExp(
    `<article[^>]*id="comment-${publicId}"[\\s\\S]*?</article>`,
  ).exec(html);
  assert.ok(found, `comment ${publicId} is drawn`);
  return found[0];
}

test("every comment on a comment's page draws its GIF, the opened one, the chain above and the replies", () => {
  assert.match(article(ROOT.public_id), /data-comment-gif=""/);
  assert.match(article(ROOT.public_id), /Palavras de RootCom001/);
  assert.match(article(OPENED.public_id), /data-comment-gif=""/);
  assert.match(article(OPENED.public_id), /alt="GIF: Victory dance"/);
  assert.match(article(REPLY.public_id), /data-comment-gif=""/);
  // A comment without one draws none.
  assert.doesNotMatch(article(WORDS.public_id), /data-comment-gif/);
  assert.equal(html.match(/data-comment-gif=""/g)?.length, 3);
});

test("every edit form and reply box holds the comment's GIF", async () => {
  const source = (name: string) =>
    readFile(
      path.join(process.cwd(), "src/features/comments/components", name),
      "utf8",
    );
  const page = await source("comment-page.tsx");
  const branch = await source("comment-branch.tsx");
  // The page's edit form, and a thread's edit form and reply box.
  assert.match(page, /gif=\{controller\.gifField\("edit"\)\}/);
  assert.match(branch, /gif=\{controller\.gifField\("edit"\)\}/);
  assert.match(branch, /gif=\{controller\.gifField\("reply"\)\}/);
  // Both draw the comment's own GIF in `CommentArticle`'s media slot.
  for (const code of [page, branch])
    assert.match(code, /media=\{\s*comment\.gif \? \(\s*<CommentGifView/);
});

/** The page drawn for `viewer` from `initial`, as the server sends it. */
function draw(initial: CommentConversation, viewer?: { username: string }) {
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router },
      createElement(CommentPage, {
        lang: "pt-BR",
        viewerId: "reader",
        viewer: viewer
          ? { username: viewer.username, display_name: null, avatar_url: null }
          : null,
        initial,
      }),
    ),
  ).replace(/<!-- -->/g, "");
}

/** The opened comment and its direct replies, each a minute apart. */
function opened(replies: Partial<CommentRow>[]): CommentConversation {
  const focal = row("f-open", "FocalCom01", null, { author_id: "writer" });
  return {
    ...conversation,
    data: { ...focal, on: "review" },
    ancestors: [],
    replies: replies.map((extra, index) =>
      row(`f-r${index}`, `FocalRep0${index}`, focal.id, {
        created_at: `2026-10-01T12:0${index + 1}:00.000Z`,
        updated_at: `2026-10-01T12:0${index + 1}:00.000Z`,
        ...extra,
      }),
    ),
  };
}

test("the opened comment's row is the thread's: the like and the more menu, its counts said once", () => {
  const page = draw(opened([{ like_count: 2 }, {}, { author_id: "writer" }]), {
    username: "leitora",
  });
  const focal = /<article[^>]*id="comment-FocalCom01"[\s\S]*?<\/article>/.exec(
    page,
  )?.[0];
  assert.ok(focal, "the opened comment is drawn");
  // Its header is the name over the handle, with no menu at its end: the
  // more menu is in the row, as under every comment.
  assert.match(
    focal,
    /Palavras de FocalCom01[\s\S]*data-context-action="like"[\s\S]*aria-label="Mais ações do comentário"/,
  );
  assert.equal(
    focal.match(/aria-label="Mais ações do comentário"/g)?.length,
    1,
  );
  const row = /<footer[^>]*profile-comment-actions[^>]*>/.exec(focal)?.[0];
  assert.ok(row, "its row is drawn");
  // A compact row with a hairline under it, not a bar spread in thirds.
  assert.match(row, /\bborder-b\b/);
  assert.doesNotMatch(row, /justify-around/);
  // No Responder: the reply box is right under it.
  assert.doesNotMatch(focal, /data-context-action="reply"/);
  // No line of counts: the likes are on the like, the replies on the
  // header, so a first like moves nothing.
  assert.doesNotMatch(
    focal,
    /<strong[^>]*>\d+<\/strong> (respostas?|curtidas?)/,
  );
  assert.doesNotMatch(focal, /Copiar link/);
  const replies = page.slice(page.indexOf("data-comment-replies"));
  assert.match(
    replies,
    /id="comment-replies-title"[\s\S]*?Respostas[\s\S]*?<span[^>]*>3<\/span>/,
  );
  // The words keep a reading measure on a wide screen.
  assert.match(focal, /max-w-\[40rem\] text-17/);
  // The reply box carries the reader's picture beside the field.
  assert.match(
    page,
    /data-avatar="[^"]*"[^>]*>[^<]*<\/span><form[^>]*profile-comment-composer/,
  );
  assert.match(
    page,
    /Responder a <span class="text-brand-bright">@ana<\/span>/,
  );
  // Narrower than its row on a 320px phone, its send button keeps to the
  // row's end with its icon alone.
  assert.match(page, /<form[^>]*@container\/composer/);
  assert.match(
    page,
    /<span class="@max-\[19rem\]\/composer:sr-only">Responder<\/span><\/button>/,
  );
});

test("the replies are headed by their count and ordered by relevance at first", () => {
  // Older first: a like, nothing; nothing; the opened comment's author.
  const page = draw(opened([{ like_count: 2 }, {}, { author_id: "writer" }]));
  const replies = page.slice(page.indexOf("data-comment-replies"));
  assert.match(replies, /id="comment-replies-title"[\s\S]*Respostas/);
  // Twitter's order: the author's own reply first, then the liked one,
  // then the newer of the rest.
  const at = (id: string) => replies.indexOf(`id="comment-${id}"`);
  assert.ok(at("FocalRep02") >= 0 && at("FocalRep02") < at("FocalRep00"));
  assert.ok(at("FocalRep00") < at("FocalRep01"));
  // The order's menu, named with the order it shows.
  assert.match(page, /aria-label="Ordenar respostas: Relevantes"/);
});

test("with one reply or none there is no order to choose, and none says so as the site's empty states do", () => {
  const one = draw(opened([{}]));
  assert.doesNotMatch(one, /Ordenar respostas/);
  const none = draw(opened([]));
  assert.doesNotMatch(none, /Ordenar respostas/);
  assert.match(none, /border-dashed[\s\S]*Ainda não há respostas\./);
});
