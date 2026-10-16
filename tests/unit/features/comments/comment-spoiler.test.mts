import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  CommentArticle,
  CommentInlineForm,
} from "@/features/comments/components/comment-parts";
import { ReportTarget } from "@/features/moderation/components/report-target";

/**
 * A comment is marked as a spoiler by its author or by staff from a report,
 * and the comment routes say so as one flag (`contains_spoilers`), along
 * with whether a removal was staff's (`removed_by_staff`). A marked comment
 * waits behind the same cover a review or a session with spoilers uses; a
 * removed one says who took it down.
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

test("a comment marked as a spoiler waits behind the spoiler cover", () => {
  const covered = render({ spoiler: true });
  // The same SpoilerCover the review and session pages use: a closed
  // details whose summary says what is covered, before the words.
  assert.match(
    covered,
    /<details[^>]*data-cover="spoiler"[^>]*><summary[^>]*>[\s\S]*Este comentário contém spoilers[\s\S]*<\/summary><p[^>]*data-context-text="true"[^>]*>O chefe final/,
  );
  assert.doesNotMatch(covered, /<details[^>]*\bopen\b/);
  // The hint for the pointer in hand: both written, CSS shows one.
  assert.match(covered, /Toque para revelar/);
  assert.match(covered, /Clique para revelar/);
  const english = render({ spoiler: true, lang: "en" });
  assert.match(english, /This comment contains spoilers/);
  assert.match(english, /Click to reveal/);
  const spanish = render({ spoiler: true, lang: "es" });
  assert.match(spanish, /Este comentario contiene spoilers/);
  assert.match(spanish, /Haz clic para revelar/);
  // Unmarked text is not covered.
  assert.doesNotMatch(render(), /data-cover/);
});

test("a removed comment has no spoiler cover and says who removed it", () => {
  const removed = render({ spoiler: true, deleted: true, body: "" });
  assert.doesNotMatch(removed, /data-cover/);
  assert.match(removed, /Comentário excluído/);
  assert.match(
    render({ deleted: true, body: "", removedByStaff: true }),
    /Removido pela moderação/,
  );
});

test("inline ||texto|| in a comment is the shared spoiler mark, mentions inside it kept", () => {
  const html = render({
    body: "Spoiler: ||o chefe é @bruna|| e o resto fica.",
  });
  // A covered button named for what it does, in the reader's language, the
  // pipes gone and the words inside it.
  assert.match(
    html,
    /<span role="button" tabindex="0" data-ui="true" data-spoiler="hidden" aria-label="Revelar spoiler"[^>]*>o chefe é<span> <a class="user-mention" href="\/pt-BR\/u\/bruna">@bruna<\/a><\/span><\/span> e o resto/,
  );
  assert.doesNotMatch(html, /\|\|/);
  assert.match(html, /e o resto fica\./);
  assert.match(
    render({ body: "||x||", lang: "en" }),
    /aria-label="Reveal spoiler"/,
  );
  assert.match(
    render({ body: "||x||", lang: "es" }),
    /aria-label="Revelar spoiler"/,
  );
  // A comment without the syntax has no mark.
  assert.doesNotMatch(render(), /data-spoiler/);
});

test("the comment forms carry the author's own spoiler switch", () => {
  const form = (checked: boolean, lang: "pt-BR" | "en" | "es" = "pt-BR") =>
    renderToStaticMarkup(
      createElement(CommentInlineForm, {
        value: "Resposta",
        lang,
        pending: false,
        submitLabel: "Responder",
        onChange: () => {},
        onCancel: () => {},
        onSubmit: () => {},
        spoiler: { checked, onCheckedChange: () => {} },
      }),
    );
  const off = form(false);
  // The shared switch, named by its label, in the footer before the counter.
  const control = /<button([^>]*role="switch"[^>]*)>/.exec(off)?.[1] ?? "";
  assert.match(control, /aria-checked="false"/);
  const label = /aria-labelledby="([^"]+)"/.exec(control)?.[1];
  assert.ok(label, "the switch is not named by its label");
  assert.ok(off.includes(`id="${label}"`), "the switch's label is missing");
  assert.match(off, /id="[^"]+"[^>]*>Contém spoilers</);
  assert.match(off, /<footer[^>]*>[\s\S]*role="switch"[\s\S]*<small>/);
  assert.match(form(true), /role="switch" aria-checked="true"/);
  assert.match(form(false, "en"), />Contains spoilers</);
  assert.match(form(false, "es"), />Contiene spoilers</);
  // Without the prop (another caller), no switch.
  assert.doesNotMatch(
    renderToStaticMarkup(
      createElement(CommentInlineForm, {
        value: "",
        lang: "pt-BR",
        pending: false,
        submitLabel: "Salvar",
        onChange: () => {},
        onCancel: () => {},
        onSubmit: () => {},
      }),
    ),
    /role="switch"/,
  );
});

test("both comment lists send the author's mark, and an edit only a change", async () => {
  for (const file of ["content-comments.tsx", "profile-comments.tsx"]) {
    const source = await readFile(
      path.join(process.cwd(), "src/features/comments/components", file),
      "utf8",
    );
    // A new comment and a reply say whether the author marked them.
    assert.match(source, /contains_spoilers: spoilers,/, file);
    assert.match(source, /<SpoilerFlagField[\s\S]*?kind="comment"/, file);
    // An edit sends the mark only when the author changed it, so saving new
    // words never stamps the author's mark on a comment staff marked.
    assert.match(
      source,
      /editSpoilers\.to !== editSpoilers\.from && \{\s*contains_spoilers: editSpoilers\.to,/,
      file,
    );
  }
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
