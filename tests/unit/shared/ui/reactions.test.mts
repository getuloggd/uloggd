import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import {
  LikeButton,
  rememberLike,
  turnLikeOver,
  type LikeState,
} from "@/components/shared/like-button";
import {
  COMMENTS_ANCHOR,
  CommentButton,
  Reactions,
} from "@/components/shared/reactions";
import {
  reactionClass,
  reactionsClass,
} from "@/components/shared/reaction-classes";
import {
  commentLabel,
  commentWords,
  likeCountLabel,
  likeLabel,
  signInToLikeLabel,
  type ReactionSubject,
  type ReactionSubjectKind,
} from "@/components/shared/reaction-labels";
import { StaffProvider } from "@/features/moderation/components/staff-context";
import { createRequire } from "node:module";
import { ListPreviewCard } from "@/features/lists/components/list-preview-card";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import type { AwardPreview } from "@/features/awards/awards";
import { ActivityStream } from "@/features/activity/components/activity-stream";
import type { SocialEntry } from "@/features/activity/types";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The site's like and comment buttons (decided 2026-10-20: "botões pra dar
 * like e comentar em qualquer lugar, igual é os de review"): one look at two
 * sizes, named for what they are about, pressed when the reader's own, and
 * on a card beside its link rather than inside it.
 */

// The award card brings its own stylesheet, which Node cannot read: it is
// required as nothing here (this file runs in a process of its own, and the
// components are loaded as CommonJS).
createRequire(import.meta.url).extensions[".css"] = (module) => {
  module.exports = {};
};
const { AwardPreviewCard } =
  await import("@/features/awards/components/award-preview-card");
// A list card draws its description with the lazy `RichText`, whose server
// drawing waits for the renderer: there before the first render.
await loadRichText();

const ROOT = process.cwd();
const LANGS = ["pt-BR", "en", "es"] as const;
const READER = "3c1d9e2f-7a6b-4c5d-8e9f-0a1b2c3d4e5f";

/** Who is reading, as the site's frame says it on every page. */
const reading = (viewerId: string | null) =>
  ({ signedIn: Boolean(viewerId), viewerId }) as Parameters<
    typeof StaffProvider
  >[0];

const html = (node: ReactNode, viewerId: string | null = null) =>
  renderToStaticMarkup(
    createElement(StaffProvider, reading(viewerId), node),
  ).replace(/<!-- -->/g, "");

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The opening tag of the first element carrying `data-reaction="<kind>"`. */
function reaction(markup: string, kind: "like" | "comment") {
  const tag = new RegExp(
    `<(a|button)\\b[^>]*data-reaction="${kind}"[^>]*>`,
  ).exec(markup);
  assert.ok(tag, `the ${kind}`);
  return { element: tag[1], tag: tag[0] };
}

const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/**
 * Whether an `<a>` or a `<button>` opens inside another: a card is a link,
 * and a control nested in a link is two controls a keyboard and a screen
 * reader cannot tell apart.
 */
function nestedControls(markup: string) {
  const found: string[] = [];
  let depth = 0;
  for (const [tag, closing] of markup.matchAll(/<(\/?)(?:a|button)\b[^>]*>/g)) {
    if (closing) depth = Math.max(0, depth - 1);
    else {
      if (depth > 0) found.push(tag.slice(0, 120));
      depth += 1;
    }
  }
  return found;
}

const subject: ReactionSubject = { kind: "list", name: "Congresso Games" };

function like(
  props: Partial<Parameters<typeof LikeButton>[0]> = {},
  viewerId: string | null = READER,
) {
  return html(
    createElement(LikeButton, {
      contentType: "list",
      contentId: "11111111-1111-4111-8111-111111111111",
      count: 2,
      liked: false,
      lang: "pt-BR",
      subject,
      ...props,
    }),
    viewerId,
  );
}

test("a like turns over at once and keeps the database's answer", async () => {
  const shown: LikeState[] = [];
  const settled = await turnLikeOver(
    { liked: false, count: 2 },
    async () => ({ data: { liked: true, like_count: 5 }, error: null }),
    (state) => shown.push(state),
  );
  // At once, before the answer; then the answer, which may count others'.
  assert.deepEqual(shown, [
    { liked: true, count: 3 },
    { liked: true, count: 5 },
  ]);
  assert.deepEqual(settled, { liked: true, count: 5 });

  // And back: an unlike counts down, never under zero.
  const back: LikeState[] = [];
  await turnLikeOver(
    { liked: true, count: 0 },
    async () => ({ data: { liked: false, like_count: 0 }, error: null }),
    (state) => back.push(state),
  );
  assert.deepEqual(back[0], { liked: false, count: 0 });
});

test("a refused like puts back what was there", async () => {
  for (const error of [
    new Error("offline"),
    { status: 429, code: "rate_limited" },
    { status: 401, code: "unauthenticated" },
  ]) {
    const shown: LikeState[] = [];
    const settled = await turnLikeOver(
      { liked: false, count: 7 },
      async () => ({ data: null, error }),
      (state) => shown.push(state),
    );
    assert.deepEqual(shown, [
      { liked: true, count: 8 },
      { liked: false, count: 7 },
    ]);
    assert.deepEqual(settled, { liked: false, count: 7 });
  }
  // An answer without its data is a refusal too.
  const settled = await turnLikeOver(
    { liked: true, count: 1 },
    async () => ({ data: null, error: null }),
    () => {},
  );
  assert.deepEqual(settled, { liked: true, count: 1 });
});

test("a like settled in this visit outranks a page brought back from before it", () => {
  // Back and forward draw a page from the payload it was first drawn with:
  // the heart pressed since must come back pressed, or its next press would
  // take the like away. Only for the reader who pressed it.
  const id = "22222222-2222-4222-8222-222222222222";
  rememberLike(READER, "list", id, { liked: true, count: 3 });
  const back = reaction(
    like({ contentId: id, liked: false, count: 2 }),
    "like",
  );
  assert.match(back.tag, /aria-pressed="true"/);
  const markup = like({ contentId: id, liked: false, count: 2 });
  assert.match(markup, />3</);

  const other = reaction(
    like(
      { contentId: id, liked: false, count: 2 },
      "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
    ),
    "like",
  );
  assert.match(other.tag, /aria-pressed="false"/);
});

test("the like says what it likes, its count, and whether it is the reader's", () => {
  const off = like();
  const button = reaction(off, "like");
  assert.equal(button.element, "button");
  assert.equal(attribute(button.tag, "type"), "button");
  assert.equal(attribute(button.tag, "aria-pressed"), "false");
  assert.equal(
    attribute(button.tag, "aria-label"),
    "Curtir a lista Congresso Games",
  );
  assert.equal(attribute(button.tag, "data-liked"), undefined);
  assert.equal(attribute(button.tag, "data-context-action"), "like");
  // The count shows beside the heart and is the button's description.
  const described = attribute(button.tag, "aria-describedby");
  assert.ok(described);
  assert.match(
    off,
    new RegExp(
      `<span id="${escape(described)}" class="sr-only">2 curtidas</span>`,
    ),
  );
  assert.match(off, /<span aria-hidden="true">2<\/span>/);
  assert.match(off, /<svg[^>]*fill="none"[^>]*lucide-heart/);
  // The name stays when pressed: `aria-pressed` says it, the heart fills and
  // the liked colour is the reader's own.
  const on = reaction(like({ liked: true, count: 3 }), "like").tag;
  assert.equal(attribute(on, "aria-pressed"), "true");
  assert.equal(attribute(on, "data-liked"), "true");
  assert.equal(attribute(on, "aria-label"), "Curtir a lista Congresso Games");
  assert.match(
    like({ liked: true }),
    /<svg[^>]*fill="currentColor"[^>]*lucide-heart/,
  );
  assert.match(on, /\bdata-liked:text-liked\b/);
  // Never disabled while its answer is on the way: a disabled button drops
  // the keyboard's focus.
  assert.doesNotMatch(off, /\bdisabled\b/);
  // Migrated: its look is its own, and the specs' hook stays.
  assert.equal(attribute(button.tag, "data-ui"), "true");
  assert.match(button.tag, /\bcontent-like\b/);
});

test("the like and the comment speak each language", () => {
  const cases: Record<
    UiLang,
    { like: string; count: string; signIn: string; comment: string }
  > = {
    "pt-BR": {
      like: "Curtir a lista Congresso Games",
      count: "1 curtida",
      signIn: "Entre para curtir a lista Congresso Games",
      comment: "3 comentários na lista Congresso Games",
    },
    en: {
      like: "Like the list Congresso Games",
      count: "1 like",
      signIn: "Sign in to like the list Congresso Games",
      comment: "3 comments on the list Congresso Games",
    },
    es: {
      like: "Dar me gusta a la lista Congresso Games",
      count: "1 me gusta",
      signIn: "Inicia sesión para dar me gusta a la lista Congresso Games",
      comment: "3 comentarios en la lista Congresso Games",
    },
  };
  for (const lang of LANGS) {
    const want = cases[lang];
    assert.equal(likeLabel(subject, lang), want.like);
    assert.equal(likeCountLabel(1, lang), want.count);
    assert.equal(signInToLikeLabel(subject, lang), want.signIn);
    assert.equal(commentLabel(subject, 3, lang), want.comment);
    const markup = like({ lang, count: 1 });
    assert.equal(
      attribute(reaction(markup, "like").tag, "aria-label"),
      want.like,
    );
    assert.match(markup, new RegExp(`class="sr-only">${escape(want.count)}<`));
    assert.equal(
      attribute(reaction(like({ lang }, null), "like").tag, "aria-label"),
      want.signIn,
    );
  }
  // Every kind, named in every language, without a long dash anywhere.
  const kinds: ReactionSubjectKind[] = [
    "list",
    "tierlist",
    "award",
    "shot",
    "clip",
    "review",
    "session",
  ];
  const said = new Set<string>();
  for (const kind of kinds)
    for (const lang of LANGS) {
      const thing = { kind, name: "Celeste" };
      for (const words of [
        likeLabel(thing, lang),
        signInToLikeLabel(thing, lang),
        commentLabel(thing, 0, lang),
        commentLabel(thing, 0, lang, true),
        commentLabel(thing, 2, lang),
      ]) {
        assert.match(words, /Celeste$/, words);
        assert.ok(!words.includes("\u2014"), words);
        said.add(words);
      }
    }
  // No two kinds are called the same in one language.
  assert.equal(said.size, kinds.length * LANGS.length * 5);
  assert.equal(
    likeLabel({ kind: "shot", name: "Celeste" }, "es"),
    "Dar me gusta al shot de Celeste",
  );
  assert.equal(
    commentLabel({ kind: "review", name: "Celeste" }, 0, "pt-BR", true),
    "Comentar na avaliação de Celeste",
  );
  // Without a subject, on an item's own page, the plain words.
  assert.equal(likeLabel(undefined, "pt-BR"), "Curtir");
  assert.equal(likeLabel(undefined, "es"), "Me gusta");
  assert.equal(commentWords(0, "pt-BR"), "Comentar");
  assert.equal(commentWords(1, "pt-BR"), "1 comentário");
  assert.equal(commentWords(4, "en"), "4 comments");
  assert.equal(commentWords(4, "es"), "4 comentarios");
});

test("signed out, the like is the way in to sign in, back to the page", () => {
  const markup = like({}, null);
  const link = reaction(markup, "like");
  assert.equal(link.element, "a");
  assert.match(attribute(link.tag, "href") ?? "", /^\/pt-BR\/login\?next=/);
  assert.equal(attribute(link.tag, "aria-pressed"), undefined);
  assert.doesNotMatch(markup, /<button/);
  // Its count still shows.
  assert.match(markup, /<span aria-hidden="true">2<\/span>/);
  // The page that knows says so; otherwise the site's frame does.
  assert.equal(reaction(like({ canLike: false }), "like").element, "a");
  assert.equal(
    reaction(like({ canLike: true }, null), "like").element,
    "button",
  );
  assert.equal(reaction(like({}, READER), "like").element, "button");
});

test("the comment leads to the conversation, or opens it where it is", async () => {
  const post = (count: number, lang: UiLang = "pt-BR") =>
    html(
      createElement(CommentButton, {
        href: "/pt-BR/review/Abc2345678",
        count,
        subject: { kind: "review", name: "Celeste" },
        lang,
      }),
    );
  const none = reaction(post(0), "comment").tag;
  assert.equal(
    attribute(none, "href"),
    `/pt-BR/review/Abc2345678#${COMMENTS_ANCHOR}`,
  );
  assert.equal(
    attribute(none, "aria-label"),
    "Comentar na avaliação de Celeste",
  );
  assert.match(post(0), />Comentar<\/span>/);
  assert.match(post(3), />3 comentários<\/span>/);
  assert.equal(
    attribute(reaction(post(3), "comment").tag, "aria-label"),
    "3 comentários na avaliação de Celeste",
  );
  assert.match(post(1, "en"), />1 comment<\/span>/);
  // A card's shows the number, zero too, and is named by it.
  const card = html(
    createElement(CommentButton, {
      href: "/pt-BR/lists/List12345",
      count: 0,
      subject,
      lang: "pt-BR",
      size: "card",
    }),
  );
  assert.match(card, /<span>0<\/span>/);
  assert.equal(
    attribute(reaction(card, "comment").tag, "aria-label"),
    "0 comentários na lista Congresso Games",
  );
  // Where the thread is already on the page, a press that opens it.
  const inline = html(
    createElement(CommentButton, {
      onClick() {},
      expanded: false,
      count: 2,
      lang: "pt-BR",
    }),
  );
  const button = reaction(inline, "comment");
  assert.equal(button.element, "button");
  assert.equal(attribute(button.tag, "aria-expanded"), "false");
  // The anchor is the thread's heading (which also carries the room it
  // keeps under the sticky header, comment-anchor.test.mts).
  const thread = await readFile(
    path.join(ROOT, "src/features/comments/components/content-comments.tsx"),
    "utf8",
  );
  assert.match(thread, new RegExp(`<h2 id="${COMMENTS_ANCHOR}"[ >]`));
});

test("one look, two sizes: the review row's and a card's", () => {
  const tokens = (classes: string) => classes.split(/\s+/);
  const post = tokens(reactionClass({ size: "post", kind: "like" }));
  const card = tokens(reactionClass({ size: "card", kind: "like" }));
  // The review row's: 32px, 10px in, 8px corners, 11px type.
  for (const name of ["min-h-8", "px-2.5", "rounded-8", "text-11"])
    assert.ok(post.includes(name), name);
  // A card's: 24px, the smallest target WCAG 2.5.8 accepts, at the facts'
  // type, over the card's link layer.
  for (const name of [
    "h-6",
    "rounded-6",
    "text-[0.65625rem]",
    "relative",
    "z-2",
  ])
    assert.ok(card.includes(name), name);
  // The same shape and colours.
  const shared = (list: string[]) =>
    list.filter((name) =>
      /^(?:border|bg-|text-dim|hover:|data-liked:|focus-visible:)/.test(name),
    );
  assert.deepEqual(shared(card), shared(post));
  for (const list of [post, card]) {
    assert.ok(list.includes("border-edge"));
    assert.ok(list.includes("data-liked:text-liked"));
  }
  const comment = tokens(reactionClass({ kind: "comment" }));
  assert.ok(comment.includes("hover:text-fg"));
  assert.ok(!comment.some((name) => name.includes("liked")));
  // No stock palette and no type that sets a line height.
  for (const name of [...post, ...card, ...comment]) {
    assert.doesNotMatch(
      name,
      /^(?:[a-z-]+:)*(?:text|bg|border)-(?:gray|zinc|slate|red|pink|rose)-\d/,
    );
    assert.doesNotMatch(name, /^text-(?:xs|sm|base)$/);
  }
  assert.ok(tokens(reactionsClass("card")).includes("flex-none"));
});

test("no native tooltip on either button", () => {
  for (const markup of [
    like(),
    like({}, null),
    html(
      createElement(Reactions, {
        like: { on: "screenshot", id: "s", count: 1, liked: true },
        comments: { href: "/pt-BR/shot/Shot123", count: 4 },
        subject: { kind: "shot", name: "Celeste" },
        lang: "pt-BR",
      }),
      READER,
    ),
  ])
    assert.doesNotMatch(markup, /\stitle=/);
});

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

test("a list card and an award card gain the buttons beside their link, never in it", () => {
  const list = html(
    createElement(ListPreviewCard, {
      list: {
        id: "22222222-2222-4222-8222-222222222222",
        publicId: "List123456",
        name: "Congresso Games",
        description: "Os melhores",
        visibility: "PUBLIC",
        kind: "COLLECTION",
        count: 12,
        owner: {
          id: "o",
          username: "ana",
          display_name: "Ana",
          avatar_url: null,
          verified: false,
        },
      },
      covers: [],
      lang: "pt-BR",
      likes: 4,
      likedByViewer: true,
      comments: 1,
    }),
    READER,
  );
  assert.deepEqual(nestedControls(list), []);
  const liked = reaction(list, "like").tag;
  assert.equal(
    attribute(liked, "aria-label"),
    "Curtir a lista Congresso Games",
  );
  assert.equal(attribute(liked, "aria-pressed"), "true");
  assert.equal(
    attribute(reaction(list, "comment").tag, "href"),
    "/pt-BR/lists/List123456#content-comments-title",
  );
  // Keyboard order: the card's link, its author, its like, its comment,
  // then the report flag a reader who is not the owner gets (2026-10-22:
  // the review card's row, icons on a card). Staff's shield follows it; the
  // staff flag is resolved in the browser, so it is pinned by its source in
  // staff-remove-style.test.mts.
  const order = [...list.matchAll(/<(?:a|button)\b[^>]*>/g)].map(
    ([tag]) =>
      attribute(tag, "data-reaction") ??
      attribute(tag, "data-context-action") ??
      (/list-preview-owner/.test(tag) ? "author" : "card"),
  );
  assert.deepEqual(order, ["card", "author", "like", "comment", "report"]);
  const report = /<button\b[^>]*data-context-action="report"[^>]*>/.exec(
    list,
  )?.[0];
  assert.ok(report, "the report flag");
  assert.equal(attribute(report, "aria-label"), "Denunciar lista");
  assert.equal(attribute(report, "aria-haspopup"), "dialog");
  // At the card buttons' size and in their group, without being one of the
  // pair the specs count by `data-reaction`.
  for (const utility of ["h-6", "w-6", "rounded-6", "z-2"])
    assert.ok(
      attribute(report, "class")?.split(/\s+/).includes(utility),
      utility,
    );
  assert.doesNotMatch(report, /data-reaction=/);
  assert.doesNotMatch(report, /\stitle=/);
  // The flag takes 28px of the facts' line, so who sees the list gives way
  // 28px sooner beside it, and the count is still never cut.
  assert.match(list, /class="[^"]*\bgroup\/facts\b[^"]*"/);
  assert.match(
    list,
    /@max-\[16\.75rem\]\/facts:group-has-\[\[data-context-action=report\]\]\/facts:sr-only/,
  );
  assert.match(
    list,
    /@max-\[12\.25rem\]\/facts:group-has-\[\[data-context-action=report\]\]\/facts:sr-only/,
  );
  // A listing of one person's lists has no byline: the card is told whose
  // they are. Nobody is offered a report about their own list, nor a
  // signed-out reader one at all.
  for (const [viewer, offered] of [
    [READER, true],
    ["o", false],
    [null, false],
  ] as const)
    assert.equal(
      /data-context-action="report"/.test(
        html(
          createElement(ListPreviewCard, {
            list: {
              id: "22222222-2222-4222-8222-222222222222",
              name: "Congresso Games",
              description: null,
              visibility: "PUBLIC",
              count: 12,
              ownerId: "o",
              ownerUsername: "ana",
            },
            covers: [],
            lang: "pt-BR",
          }),
          viewer,
        ),
      ),
      offered,
      String(viewer),
    );
  // A tierlist is liked as one.
  const tier = html(
    createElement(ListPreviewCard, {
      list: {
        id: "t",
        name: "Tier",
        description: null,
        visibility: "PUBLIC",
        kind: "TIERLIST",
        count: 3,
      },
      covers: [],
      lang: "en",
    }),
    READER,
  );
  assert.equal(
    attribute(reaction(tier, "like").tag, "aria-label"),
    "Like the tierlist Tier",
  );

  const award = (status: "PUBLISHED" | "DRAFT") =>
    html(
      createElement(AwardPreviewCard, {
        award: {
          id: "33333333-3333-4333-8333-333333333333",
          public_id: "Award12345",
          name: "Melhores de 2026",
          year: 2026,
          mode: "MANUAL",
          status,
          visibility: "PUBLIC",
          updated_at: "2026-10-20T00:00:00.000Z",
          rules: "",
          category_count: 3,
          winner_count: 2,
          author: {
            id: "o",
            username: "ana",
            display_name: "Ana",
            avatar_url: null,
            verified: false,
          },
          like_count: 0,
          liked_by_viewer: false,
          comment_count: 2,
          rows: [],
        } as unknown as AwardPreview,
        lang: "es",
      }),
      READER,
    );
  const published = award("PUBLISHED");
  assert.deepEqual(nestedControls(published), []);
  assert.equal(
    attribute(reaction(published, "like").tag, "aria-label"),
    "Dar me gusta a la premiación Melhores de 2026",
  );
  assert.equal(
    attribute(reaction(published, "comment").tag, "href"),
    "/es/awards/Award12345#content-comments-title",
  );
  // A draft is its owner's alone: nobody to like it yet.
  assert.doesNotMatch(award("DRAFT"), /data-reaction=/);
});

test("a post in the feed wears the same pair, named for the post", () => {
  const entry = (overrides: Partial<SocialEntry>) =>
    ({
      id: "00000000-0000-4000-8000-000000000001",
      publicId: "Abc2345678",
      kind: "review",
      profileId: "00000000-0000-4000-8000-000000000002",
      profile: {
        username: "ana",
        display_name: "Ana",
        avatar_url: null,
        verified: false,
      },
      igdbId: 1,
      gameSlug: "celeste",
      game: null,
      content: null,
      spoilers: false,
      visibility: "PUBLIC",
      createdAt: "2026-10-01T12:00:00.000Z",
      likes: 1,
      likedByViewer: true,
      comments: 0,
      ...overrides,
    }) as SocialEntry;
  const feed = (item: SocialEntry, viewerId: string | null = READER) =>
    html(
      createElement(
        AppRouterContext.Provider,
        { value: router },
        createElement(ActivityStream, {
          entries: [item],
          lang: "pt-BR",
          viewerId,
        }),
      ),
      viewerId,
    );
  const review = feed(entry({}));
  const likeTag = reaction(review, "like").tag;
  assert.equal(
    attribute(likeTag, "aria-label"),
    "Curtir a avaliação de Celeste",
  );
  assert.equal(attribute(likeTag, "aria-pressed"), "true");
  assert.equal(
    reactionClass({ kind: "like" }),
    reactionClass({ size: "post", kind: "like" }),
  );
  const commentTag = reaction(review, "comment").tag;
  assert.equal(
    attribute(commentTag, "href"),
    "/pt-BR/review/Abc2345678#content-comments-title",
  );
  assert.equal(
    attribute(commentTag, "aria-label"),
    "Comentar na avaliação de Celeste",
  );
  assert.deepEqual(nestedControls(review), []);
  // A session, and a clip, by what they are.
  assert.equal(
    attribute(
      reaction(feed(entry({ kind: "diary" })), "like").tag,
      "aria-label",
    ),
    "Curtir a sessão de Celeste",
  );
  assert.equal(
    attribute(
      reaction(
        feed(entry({ kind: "screenshot", mediaKind: "clip", comments: 2 })),
        "comment",
      ).tag,
      "aria-label",
    ),
    "2 comentários no clip de Celeste",
  );
  // A session without a page has nowhere to reply yet.
  assert.doesNotMatch(
    feed(entry({ kind: "diary", publicId: undefined })),
    /data-reaction="comment"/,
  );
  // The old comment link's class is gone: its look is the shared one.
  assert.doesNotMatch(review, /activity-comment-link/);
});
