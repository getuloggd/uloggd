import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as Dialog from "@/components/ui/dialog";
import { RichText } from "@/components/shared/rich-text/rich-text";
import {
  AspectEditor,
  ReviewStudioForm,
  type ReviewAspect,
} from "@/features/reviews/components/review-studio-form";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A review's aspect notes and title in phase 3 of the rich text rollout
 * (docs/architecture/rich-text.md): each note is a caption field of its
 * own, named after its aspect, drawn only while the aspects' tab is open
 * and sent from the form's state as typed; the page draws the note as a
 * caption; the title is a plain line with the emoji button, named by a
 * label beside it.
 */

const aspect = (label: string, note: string, index: number): ReviewAspect => ({
  id: `aspect-${index}`,
  label,
  rating: 80,
  note,
});

// In the dialog it opens in, whose cancel button is the dialog's close.
function form(lang: UiLang, aspects: ReviewAspect[]) {
  return renderToStaticMarkup(
    createElement(
      Dialog.Root,
      { open: true },
      createElement(ReviewStudioForm, {
        lang,
        platforms: [],
        initial: {
          rating: null,
          ratingMode: "stars_5",
          recommended: null,
          content: "",
          spoilers: false,
          visibility: "PUBLIC",
          title: "Primeira zerada",
          mastered: false,
          replay: false,
          startedOn: "",
          finishedOn: "",
          platform: "",
          aspects,
        },
        submitLabel: "Publicar",
        busyLabel: "Publicando",
        successLabel: "Publicada",
        onPerform: async () => true,
      }),
    ),
  );
}

// The aspects' tab as it draws when open (the server cannot click it).
const panel = (lang: UiLang, aspects: ReviewAspect[]) =>
  renderToStaticMarkup(
    createElement(AspectEditor, { lang, aspects, onChange: () => {} }),
  );

const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? null;

/** Each note's textarea, with the words its label gives it. */
function notes(markup: string) {
  return [...markup.matchAll(/<textarea\b[^>]*>/g)].map(([tag]) => {
    const labelledBy = attribute(tag, "aria-labelledby");
    const label = labelledBy
      ? new RegExp(`<span id="${labelledBy}" hidden="">([^<]*)</span>`).exec(
          markup,
        )?.[1]
      : undefined;
    return { tag, label };
  });
}

test("every aspect's note is a caption field named after its aspect", () => {
  const aspects = [
    aspect("Gameplay", "Um **ótimo** combate", 0),
    aspect("Narrativa", "", 1),
    aspect("Visual", "", 2),
    aspect("Áudio", "", 3),
    aspect("Performance", "", 4),
    aspect("Conteúdo", "", 5),
    aspect("Mundo", "", 6),
    aspect("  ", "", 7),
  ];
  const markup = panel("pt-BR", aspects);
  const fields = notes(markup);
  assert.equal(fields.length, 8);
  assert.deepEqual(
    fields.map(({ label }) => label),
    [
      "Observação sobre Gameplay",
      "Observação sobre Narrativa",
      "Observação sobre Visual",
      "Observação sobre Áudio",
      "Observação sobre Performance",
      "Observação sobre Conteúdo",
      "Observação sobre Mundo",
      "Observação sobre este aspecto",
    ],
  );
  // Each its own field: ids apart, no textarea named by a placeholder alone.
  const ids = fields.map(({ tag }) => attribute(tag, "id"));
  assert.equal(new Set(ids).size, 8);
  for (const { tag } of fields) {
    assert.equal(attribute(tag, "aria-label"), null, tag);
    assert.match(
      tag,
      /placeholder="Uma observação curta sobre este aspecto \(opcional\)"/,
    );
    // The form sends its state, not `FormData`: no `name`.
    assert.equal(attribute(tag, "name"), null, tag);
    // Counted in code points by the field, not in UTF-16 by the browser.
    assert.equal(attribute(tag, "maxLength"), null, tag);
  }
  assert.match(markup, />Um \*\*ótimo\*\* combate<\/textarea>/);
  // The counter is the database's: 240 code points of the stored text.
  assert.match(markup, /<small[^>]*>20\/240<\/small>/);
  assert.equal((markup.match(/\/240<\/small>/g) ?? []).length, 8);

  for (const [lang, words] of [
    ["en", "Note on Gameplay"],
    ["es", "Observación sobre Gameplay"],
  ] as const)
    assert.equal(
      notes(panel(lang, [aspect("Gameplay", "", 0)]))[0].label,
      words,
    );
});

test("the title is a plain line with the emoji button, named by the label beside it", () => {
  const markup = form("pt-BR", []);
  const input = /<input[^>]*placeholder="Dê um título[^"]*"[^>]*>/.exec(
    markup,
  )?.[0];
  assert.ok(input, "no title input");
  const id = attribute(input, "id");
  assert.ok(id, "the title has no id for its label");
  assert.equal(attribute(input, "value"), "Primeira zerada");
  assert.equal(attribute(input, "maxLength"), "80");
  // A label around it would read the emoji button's name into the title's.
  assert.doesNotMatch(markup, /<label class="review-title-field"/);
  assert.match(markup, new RegExp(`<label for="${id}"[^>]*>Título</label>`));
  // `EmojiInput`: the compact field's frame, its mark and the emoji button.
  const frame = markup.slice(
    markup.lastIndexOf("<div data-compact-field", markup.indexOf(input)),
    markup.indexOf(input),
  );
  assert.match(frame, /^<div data-compact-field=""/);
  const after = markup.slice(markup.indexOf(input) + input.length);
  assert.match(after, /^<\/div><button[^>]*aria-label="Inserir emoji"/);
  // The counter describes it.
  const counter = attribute(input, "aria-describedby");
  assert.match(markup, new RegExp(`<small id="${counter}"[^>]*>15/80</small>`));
});

test("the notes are drawn only on their tab, and sent from the form's state as typed", async () => {
  // The composer opens on the review's tab: no aspects' panel, so none of
  // its up to 8 editors is made each time the composer or the edit dialog
  // opens. A note's field hands every change to the form's state, so the
  // note is sent from another tab too (review-aspect-notes.spec.ts).
  const markup = form("pt-BR", [aspect("Gameplay", "Um **ótimo** combate", 0)]);
  assert.doesNotMatch(markup, /id="review-panel-aspects"/);
  assert.doesNotMatch(markup, /Observação sobre/);

  const source = await readFile(
    "src/features/reviews/components/review-studio-form.tsx",
    "utf8",
  );
  assert.match(
    source,
    /\{reviewSection === "aspects" && \(\s*<AspectEditor aspects=\{aspects\} onChange=\{setAspects\} lang=\{lang\} \/>/,
  );
  const send = source.slice(source.indexOf("async function submit()"));
  assert.match(send, /\.map\(\(\{ label, rating, note, custom \}\) => \(\{/);
  assert.match(send, /note: note\.trim\(\) \|\| null,/);
});

test("the review page draws a note as a caption, in the plain note's look", async () => {
  const page = await readFile(
    "src/app/[lang]/(platform)/review/[id]/page.tsx",
    "utf8",
  );
  assert.doesNotMatch(page, /MentionText/);
  const call =
    /<RichText\s+text=\{aspect\.note\}\s+dialect="caption"\s+lang=\{lang\}\s+className="([^"]+)"\s*\/>/.exec(
      page,
    );
  assert.ok(call, "the note is not drawn by RichText as a caption");
  // `.review-page-aspects article p` drew it: 11px at 1.55, muted, 9px above.
  assert.deepEqual(call[1].split(" ").sort(), [
    "leading-[1.55]",
    "mt-2.25",
    "text-11",
    "text-muted",
  ]);

  const drawn = renderToStaticMarkup(
    createElement(RichText, {
      text: "Um **ótimo** combate com @ana, e # sem título",
      dialect: "caption",
      lang: "pt-BR",
      className: call[1],
    }),
  );
  assert.match(drawn, /<strong>ótimo<\/strong>/);
  assert.match(
    drawn,
    /<a class="user-mention" href="\/pt-BR\/u\/ana">@ana<\/a>/,
  );
  assert.match(drawn, /# sem título/);
  assert.match(drawn, /^<div data-rich-text="" class="[^"]*mt-2\.25/);
});
