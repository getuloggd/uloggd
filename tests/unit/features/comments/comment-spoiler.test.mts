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
import { editSpoilerMark } from "@/features/comments/comments";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";

// The words are drawn through the lazy boundary, whose renderer the server
// loads as the module is read; here it is waited for, as no request has to.
await loadRichText();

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
  // The words are the comment's rich text (`RichText`), its paragraphs
  // inside the element that holds the text as written, which the context
  // menu copies.
  assert.match(
    covered,
    /<details[^>]*data-cover="spoiler"[^>]*><summary[^>]*>[\s\S]*Este comentário contém spoilers[\s\S]*<\/summary><div[^>]*data-context-text="O chefe final é o irmão dela\."[^>]*><p>O chefe final/,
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
    /<span role="button" tabindex="0" data-ui="true" data-spoiler="hidden" aria-label="Revelar spoiler"[^>]*>o chefe é <a class="user-mention" href="\/pt-BR\/u\/bruna">@bruna<\/a><\/span> e o resto/,
  );
  // Only the text as written, which the context menu copies, keeps them.
  assert.doesNotMatch(html.replace(/ data-context-text="[^"]*"/, ""), /\|\|/);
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
  assert.match(off, /<footer[^>]*>[\s\S]*role="switch"[\s\S]*<small\b/);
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

/**
 * Both lists, an item's and the wall, write through one thread state
 * (`use-comment-thread.ts`) and draw through one branch and composer, so
 * each check below reads the one place that does it.
 */
const COMPONENTS = "src/features/comments/components";
const source = (file: string) =>
  readFile(
    path.join(
      process.cwd(),
      file.includes("/") ? file : `${COMPONENTS}/${file}`,
    ),
    "utf8",
  );

test("both comment lists share the thread that writes and draws them", async () => {
  for (const file of ["content-comments.tsx", "profile-comments.tsx"]) {
    const list = await source(file);
    assert.match(list, /useCommentThread\(\{/, file);
    assert.match(list, /<CommentComposer\b/, file);
    assert.match(list, /<CommentThread\b/, file);
  }
});

test("both comment lists send the author's mark, and an edit only a change", async () => {
  const thread = await source("use-comment-thread.ts");
  // A new comment and a reply say whether the author marked them.
  assert.match(thread, /contains_spoilers: spoilers,/);
  for (const file of ["comment-composer.tsx", "comment-parts.tsx"])
    assert.match(
      await source(file),
      /<SpoilerFlagField[\s\S]*?kind="comment"/,
      file,
    );
  // An edit sends the mark only when the author changed it, so saving new
  // words never stamps the author's mark on a comment staff marked.
  assert.match(
    thread,
    /editSpoilers\.to !== editSpoilers\.from && \{\s*contains_spoilers: editSpoilers\.to,/,
  );
});

test("an edit's switch starts from the author's own mark, and says when staff's stays", () => {
  // Staff marked it: the author's switch is off, and the form says why the
  // comment stays covered. The combined flag used to start the switch on,
  // and switching it off saved nothing.
  assert.deepEqual(
    editSpoilerMark({ author_spoilers: false, staff_spoilers: true }),
    { from: false, to: false, staff: true },
  );
  assert.deepEqual(
    editSpoilerMark({ author_spoilers: true, staff_spoilers: false }),
    { from: true, to: true, staff: false },
  );
  assert.deepEqual(
    editSpoilerMark({ author_spoilers: true, staff_spoilers: true }),
    { from: true, to: true, staff: true },
  );
  // An answer from a replica still on the build before the two marks were
  // apart has neither: unmarked, and an unchanged switch sends nothing.
  assert.deepEqual(editSpoilerMark({}), {
    from: false,
    to: false,
    staff: false,
  });

  const form = (staff: boolean | undefined, lang: "pt-BR" | "en" | "es") =>
    renderToStaticMarkup(
      createElement(CommentInlineForm, {
        value: "Editado",
        lang,
        pending: false,
        submitLabel: "Salvar",
        onChange: () => {},
        onCancel: () => {},
        onSubmit: () => {},
        spoiler: { checked: false, staff, onCheckedChange: () => {} },
      }),
    );
  const notes: Record<"pt-BR" | "en" | "es", string> = {
    "pt-BR":
      "A moderação marcou este comentário como spoiler, então ele continua coberto.",
    en: "Moderation marked this comment as a spoiler, so it stays covered.",
    es: "La moderación marcó este comentario como spoiler, así que sigue cubierto.",
  };
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const html = form(true, lang);
    const note = new RegExp(`<span id="([^"]+)"[^>]*>${notes[lang]}</span>`);
    const id = note.exec(html)?.[1];
    assert.ok(id, `the staff note is missing in ${lang}`);
    // Under the switch's row, and read with the switch.
    assert.match(html, new RegExp(`</footer>(?:</div>)*\\s*<span id="${id}"`));
    const control = /<button([^>]*role="switch"[^>]*)>/.exec(html)?.[1] ?? "";
    assert.match(control, new RegExp(`aria-describedby="${id}"`));
  }
  const plain = form(undefined, "pt-BR");
  assert.doesNotMatch(plain, /moderação/);
  assert.doesNotMatch(
    /<button([^>]*role="switch"[^>]*)>/.exec(plain)?.[1] ?? "",
    /aria-describedby/,
  );
});

test("both comment lists start an edit from the author's mark", async () => {
  // The rows both lists read, item and wall.
  const types = await source("src/features/comments/comment-types.ts");
  assert.match(types, /author_spoilers\?: boolean;/);
  assert.match(types, /staff_spoilers\?: boolean;/);
  const thread = await source("use-comment-thread.ts");
  assert.match(thread, /setEditSpoilers\(editSpoilerMark\(comment\)\)/);
  const branch = await source("comment-branch.tsx");
  assert.match(branch, /staff: controller\.editSpoilers\.staff,/);
  for (const file of [thread, branch])
    assert.doesNotMatch(file, /from: comment\.contains_spoilers/);
});

test("both comment lists pass the routes' flags to the article", async () => {
  const branch = await source("comment-branch.tsx");
  assert.match(branch, /removedByStaff=\{comment\.removed_by_staff\}/);
  assert.match(branch, /spoiler=\{comment\.contains_spoilers\}/);
  const types = await source("src/features/comments/comment-types.ts");
  assert.match(types, /contains_spoilers: boolean;/);
  assert.match(types, /removed_by_staff: boolean;/);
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

test("the context menu copies a comment as its author wrote it", async () => {
  // Drawn, an emoji is a picture and a numbered list's numbers come from
  // CSS, so the drawing's text loses both; the element holds the text.
  const body = "jogo 🎮 legal\n\n1. um\n2. dois";
  const html = render({ body });
  assert.ok(html.includes(`data-context-text="${body}"`), html);
  assert.match(html, /<img[^>]*alt="🎮"/);
  const menu = await readFile(
    path.join(
      process.cwd(),
      "src/features/context-menu/components/site-context-menu.tsx",
    ),
    "utf8",
  );
  assert.match(
    menu,
    /querySelector<HTMLElement>\("\[data-context-text\]"\)\s*\?\.dataset\.contextText/,
  );
});

test("an edit's field is named for what it does", async () => {
  const html = renderToStaticMarkup(
    createElement(CommentInlineForm, {
      hiddenLabel: "Editar comentário",
      value: "Texto de antes",
      lang: "pt-BR",
      pending: false,
      submitLabel: "Salvar",
      onChange: () => {},
      onCancel: () => {},
      onSubmit: () => {},
    }),
  );
  const named = /<textarea[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
  assert.ok(named, html);
  assert.ok(
    html.includes(`<span id="${named}" hidden="">Editar comentário</span>`),
  );
  assert.doesNotMatch(html, /aria-label="Texto"/);
  // Both lists name their edit field in the three languages, in the branch
  // that draws their comments.
  assert.match(
    await source("comment-branch.tsx"),
    /hiddenLabel=\{tri\(\s*lang,\s*"Editar comentário",\s*"Edit comment",\s*"Editar comentario",?\s*\)\}\s*value=\{controller\.editBody\}/,
  );
});
