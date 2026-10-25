import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import type { CommentGif } from "@/features/comments/comment-types";
import {
  commentGifOf,
  ReportTarget,
} from "@/features/moderation/components/report-target";
import type { CaseTarget } from "@/features/moderation/types";
import type { UiLang } from "@/shared/i18n/ui-text";

// The comment's words are drawn through the lazy boundary, whose renderer the
// server loads as the module is read; here it is waited for.
await loadRichText();

/**
 * A comment's GIF in the moderation console (migration 0140 sends it with the
 * target and with the comment a reply answered). A moderator sees its still,
 * KLIPY's poster, never playing, at its own proportions, with its title, and
 * nothing of the console sent to KLIPY with it. A case reported for sexual
 * content, child safety or violence covers it as it covers a shot.
 */

const GIF: CommentGif = {
  provider: "klipy",
  slug: "dancing-cat-1",
  title: "Dancing cat",
  width: 480,
  height: 270,
  mp4: "https://static.klipy.com/ii/abc/de/fg/cat.mp4",
  webp: "https://static1.klipy.com/ii/abc/de/fg/cat.webp",
  poster: "https://static2.klipy.com/ii/abc/de/fg/cat.jpg",
};

function render(
  target: Partial<CaseTarget>,
  reason = "SPAM",
  lang: UiLang = "pt-BR",
) {
  return renderToStaticMarkup(
    createElement(ReportTarget, {
      target: {
        kind: "CONTENT_COMMENT",
        id: "c1",
        exists: true,
        deleted: false,
        public_id: "Com1234567",
        excerpt: "",
        posted_on: {
          kind: "REVIEW",
          id: "r1",
          exists: true,
          public_id: "Rev1234567",
        },
        ...target,
      } as CaseTarget,
      reason,
      lang,
      full: true,
    }),
  ).replace(/<!-- -->/g, "");
}

test("a reported comment's GIF is its still, sized from its own proportions", () => {
  const html = render({ body: "olha isso", gif: GIF });
  const img = /<img[^>]*cat\.jpg[^>]*>/.exec(html)?.[0] ?? "";
  assert.ok(img, html);
  assert.match(
    img,
    /src="https:\/\/static2\.klipy\.com\/ii\/abc\/de\/fg\/cat\.jpg"/,
  );
  assert.match(img, /referrerPolicy="no-referrer"/i);
  assert.match(img, /alt="GIF: Dancing cat"/);
  assert.match(img, /width="480"/);
  assert.match(img, /height="270"/);
  assert.match(img, /aspect-ratio:480 \/ 270/);
  // In the case's box: 240px wide at most, so a 480px GIF is drawn at 240.
  assert.match(html, /<figure[^>]*style="width:240px"[^>]*data-moderation-gif/);
  // The title is shown, and the words stay beside it.
  assert.match(html, />Dancing cat</);
  assert.match(html, /olha isso/);
  // Never the video: nothing plays by itself in the console.
  assert.doesNotMatch(html, /<video|autoplay|cat\.mp4|cat\.webp/i);
});

test("a comment that is a GIF alone is not said to have no text", () => {
  const html = render({ body: "", gif: GIF });
  assert.match(html, /cat\.jpg/);
  assert.doesNotMatch(html, /Sem texto/);
  // Without one, an empty comment still says so.
  assert.match(render({ body: "" }), /Sem texto/);
});

test("a tall GIF is held to the box's height", () => {
  const tall = { ...GIF, width: 300, height: 600 };
  const html = render({ body: "x", gif: tall });
  // 240px tall at most: 120px wide for a 1:2 GIF.
  assert.match(html, /style="width:120px"/);
});

test("a case reported for what covers pictures covers the GIF too", () => {
  for (const reason of ["SEXUAL_CONTENT", "CHILD_SAFETY", "VIOLENCE"]) {
    const html = render({ body: "x", gif: GIF }, reason);
    assert.match(html, /<details/, reason);
    assert.match(html, /Conteúdo sensível/, reason);
  }
  assert.doesNotMatch(render({ body: "x", gif: GIF }, "SPAM"), /<details/);
});

test("the comment a reply answered shows its GIF, in the quote's box", () => {
  const html = render({
    body: "concordo",
    parent_id: "p1",
    parent: {
      id: "p1",
      excerpt: "",
      deleted: false,
      owner: null,
      gif: GIF,
    },
  });
  assert.match(html, /Em resposta a/);
  assert.match(html, /cat\.jpg/);
  // 160px wide at most, 120 tall: a 16:9 GIF at 160.
  assert.match(html, /style="width:160px"/);
});

test("only a GIF the routes would accept is drawn", () => {
  assert.equal(commentGifOf({ gif: GIF }), GIF);
  assert.equal(commentGifOf({}), null);
  assert.equal(commentGifOf(null), null);
  assert.equal(commentGifOf({ gif: null }), null);
  // Off KLIPY's hosts, or a shape the database would refuse.
  assert.equal(
    commentGifOf({ gif: { ...GIF, poster: "https://example.com/cat.jpg" } }),
    null,
  );
  assert.equal(commentGifOf({ gif: { ...GIF, extra: true } }), null);
  const html = render({
    body: "x",
    gif: { ...GIF, poster: "https://example.com/cat.jpg" },
  });
  assert.doesNotMatch(html, /example\.com|data-moderation-gif/);
});

test("the removal's confirmation and an account's content show the GIF too", async () => {
  const read = (file: string) =>
    readFile(
      path.join(process.cwd(), "src/features/moderation/components", file),
      "utf8",
    );
  const dialogs = await read("moderation-dialogs.tsx");
  assert.match(dialogs, /const gif = commentGifOf\(context\.target\);/);
  assert.match(
    dialogs,
    /covered=\{context\.reasons\.some\(\(one\) => coversPictures\(one\.reason\)\)\}/,
  );
  const accounts = await read("account-panel.tsx");
  assert.match(accounts, /const gif = commentGifOf\(item\);/);
  assert.match(
    accounts,
    /<ModerationGif gif=\{gif\} lang=\{lang\} size="row" \/>/,
  );
  // KLIPY's media load straight from KLIPY, never through the site's image
  // pipeline, and never play in the console.
  const target = await read("report-target.tsx");
  const still = /export function ModerationGif[\s\S]*?\r?\n}\r?\n/.exec(
    target,
  )?.[0];
  assert.ok(still, "ModerationGif is in report-target.tsx");
  assert.doesNotMatch(still, /<Image\b|<video\b|getMediaUrl/);
});
