import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CommentArticle } from "@/features/comments/components/comment-parts";
import { ReportTarget } from "@/features/moderation/components/report-target";

/**
 * Staff can mark a comment as a spoiler from a report, and the comment
 * routes now say so (`contains_spoilers`), along with whether a removal was
 * staff's (`removed_by_staff`). A marked comment waits behind the same
 * disclosure a review or a session with spoilers uses; a removed one says who
 * took it down.
 */

function render(overrides: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    createElement(CommentArticle, {
      id: "Com12345",
      deleted: false,
      lang: "pt-BR",
      username: "ana",
      name: "Ana",
      avatarUrl: null,
      createdAt: "2026-10-01T12:00:00.000Z",
      body: "O chefe final é o irmão dela.",
      ...overrides,
    } as Parameters<typeof CommentArticle>[0]),
  ).replace(/<!-- -->/g, "");
}

test("a comment marked as a spoiler waits behind the spoiler disclosure", () => {
  const covered = render({ spoiler: true });
  // The same `details.spoiler-content` the review and session pages use,
  // closed, with the words inside it.
  assert.match(
    covered,
    /<details class="spoiler-content"><summary>[\s\S]*Mostrar comentário com spoilers<\/summary><p[^>]*data-context-text="true"[^>]*>O chefe final/,
  );
  assert.doesNotMatch(covered, /<details[^>]*\bopen\b/);
  const english = render({ spoiler: true, lang: "en" });
  assert.match(english, /Show spoiler comment/);
  const spanish = render({ spoiler: true, lang: "es" });
  assert.match(spanish, /Mostrar comentario con spoilers/);
  // Unmarked text is not covered.
  assert.doesNotMatch(render(), /spoiler-content/);
});

test("a removed comment has no spoiler cover and says who removed it", () => {
  const removed = render({ spoiler: true, deleted: true, body: "" });
  assert.doesNotMatch(removed, /spoiler-content/);
  assert.match(removed, /Comentário excluído/);
  assert.match(
    render({ deleted: true, body: "", removedByStaff: true }),
    /Removido pela moderação/,
  );
});

test("both comment lists pass the routes' flags to the article", async () => {
  for (const file of ["content-comments.tsx", "profile-comments.tsx"]) {
    const source = await readFile(
      path.join(process.cwd(), "src/features/comments/components", file),
      "utf8",
    );
    assert.match(source, /removedByStaff=\{comment\.removed_by_staff\}/, file);
    assert.match(source, /spoiler=\{comment\.contains_spoilers\}/, file);
    assert.match(source, /contains_spoilers: boolean;/, file);
    assert.match(source, /removed_by_staff: boolean;/, file);
  }
});

test("the console's preview of a removed comment says who removed it", () => {
  const preview = (removed_by_staff: boolean, lang: "pt-BR" | "en" = "pt-BR") =>
    renderToStaticMarkup(
      createElement(ReportTarget, {
        target: {
          kind: "CONTENT_COMMENT",
          id: "c1",
          exists: true,
          deleted: true,
          removed_by_staff,
        },
        reason: "HARASSMENT",
        lang,
      }),
    );
  assert.match(preview(true), /Comentário removido pela moderação/);
  assert.match(preview(true, "en"), /Comment removed by moderation/);
  // The author's or the post owner's delete, in the thread's own words.
  assert.match(preview(false), /Comentário excluído/);
  assert.doesNotMatch(preview(false), /moderação/);
});
