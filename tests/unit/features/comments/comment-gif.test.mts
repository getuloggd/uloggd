import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import type { CommentGif, CommentRow } from "@/features/comments/comment-types";
import { CommentBranch } from "@/features/comments/components/comment-branch";
import { CommentComposer } from "@/features/comments/components/comment-composer";
import { CommentGifView } from "@/features/comments/components/comment-gif";
import {
  CommentArticle,
  CommentInlineForm,
  commentSendable,
} from "@/features/comments/components/comment-parts";
import {
  GifButton,
  gifFormParts,
} from "@/features/comments/components/gif-button";
import {
  commentPatchBody,
  commentPostBody,
  useCommentThread,
  type CommentController,
} from "@/features/comments/components/use-comment-thread";

// The words are drawn through the lazy boundary, whose renderer the server
// loads as the module is read; here it is waited for, as no request has to.
await loadRichText();

/**
 * GIFs in comments (docs/architecture/rich-text.md, "GIFs in comments";
 * frontend-styling.md, "Comment threads"): the GIF button only in comment
 * forms and only with KLIPY's key, one GIF per comment, a comment that may
 * be a GIF alone, the edit's three answers (keep, remove, replace), and the
 * GIF drawn from KLIPY sized from its width and height, still under less
 * motion, behind the spoiler cover and never on a removed comment.
 */

const VICTORY: CommentGif = {
  provider: "klipy",
  slug: "e2e-victory-dance",
  title: "Victory dance",
  width: 480,
  height: 270,
  mp4: "https://static.klipy.com/ii/e2e0victory/md/victory.mp4",
  webp: "https://static1.klipy.com/ii/e2e0victory/md/victory.webp",
  poster: "https://static2.klipy.com/ii/e2e0victory/md/victory.jpg",
};
const TALL: CommentGif = {
  ...VICTORY,
  slug: "e2e-tall-cheer",
  title: "Tall cheer",
  width: 270,
  height: 480,
};

const clean = (html: string) => html.replace(/<!-- -->/g, "");

/** Runs `run` with KLIPY's key set (`true`) or absent. */
function withKey<T>(key: boolean, run: () => T): T {
  const real = process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
  if (key) process.env.NEXT_PUBLIC_KLIPY_APP_KEY = "test-klipy-key";
  else delete process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
  try {
    return run();
  } finally {
    if (real === undefined) delete process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
    else process.env.NEXT_PUBLIC_KLIPY_APP_KEY = real;
  }
}

function inlineForm(props: Record<string, unknown> = {}) {
  return clean(
    renderToStaticMarkup(
      createElement(CommentInlineForm, {
        value: "",
        lang: "pt-BR",
        pending: false,
        submitLabel: "Responder",
        onChange: () => {},
        onCancel: () => {},
        onSubmit: () => {},
        ...props,
      } as Parameters<typeof CommentInlineForm>[0]),
    ),
  );
}

const field = (value: CommentGif | null, keepWithoutWords = false) => ({
  value,
  onChange: () => {},
  keepWithoutWords,
});

/** The send button of a form's markup, as drawn. */
const submit = (html: string) =>
  /<button type="submit"[^>]*>/.exec(html)?.[0] ?? "";

test("the GIF button is drawn only with KLIPY's key", () => {
  const button = () =>
    clean(
      renderToStaticMarkup(
        createElement(GifButton, {
          lang: "pt-BR",
          onPick: () => {},
        }),
      ),
    );
  assert.equal(
    withKey(false, () => button()),
    "",
  );
  const drawn = withKey(true, () => button());
  assert.match(drawn, /aria-label="Adicionar GIF"/);
  assert.match(drawn, /data-gif-button=""/);
  assert.match(drawn, />GIF</);
  assert.match(
    withKey(true, () =>
      clean(
        renderToStaticMarkup(
          createElement(GifButton, {
            lang: "en",
            onPick: () => {},
          }),
        ),
      ),
    ),
    /aria-label="Add a GIF"/,
  );
});

test("a reply box puts the GIF button beside the emoji button, and none without the key", () => {
  const withButton = withKey(true, () => inlineForm({ gif: field(null) }));
  // The field's corner: the formatting guide, the GIF, then the emoji, with
  // the frame leaving room for three.
  assert.match(
    withButton,
    /<div class="absolute right-1 bottom-1 [^"]*">[\s\S]*?aria-label="Adicionar GIF"[\s\S]*?aria-label="Inserir emoji"/,
  );
  assert.match(withButton, /\bpr-26\.5\b/);
  const without = withKey(false, () => inlineForm({ gif: field(null) }));
  assert.doesNotMatch(without, /Adicionar GIF/);
  assert.match(without, /\bpr-18\b/);
  // A form given no GIF field (any other text) has no button either.
  assert.doesNotMatch(
    withKey(true, () => inlineForm()),
    /Adicionar GIF/,
  );
});

test("the composer draws the GIF button from the thread's state, only with the key", () => {
  function Composer() {
    const controller = useCommentThread({
      source: { on: "review", id: "r1", ownerId: "o1" },
      viewerId: "v1",
      lang: "pt-BR",
      rows: [],
      refresh: () => {},
    });
    return createElement(CommentComposer, { controller, id: "c1" });
  }
  const drawn = withKey(true, () =>
    clean(renderToStaticMarkup(createElement(Composer))),
  );
  assert.match(drawn, /aria-label="Adicionar GIF"/);
  // Nothing attached yet, no words: Comentar waits.
  assert.match(submit(drawn), /disabled=""/);
  assert.doesNotMatch(drawn, /data-gif-attachment/);
  assert.doesNotMatch(
    withKey(false, () => clean(renderToStaticMarkup(createElement(Composer)))),
    /Adicionar GIF/,
  );
});

test("one GIF attached, removable, and a GIF alone may be sent", () => {
  const html = withKey(true, () => inlineForm({ gif: field(VICTORY) }));
  assert.equal(html.match(/data-gif-attachment=""/g)?.length, 1);
  assert.equal(html.match(/data-comment-gif=""/g)?.length, 1);
  assert.match(html, /aria-label="Remover GIF"/);
  assert.doesNotMatch(submit(html), / disabled=""/);
  // Without words and without a GIF there is nothing to send.
  assert.match(submit(inlineForm({ gif: field(null) })), /disabled=""/);
  // Attached, under the field, before the footer with the send button.
  assert.match(html, /data-gif-attachment=""[\s\S]*<footer/);
  // The attached GIF still shows in a build without the key (to be taken
  // away), only the button to pick one goes.
  const keyless = withKey(false, () => inlineForm({ gif: field(VICTORY) }));
  assert.match(keyless, /data-gif-attachment=""/);
  assert.doesNotMatch(keyless, /Adicionar GIF/);
});

test("an edit cannot take the GIF from a comment with no words", () => {
  const empty = inlineForm({ gif: field(VICTORY, true), value: "  " });
  assert.match(empty, /data-gif-attachment=""/);
  assert.doesNotMatch(empty, /Remover GIF/);
  assert.match(
    inlineForm({ gif: field(VICTORY, true), value: "Agora com palavras" }),
    /aria-label="Remover GIF"/,
  );
  const parts = gifFormParts({ lang: "pt-BR", text: "" });
  assert.deepEqual(parts, {});
});

test("a comment is sendable with words, or with a GIF and no words at all", () => {
  assert.equal(commentSendable("Oi", null), true);
  assert.equal(commentSendable("", null), false);
  assert.equal(commentSendable(" \n\t", null), false);
  assert.equal(commentSendable("", VICTORY), true);
  assert.equal(commentSendable(" \n ", VICTORY), true);
  assert.equal(commentSendable("Oi", VICTORY), true);
  // A GIF does not excuse words the database refuses.
  assert.equal(commentSendable("a".repeat(501), VICTORY), false);
  assert.equal(commentSendable("a\u0007b", VICTORY), false);
});

test("POST sends the one GIF with the words, and no gif field without one", () => {
  const source = { on: "review" as const, id: "r1", ownerId: "o1" };
  assert.deepEqual(
    commentPostBody({
      source,
      text: "  ",
      parentId: null,
      spoilers: false,
      gif: VICTORY,
    }),
    {
      on: "review",
      id: "r1",
      body: "",
      parent_id: null,
      contains_spoilers: false,
      gif: VICTORY,
    },
  );
  const plain = commentPostBody({
    source,
    text: "Oi\r\n",
    parentId: "p1",
    spoilers: true,
    gif: null,
  });
  assert.equal("gif" in plain, false);
  assert.deepEqual(plain, {
    on: "review",
    id: "r1",
    body: "Oi",
    parent_id: "p1",
    contains_spoilers: true,
  });
});

test("PATCH leaves the GIF out to keep it, sends null to remove it and a GIF to replace it", () => {
  const editSpoilers = { from: false, to: false };
  const kept = commentPatchBody({
    text: "Oi",
    editSpoilers,
    // The same GIF picked again is the one there.
    gif: { from: VICTORY, to: { ...VICTORY } },
  });
  assert.deepEqual(kept, { body: "Oi" });
  assert.deepEqual(
    commentPatchBody({
      text: "Oi",
      editSpoilers,
      gif: { from: VICTORY, to: null },
    }),
    { body: "Oi", gif: null },
  );
  assert.deepEqual(
    commentPatchBody({
      text: "",
      editSpoilers,
      gif: { from: VICTORY, to: TALL },
    }),
    { body: "", gif: TALL },
  );
  assert.deepEqual(
    commentPatchBody({
      text: "Oi",
      editSpoilers,
      gif: { from: null, to: TALL },
    }),
    { body: "Oi", gif: TALL },
  );
  assert.deepEqual(
    commentPatchBody({
      text: "Oi",
      editSpoilers,
      gif: { from: null, to: null },
    }),
    { body: "Oi" },
  );
  // The spoiler mark goes only when the author changed it.
  assert.deepEqual(
    commentPatchBody({
      text: "Oi",
      editSpoilers: { from: false, to: true },
      gif: { from: null, to: null },
    }),
    { body: "Oi", contains_spoilers: true },
  );
});

test("a GIF is drawn from KLIPY, sized from its width and height, the clip waiting to be on screen", () => {
  const html = clean(
    renderToStaticMarkup(
      createElement(CommentGifView, { gif: VICTORY, lang: "pt-BR" }),
    ),
  );
  // The still: KLIPY's JPG, no referrer, named from the title.
  assert.match(
    html,
    /<img src="https:\/\/static2\.klipy\.com\/ii\/e2e0victory\/md\/victory\.jpg" alt="GIF: Victory dance"[^>]*referrerPolicy="no-referrer"/i,
  );
  // The clip: muted, looping, inline, nothing fetched before it plays.
  const video = /<video[^>]*>/.exec(html)?.[0] ?? "";
  assert.match(video, /\bmuted=""/);
  assert.match(video, /\bloop=""/);
  assert.match(video, /\bplaysInline=""/i);
  assert.match(video, /preload="none"/);
  assert.match(video, /aria-hidden="true"/);
  assert.doesNotMatch(video, /\ssrc=/);
  // A box in its proportions: 240px on a phone, 300px from 621px.
  assert.match(html, /aspect-ratio:480 \/ 270/);
  assert.match(html, /--gif-w:240px/);
  assert.match(html, /--gif-w-sm:300px/);
  assert.match(html, /rounded-10/);
  // A tall one is as tall as the box allows, and narrower.
  const tall = clean(
    renderToStaticMarkup(
      createElement(CommentGifView, { gif: TALL, lang: "pt-BR" }),
    ),
  );
  assert.match(tall, /--gif-w:135px/);
  assert.match(tall, /--gif-w-sm:169px/);
  // Untitled, it is still a GIF to a screen reader.
  assert.match(
    clean(
      renderToStaticMarkup(
        createElement(CommentGifView, {
          gif: { ...VICTORY, title: "" },
          lang: "pt-BR",
        }),
      ),
    ),
    /alt="GIF"/,
  );
});

test("a comment's GIF waits behind its spoiler cover, and a removed comment has none", () => {
  const article = (props: Record<string, unknown>) =>
    clean(
      renderToStaticMarkup(
        createElement(CommentArticle, {
          id: "Com12345",
          deleted: false,
          lang: "pt-BR",
          username: "ana",
          name: "Ana",
          avatarUrl: null,
          createdAt: "2026-10-01T12:00:00.000Z",
          body: "",
          media: createElement(CommentGifView, {
            gif: VICTORY,
            lang: "pt-BR",
          }),
          ...props,
        } as Parameters<typeof CommentArticle>[0]),
      ),
    );
  // A GIF alone: no words drawn, the GIF is.
  const alone = article({});
  assert.match(alone, /data-comment-gif=""/);
  assert.doesNotMatch(alone, /data-context-text=/);
  assert.match(
    article({ spoiler: true }),
    /<details[^>]*data-cover="spoiler"[\s\S]*data-comment-gif=""[\s\S]*<\/details>/,
  );
  assert.doesNotMatch(article({ deleted: true }), /data-comment-gif/);
});

/** A comment as the thread holds it: by default a GIF alone. */
const row = (overrides: Partial<CommentRow> = {}): CommentRow => ({
  id: "c1",
  public_id: "Gif12345",
  parent_id: null,
  author_id: "a1",
  body: "",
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
  gif: VICTORY,
  ...overrides,
});

/**
 * One comment drawn by a thread (`CommentBranch`, an item's, the wall's
 * and the comment page's replies), with the thread's state as `adjust`
 * leaves it: a reply box open under it, or it being edited.
 */
function branch(
  comment: CommentRow,
  adjust: (controller: CommentController) => CommentController = (c) => c,
) {
  function Branch() {
    const controller = useCommentThread({
      source: { on: "review", id: "r1", ownerId: "o1" },
      viewerId: "v1",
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
        controller: adjust(controller),
        canReply: true,
        baseDepth: 0,
        onOpen: () => {},
      },
    });
  }
  return withKey(true, () =>
    clean(renderToStaticMarkup(createElement(Branch))),
  );
}

test("a thread draws a comment's GIF, alone or with words, and never a removed one's", () => {
  // A GIF alone is the GIF, not a name over nothing.
  const alone = branch(row());
  assert.equal(alone.match(/data-comment-gif=""/g)?.length, 1);
  assert.match(alone, /alt="GIF: Victory dance"/);
  const worded = branch(row({ body: "Com palavras" }));
  assert.match(worded, /Com palavras[\s\S]*data-comment-gif=""/);
  assert.doesNotMatch(
    branch(row({ body: "Oi", gif: null })),
    /data-comment-gif/,
  );
  // An answer from a build before GIFs has no `gif` at all.
  assert.doesNotMatch(
    branch(row({ body: "Oi", gif: undefined })),
    /data-comment-gif/,
  );
  assert.doesNotMatch(
    branch(row({ deleted_at: "2026-10-02T12:00:00.000Z" })),
    /data-comment-gif/,
  );
});

test("a thread's reply box and edit form take a GIF too", () => {
  const comment = row({ body: "Oi", gif: null });
  // The reply box, open under the comment: the only form drawn here.
  const replying = branch(comment, (controller) => ({
    ...controller,
    replyTo: comment.id,
  }));
  assert.match(replying, /Respondendo a Ana[\s\S]*aria-label="Adicionar GIF"/);
  assert.equal(replying.match(/aria-label="Adicionar GIF"/g)?.length, 1);
  // The edit form starts from the edit's own field, so the GIF being kept
  // is in sight (and can be replaced, or removed while there are words).
  const editing = branch(row(), (controller) => ({
    ...controller,
    editing: "c1",
    editBody: "Agora com palavras",
    gifField: (form) =>
      form === "edit"
        ? { value: VICTORY, onChange: () => {}, keepWithoutWords: true }
        : controller.gifField(form),
  }));
  assert.match(editing, /Editar comentário[\s\S]*data-gif-attachment=""/);
  assert.match(editing, /aria-label="Adicionar GIF"/);
  assert.match(editing, /aria-label="Remover GIF"/);
});

test("the comment page draws its comments' GIFs and edits them as a thread does", async () => {
  // `PageComment` and `CommentEditor` are the page's own; the page opens
  // from the inbox, push, moderation and the right-click menu, so a GIF
  // missing there is missing where most readers land.
  const page = await readFile(
    path.join(
      process.cwd(),
      "src/features/comments/components/comment-page.tsx",
    ),
    "utf8",
  );
  const part = (name: string) =>
    new RegExp(`function ${name}\\([\\s\\S]*?\\r?\\n\\}\\r?\\n`).exec(
      page,
    )?.[0] ?? "";
  assert.match(
    part("PageComment"),
    /media=\{\s*comment\.gif \?\s*\(?\s*<CommentGifView\s+gif=\{comment\.gif\}/,
  );
  assert.match(part("CommentEditor"), /gif=\{controller\.gifField\("edit"\)\}/);
});

/** Every source file under `dir`, recursively. */
async function sources(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) return sources(file);
      return /\.(ts|tsx)$/.test(entry.name) ? [file] : [];
    }),
  );
  return nested.flat();
}

test("GIFs are a comment's alone: nothing else draws the button or calls KLIPY", async () => {
  const root = process.cwd();
  const users: string[] = [];
  for (const file of await sources(path.join(root, "src"))) {
    const relative = path.relative(root, file).split(path.sep).join("/");
    const code = await readFile(file, "utf8");
    if (
      /from\s+"[^"]*(?:\/gif-button|\/gif-picker|@\/integrations\/klipy\/[^"]*)"|import\("@\/integrations\/klipy\//.test(
        code,
      )
    )
      users.push(relative);
  }
  // The comment forms and the thread's state, and KLIPY's own client.
  for (const user of users)
    assert.match(
      user,
      /^src\/(?:features\/comments\/components|integrations\/klipy)\//,
      `${user} reaches the GIF picker or KLIPY`,
    );
  assert.ok(
    users.includes("src/features/comments/components/comment-composer.tsx"),
  );
  assert.ok(
    users.includes("src/features/comments/components/comment-parts.tsx"),
  );
  // The shared field stays generic: it holds a slot, the comment forms fill it.
  const compactField = await readFile(
    path.join(root, "src/components/shared/rich-text/compact-field.tsx"),
    "utf8",
  );
  assert.doesNotMatch(compactField, /from\s+"[^"]*(?:gif-|klipy)/);
  // The picker is its own chunk, loaded when wanted.
  const button = await readFile(
    path.join(root, "src/features/comments/components/gif-button.tsx"),
    "utf8",
  );
  assert.match(button, /dynamic\(\s*\(\) => loadPicker\(\)/);
  assert.match(button, /const loadPicker = \(\) => import\("\.\/gif-picker"\)/);
});
