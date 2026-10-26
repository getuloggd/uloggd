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
  CommentRow,
  CommentSource,
} from "@/features/comments/comment-types";
import { CommentBranch } from "@/features/comments/components/comment-branch";
import { CommentPage } from "@/features/comments/components/comment-page";
import { CommentLike } from "@/features/comments/components/comment-parts";
import { useCommentThread } from "@/features/comments/components/use-comment-thread";

// The words are drawn through the lazy boundary, whose renderer the server
// loads as the module is read; here it is waited for, as no request has to.
await loadRichText();

/**
 * Liking your own comment (owner, 2026-10-26: "tem que ser possivel curtir o
 * proprio comentario tbm, curtir tudo que for seu é permitido sem
 * restrição"; docs/architecture/frontend-styling.md, "Comment threads").
 * The like under a comment is a button for every signed-in reader, its
 * author included, wherever comments are drawn: an item's thread, the wall
 * and the comment page. Only a signed-out reader gets the plain count. The
 * author used to get that count on their own comment, from a rule in the
 * thread's hook alone: the API and the database already took the like
 * (tests/db/self-likes.test.mts).
 */

const AUTHOR = "author-uuid";
const clean = (html: string) => html.replace(/<!-- -->/g, "");

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

const row = (overrides: Partial<CommentRow> = {}): CommentRow => ({
  id: "c1",
  public_id: "SelfLike01",
  parent_id: null,
  author_id: AUTHOR,
  body: "Meu próprio comentário",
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
  ...overrides,
});

/** The like buttons of a drawing, each as its whole markup. */
const likeButtons = (html: string) =>
  html.match(
    /<button[^>]*data-context-action="like"[^>]*>[\s\S]*?<\/button>/g,
  ) ?? [];

/** The plain counts a signed-out reader gets instead. */
const plainCounts = (html: string) =>
  html.match(/<span[^>]*aria-label="\d+ curtidas?"[^>]*>/g) ?? [];

/** One comment drawn by a thread (`CommentBranch`) for `viewerId`. */
function branch(
  comment: CommentRow,
  viewerId: string | null,
  source: CommentSource = { on: "review", id: "r1", ownerId: "owner-uuid" },
) {
  function Branch() {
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
      ctx: { controller, canReply: true, baseDepth: 0, onOpen: () => {} },
    });
  }
  return clean(renderToStaticMarkup(createElement(Branch)));
}

const WALL: CommentSource = { on: "profile", id: "ana", ownerId: AUTHOR };
const SOMEONE_ELSES_WALL: CommentSource = {
  on: "profile",
  id: "bia",
  ownerId: "owner-uuid",
};

test("the author's own comment draws a like they can press, in an item's thread and on a wall", () => {
  for (const [where, source] of [
    ["under someone else's post", undefined],
    ["under their own post", { on: "review", id: "r1", ownerId: AUTHOR }],
    ["on their own wall", WALL],
    ["on someone else's wall", SOMEONE_ELSES_WALL],
  ] as const) {
    const drawn = branch(row(), AUTHOR, source);
    const [like, ...more] = likeButtons(drawn);
    assert.ok(like, `${where}: the like is a button`);
    assert.equal(more.length, 0, where);
    assert.match(like, /aria-pressed="false"/, where);
    assert.match(like, /aria-label="Curtir comentário"/, where);
    assert.doesNotMatch(like, /disabled=""/, where);
    // No likes yet: the heart alone, no number.
    assert.doesNotMatch(like, /<span>\d/, where);
    assert.deepEqual(plainCounts(drawn), [], where);
  }
});

test("liked by its author, the like reads as theirs: pressed, filled and counted", () => {
  for (const source of [undefined, WALL]) {
    const [like] = likeButtons(
      branch(row({ like_count: 1, liked_by_viewer: true }), AUTHOR, source),
    );
    assert.ok(like);
    assert.match(like, /aria-pressed="true"/);
    assert.match(like, /data-liked="true"/);
    assert.match(like, /aria-label="Remover curtida"/);
    assert.match(like, /fill="currentColor"/);
    assert.match(like, /<span>1<\/span>/);
  }
});

test("signed out, the like is a plain count, on the author's comment as on anyone's", () => {
  for (const source of [undefined, WALL]) {
    const drawn = branch(row({ like_count: 2 }), null, source);
    assert.deepEqual(likeButtons(drawn), []);
    assert.equal(plainCounts(drawn).length, 1);
    assert.match(drawn, /aria-label="2 curtidas"[^>]*>[\s\S]*?<span>2<\/span>/);
  }
});

test("the like itself: a button whenever the reader may like, a count otherwise", () => {
  const draw = (canLike: boolean, liked: boolean, count: number) =>
    clean(
      renderToStaticMarkup(
        createElement(CommentLike, {
          lang: "pt-BR",
          count,
          liked,
          canLike,
          onToggle: () => {},
        }),
      ),
    );
  const pressed = draw(true, true, 1);
  assert.match(pressed, /^<button/);
  assert.match(pressed, /aria-pressed="true"/);
  assert.match(pressed, /data-context-action="like"/);
  assert.match(pressed, /aria-label="Remover curtida"/);
  assert.match(pressed, /fill="currentColor"/);
  const count = draw(false, false, 2);
  assert.match(count, /^<span[^>]*aria-label="2 curtidas"/);
  assert.doesNotMatch(count, /data-context-action/);
  // One like is read in the singular, in every language.
  assert.match(draw(false, false, 1), /^<span[^>]*aria-label="1 curtida"/);
  for (const [lang, label] of [
    ["en", "1 like"],
    ["es", "1 me gusta"],
  ] as const) {
    const one = clean(
      renderToStaticMarkup(
        createElement(CommentLike, {
          lang,
          count: 1,
          liked: false,
          canLike: false,
          onToggle: () => {},
        }),
      ),
    );
    assert.match(one, new RegExp(`^<span[^>]*aria-label="${label}"`));
  }
});

test("on the comment page the author can like their own comment, the earlier ones and their replies", () => {
  const root = row({ id: "c-root", public_id: "SelfRoot01" });
  const opened = row({
    id: "c-open",
    public_id: "SelfOpen01",
    parent_id: root.id,
    like_count: 1,
    liked_by_viewer: true,
  });
  const reply = row({
    id: "c-reply",
    public_id: "SelfRepl01",
    parent_id: opened.id,
    created_at: "2026-10-01T12:01:00.000Z",
    updated_at: "2026-10-01T12:01:00.000Z",
  });
  const conversation: CommentConversation = {
    data: { ...opened, on: "review" },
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
        id: AUTHOR,
        username: "ana",
        display_name: "Ana",
        avatar_url: null,
        verified: false,
        comment_scope: "EVERYONE",
      },
      viewer_follows_author: false,
    },
    ancestors: [root],
    replies: [reply],
  };
  const page = clean(
    renderToStaticMarkup(
      createElement(
        AppRouterContext.Provider,
        { value: router },
        createElement(CommentPage, {
          lang: "pt-BR",
          viewerId: AUTHOR,
          viewer: { username: "ana", display_name: "Ana", avatar_url: null },
          initial: conversation,
        }),
      ),
    ),
  );
  const article = (publicId: string) => {
    const found = new RegExp(
      `<article[^>]*id="comment-${publicId}"[\\s\\S]*?</article>`,
    ).exec(page)?.[0];
    assert.ok(found, `comment ${publicId} is drawn`);
    return found;
  };
  for (const comment of [root, opened, reply])
    assert.equal(
      likeButtons(article(comment.public_id)).length,
      1,
      `${comment.public_id} draws its like as a button`,
    );
  assert.deepEqual(plainCounts(page), []);
  // The opened comment, liked by its author: pressed, and counted on the
  // like itself, once. A line of counts above it ("1 curtida") said it a
  // second time and pushed the row down under the pointer on a first like.
  const [focal] = likeButtons(article(opened.public_id));
  assert.ok(focal);
  assert.match(focal, /aria-pressed="true"/);
  assert.match(focal, /<span>1<\/span>/);
  assert.doesNotMatch(
    article(opened.public_id),
    /<strong[^>]*>\d+<\/strong> curtidas?/,
  );
});

test("no comment code keeps an author from their own like", async () => {
  const read = (name: string) =>
    readFile(
      path.join(process.cwd(), "src/features/comments/components", name),
      "utf8",
    );
  const hook = await read("use-comment-thread.ts");
  assert.match(hook, /const canLike = Boolean\(viewerId\);/);
  // The like's write stops only for a signed-out reader.
  assert.match(
    hook,
    /async function toggleLike\(comment: CommentRow\) \{\s*if \(!canLike\) return;/,
  );
  assert.doesNotMatch(hook, /viewerId !== comment\.author_id/);
  assert.match(
    await read("comment-branch.tsx"),
    /canLike=\{controller\.canLike\}/,
  );
  assert.doesNotMatch(await read("comment-parts.tsx"), /cannot like their own/);
});
