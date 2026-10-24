# Rich text: one TipTap editor for everything people write

Status: planned 2026-10-22, owner decisions recorded below; phase 0 done, phase 1 (the foundation, no surface yet) built and accepted on its gated page (section 7); phase 2 (comments) built on `work/editor` (sections 6 and 7). The product decision is `docs/product/backlog.md` section 9. This plan was written by a design pass (with a Codex second opinion) and is the reference for every phase.

## Owner decisions (2026-10-22)

- **Enter in comments**: on a fine pointer (a computer), Enter sends and Shift+Enter breaks the line; on touch, Enter breaks the line and the send button sends; Mod+Enter always sends; never while composing (IME) or while a suggestion list is open. Inside a list or a code block, Enter continues it.
- **Old plain-text rows** (comments, bios, descriptions written before formatting existed): measure with the audit script on a local restore and accept if under about 0.5% of rows change how they look; otherwise add a format column (`plain|markdown`).
- **Durable mentions** (surviving a username change for good): later, as phase 7 (a mention index; no change to stored text).
- **Showcase tables**: edited as a source block (the table's Markdown), not a visual table editor.

---

## 0. Decisions in brief

- **Storage stays Markdown with our tags.** There is no data migration, and the API, excerpts, OG text and the react-markdown renderer stay as they are. Reviews and the showcase keep their stored contract. Comments, bio and descriptions gain a Markdown subset, which is a documented API change (section 6).
- **We do not use `@tiptap/markdown` or `tiptap-markdown`.** Converting between Markdown and the editor's document is done by our own codec, built on the renderer's own remark and rehype pipeline. Section 2 explains why.
- **TipTap 3.32.0 does the editing:** schema, commands, input rules, paste, mention suggestions and code-block highlighting. The React side uses the Composable API (`<Tiptap>` with `useTiptap()`), because toolbar, counter, suggestion list, emoji button and preview are all siblings that need the editor from context.
- **Display:** the full surfaces keep `MarkdownContent`. A new server-safe `RichText` renders the compact dialects, built from the same pipeline with an allowlist per dialect.

**Corrections to the map:**

1. **Enter does not send a comment today.** `comment-parts.tsx` and `content-comments.tsx` have no keydown handler, so Enter adds a line break. Section 3 proposes a policy for the owner to confirm.
2. **The mention suggestions search only partly matches the v1 people search.** `searchCatalogPeople` (`catalog-personalization.ts:7`) does not filter suspended accounts; the v1 people search does (`hidden_suspended_profiles()`).
3. **`@username` does survive a rename, but only for 30 days.** `resolve_username_alias` redirects for 30 days. After that the old name can be registered by someone else, and the mention then points to a stranger.

## 1. Packages

**Add these, pinned exactly.** The tiptap packages must all share one version line.

| Package                                                                                                              | Version      | Why                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@tiptap/core`, `@tiptap/pm`, `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extensions`, `@tiptap/extension-list` | 3.32.0       | Editor. `@tiptap/react` peer is `react ^17‖^18‖^19`. `@tiptap/extensions` provides Placeholder and TrailingNode. `@tiptap/extension-list` provides TaskList and TaskItem. |
| `@tiptap/extension-mention`, `@tiptap/suggestion`                                                                    | 3.32.0       | Mentions. The suggestion peer `@floating-ui/dom ^1` is already installed at 1.8.0 through Base UI; confirm with `npm ls @floating-ui/dom`.                                |
| `@tiptap/extension-image`                                                                                            | 3.32.0       | Extended for the `md` and `html` image forms.                                                                                                                             |
| `@tiptap/extension-code-block-lowlight`                                                                              | 3.32.0       | Highlighted code blocks. Its peers are `lowlight ^2‖^3` and `highlight.js ^11`.                                                                                           |
| `lowlight`                                                                                                           | 3.3.0        |                                                                                                                                                                           |
| `highlight.js`                                                                                                       | 11.11.1      | lowlight 3.3.0 requires `~11.11.0`, so the latest (11.12.0) would install twice.                                                                                          |
| `emoji-mart`                                                                                                         | 5.6.0        | Picker, mounted as the plain web component.                                                                                                                               |
| `@emoji-mart/data`                                                                                                   | 1.2.1        | `sets/15/twitter.json` and `i18n/{pt,es}.json`, loaded by dynamic import.                                                                                                 |
| `remark-parse` 11.0.0, `remark-rehype` 11.1.2, `unified` 11.0.5                                                      | as installed | Already present through react-markdown. Made direct dependencies because the codec imports them.                                                                          |

**Do not add:**

- **`@emoji-mart/react`:** its peer is `react ^16.8‖^17‖^18`, so npm's peer check fails next to React 19. It is about 30 lines anyway; we mount `new Picker()` in a ref.
- **`@tiptap/markdown`** (section 2).
- **`tiptap-markdown`:** it uses markdown-it and prosemirror-markdown, so it has the same parser mismatch and its own escaping.
- **`@tiptap/extension-character-count`:** it counts editor text, not the stored text.
- **`@tiptap/extension-table`:** deferred (phase 5 decision).

**Remove in phase 6:** all seven `@codemirror/*` packages and `@lezer/highlight`. Keep react-markdown, remark-* and rehype-*: the renderer stays.

**Measured sizes (minified + gzip):**

- Editor core: `@tiptap/core` 39 KB, prosemirror-view 31 KB, model 14 KB, transform 10 KB, state 4 KB, `@tiptap/react` 7 KB. With the extensions, expect about 130 KB.
- Highlighting: highlight.js core 8.5 KB plus about 1–4 KB per language.
- Emoji picker: emoji-mart about 35 KB; twitter data 93 KB; the generated Twemoji sheet 1.2 MB at 32 px and 2.3 MB at 64 px (measured in phase 1; a screen loads one of the two).
- All of this loads lazily (section 8).

## 2. Storage decision: keep Markdown, with our own codec

### Why not `@tiptap/markdown` 3.32.0

I read its source:

- It parses with marked 17, while the page parses with micromark/remark. Spoilers, code and HTML edge cases would read differently in the editor than on the page.
- `MarkdownManager.encodeTextForMarkdown` always encodes `& < >` as entities and backslash-escapes ``\ ` * _ [ ] ~`` in every text node. These are private methods, so this cannot be configured.
  - Saving `Tom & Jerry` would store `Tom &amp; Jerry`, and `snake_case` would store `snake\_case`. API readers, `reviewPlainText`, OG images and `entry/[id]/page.tsx:61` would then show entities and backslashes, and every limit would shrink.
- `HardBreak` serializes as `"  \n"`, and consecutive empty paragraphs serialize as `&nbsp;`.
- Inline HTML goes through `generateJSON`, which needs `window.DOMParser`. On the server, and so in Node unit tests, it falls back to literal text.
- Mention's default Markdown form is `[@ id="…" label="…"]`.

### Why not TipTap JSON storage

It would need a migration of every column, an API break, and a rewrite of excerpts, OG text, search and the renderer. It gains nothing the codec does not.

### Codec (`src/shared/text/markdown/codec/`, pure TypeScript, runs in Node)

**Parsing:**

1. **Split into blocks.** remark-parse reads the original source with the dialect's settings, which gives top-level block ranges with offsets.
2. **Merge ranges that belong together:**
   - a wrapper HTML block (`<center|details|pt|en|es|dark|light|desktop|mobile>`) with its matching close, found with a stack;
   - all blocks that one `spoilerRanges()` match crosses;
   - container directives arrive whole.
   - If the text has reference definitions, blocks that use or define references become source atoms.
3. **Convert each merged range through the renderer's own steps:** `processContent`, remark plugins, remark-rehype, `rehypeSpoilerMarks` and `rehype-raw`. These steps are extracted from `markdown-content.tsx` in phase 0 so both sides share them. The result is mapped from hast to ProseMirror JSON:
   - spoiler → mark, with a `group` attribute;
   - mention → inline atom;
   - `game-card` / `game-grid` → inline atom keeping the raw shortcode;
   - `img` / `spoilerimg` → nodes keeping their written form;
   - `alert-box` → callout;
   - wrappers → `region`.
4. **Anything outside the dialect becomes a `sourceBlock` or `sourceInline` atom holding the exact source.** A hast subtree also becomes a source atom if the dialect's `rehype-sanitize` schema would change it. The mapper therefore never trusts attributes that the page itself would drop.
5. **Blank lines:** a separator of n newlines becomes n−2 empty paragraphs, which matches the renderer's `<br />` spacers.

**Serializing:** our own writer from the editor document to a string.

- **(a) Untouched document:** if the document never changed, the form keeps the original string.
- **(b) Untouched blocks:** each top-level block carries `srcId`, a global attribute with `rendered:false` and `keepOnSplit:false`. If a block's JSON (without ids) still equals its parsed JSON, its original slice is written byte for byte. The original separator is reused when the neighbours are also reused and were next to each other.
- **(c) Edited blocks are written fresh,** with text unescaped. The block is then parsed again; text nodes that now parse differently get full backslash escaping. That is always valid in CommonMark.
- **(d) Whole-document check before saving:** `parse(out)` must equal the document, ignoring ids.
  - If it does not, write every block fresh. Adjacent lists alternate `-` and `*` so they do not merge.
  - If that also fails, block the save with a message and report the block types (never the content) through `client-error-reporter`.
- **Speed while typing:** a `WeakMap` cache keyed by node keeps typing cost proportional to the changed blocks, which matters for the counter and the preview.

### Round trip per tag

| Stored                                                                 | Node                                               | Written back fresh                                                                                                           |
| ---------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `\|\|x\|\|` inline, also across `\n`                                   | `spoiler` mark, with `group`                       | `\|\|…\|\|` around the marked range                                                                                          |
| `\|\|Plot:\n- Aerith dies\|\|` (across blocks)                         | marks with one shared `group` on each block        | one span when the marked text is contiguous across blocks; otherwise one pair per block (still covered, revealed separately) |
| `@ana`                                                                 | `mention` {username, id?}                          | `@ana`; a space is added if a word character follows                                                                         |
| `!game(s)`, `!game:mini(s)`, `!game:grid(a, b+)`, `!game:grid-auto(…)` | `gameEmbed` inline atom {kind, slugsRaw}           | the exact shortcode                                                                                                          |
| `![a](u)` or `<img src alt width>`                                     | `image` {form:`md\|html`, src, alt, width, height} | the same form; attributes in canonical order                                                                                 |
| `<spoilerimg … />`                                                     | `spoilerImage` inline atom                         | `<spoilerimg src="" alt=""[ width][ height] />`                                                                              |
| `:::type…:::` / `::type`                                               | `callout` {type, form}                             | the same form                                                                                                                |
| `<details><summary>`                                                   | `details` (`detailsSummary`, then blocks)          | `<details>\n<summary>…</summary>\n\n…\n\n</details>`                                                                         |
| `<center>` and the other wrappers                                      | `region` {tag}                                     | `<tag>\n\n…\n\n</tag>`                                                                                                       |
| hard break                                                             | `hardBreak`                                        | `\n` (remark-breaks)                                                                                                         |
| tables, raw HTML, footnotes, inline `<pt>`                             | `sourceBlock` / `sourceInline`                     | the exact source                                                                                                             |
| `- [ ]`, fences, `#`, `>`, `---`, emphasis, links                      | StarterKit nodes and TaskItem                      | CommonMark: `-`, `*x*`, `**x**`, a fence longer than any backtick run inside                                                 |

**Source atom contract:**

- Selectable and deletable like any atom.
- Shown as text only, never as HTML.
- "Editar código" opens a textarea. The edited source is parsed again: if it now fits supported nodes, the atom is replaced by them; otherwise it stays an atom.
- On copy, plain text is the source. A duplicated atom is still a correct way to write the same content.

### Tests (`tests/unit/shared/text/markdown/`)

1. **Lossless:** `serialize(parse(x)) === x` for every corpus string. The corpus is every input in `review-markdown.test.mts`, `spoiler-pattern.test.mts`, `review-excerpt*.test.mts`, `comment-spoiler.test.mts`, `markdown-lists.test.mts`, the `giveShowcase` seed and the `profile-showcase.spec.ts` strings, plus one long showcase using every tag.
   - Collected in phase 0 in `tests/unit/shared/text/markdown/corpus.mts` (`RICH_TEXT_CORPUS`, each text with the dialect it belongs to), with the mention boundaries of section 5. The parity test's 400 seeded inputs are built at run time and not listed. `corpus-render.test.mts` keeps how the page draws each text today (`corpus-render.snapshot.json`: both `MarkdownContent` variants, and `MentionText` for comments); a deliberate change is written back with `UPDATE_CORPUS_SNAPSHOT=1` and shows in the JSON's diff. Phase 3 added the caption, bio and thought dialects: what the browser specs write or seed as a description, a bio or a thought, and one text per dialect with what it reads and what it leaves as text (18 texts, each drawn by both variants and by `RichText` in its dialect; the 362 drawings kept before were unchanged).
2. **Edit-equivalence:** with block reuse switched off, `y = serialize(parse(x))` must satisfy:
   - `renderToStaticMarkup(MarkdownContent y) ≡ … x`, with group numbers normalised;
   - `parse(y) ≡ parse(x)`;
   - `serialize(parse(y)) === y`.
3. **Spoiler safety:** the text covered in render(y) includes everything covered in render(x).
4. Every parsed document passes `Node.fromJSON(getSchema(extensionsFor(dialect)), json).check()`.
5. **Dialect guard:** for each dialect, constructs outside it become source atoms and come back byte for byte.
6. **Fuzz:** 10k random documents built from schema operations pass the whole-document check.
7. **Data check:** `scripts/maintenance/check-rich-text-roundtrip.mts` runs (1) and (2) over every stored text in a local restore made with `db:portable:export`/`restore`. It never touches production.

**Built in phase 1** (`src/shared/text/markdown/codec/`, the API in `markdown-codec.ts`; tests in `codec.test.mts`, `compact.test.mts`, `plain-text.test.mts`, the fuzz's generator in `rich-text-fuzz.mts`). What the list above left open, or what changed when it was built:

- **The API:** `parseMarkdown(text, dialect, {ids})` gives the JSON `Node.fromJSON` takes (no `srcId` with `ids: false`, for a paste or an atom's edited source). `serializeMarkdown(doc, dialect, original, {reuse})` takes that JSON or the editor's ProseMirror nodes, for the counter, the preview and the hidden input (`reuse`: `"document"` (a), `"blocks"` (b), `"none"`). `saveMarkdown(doc, dialect, original)` is (d): `{ok: true, text}` or `{ok: false, text, blocks}`, reported through `ClientErrorReporter` (an `error` event carrying the dialect and the top-level block types, never the text). `markdownLength` is the written text measured as the limit counts it. The codec does not import the editor's schema; the tests check its JSON against `getSchema(extensionsFor(dialect))`.
- **Pieces and merging:** the hast of a piece read alone can differ from the same blocks in the whole text, so beyond wrappers, spoilers, directives and references, blocks are also read together when a piece of code (`CODE_PATTERN`, the page's shield) or an HTML element left open runs across them. Then every piece read alone is compared with the whole text read once, before the sanitizer, and merged with its neighbour until they agree.
- **What becomes a source atom:** a piece holding a reference or a definition, a piece the sanitizer would change, a piece with anything the dialect has no node for, and (new) a piece whose fresh writing would not draw as it does (`parse` checks each mapped piece, then the whole text written fresh). That last check is what makes edit-equivalence hold for any text: loose lists, bold and italic nested as `**_x_**`, emphasis or links that cross a spoiler's edge, and HTML that is not in the canonical forms of the table above stay source. Parsing produces `sourceBlock` only: hast positions point into the text after `processContent`, so an inline piece's exact source is not known, and a piece with an inline construct the dialect cannot hold is a source block as a whole.
- **Spoiler groups:** a spoiler that is one run in one block, touching no other, has `group: null`; one over several paragraphs, or beside another, keeps an id. One `||...||` is written across neighbouring paragraphs of one container with the same group (not across list items, quotes or into an indented paragraph, where the page's line-by-line wrapping would take the markers or the indentation into the cover); otherwise one pair per paragraph.
- **The written form (`normalize.ts`):** the document is put into the form the text reads back as, and both sides of every comparison go through it. A mention is its `@username` and a game embed its shortcode (with a space where a letter would lengthen the name); a link over an address the page links by itself is its words; bold, italic and strikethrough end on a word where any mark changes; where Enter writes a break (`EnterPolicy` other than `paragraph`) two breaks are a new paragraph and each further one a spacer; spaces next to a break go (the page drops those after one); marks on a break, a spoiler over spaces and the form of a picture or a callout do not count as meaning. A compact text has no spacers at its ends and no empty paragraph inside a list item.
- **(c) and the writer:** a block is written with its text as typed, read back, and if a text block reads differently its text is escaped as a whole (per text block rather than per text node); then all of it; then, where the dialect reads HTML, bold, italic and strikethrough as `<strong>`, `<em>`, `<del>`. Escapes are backslashes, but `|` and the backtick are character references (the page's spoiler pattern and code shield read the raw text and ignore backslashes), a backslash right after an address is a named reference (GitHub's autolinks take a backslash into the address), and an address in an escaped block is written as an explicit link. What the page reads out of the raw text is never escaped: a mention, a game shortcode, an underscore that keeps a name from being a mention. Two runs of asterisks that would touch are written with underscores; a delimiter that Markdown would not take (a letter on one side, punctuation on the other) gets the letter as a character reference.
- **(d):** the text must read back, without the validation of step 4 and keeping the document's own source atoms as atoms where a piece is exactly one, as the document means (`meaning.ts`: the written form, without spoiler groups). The fallbacks: every block fresh with spoilers over paragraphs kept whole, then one pair per paragraph, then everything escaped with HTML marks, then a blocked save.
- **The fuzz:** 100 documents per dialect in the unit suite (about 3 s); `RICH_TEXT_FUZZ=10000` runs the plan's 10,000 (about 40 s). It checks (d) and that every word the document covers is covered on the page.
- **Limits found, not fixed here:** code holding three backticks in a row (it needs a longer fence, which the page's code shield pairs wrongly, so the code after it is read wrongly: a renderer bug, out of this codec); a source atom moved into a quote, a list or a box (the container then reads as one atom, and the save is blocked); a link in a covered part of a `<details>` summary (raw HTML, where a spoiler cannot hold the `<a>`); an address typed against punctuation (GitHub's autolinks take what touches it). The fuzz types addresses with spaces around them and leaves the other three out. Found by the phase 1 review, all of them a blocked save, never a changed text:
  - A spoiler over a code block is written as bare `||` inside a tilde fence, which the page reads before Markdown and does not shield. Code holding `||` (`if (a || b)`, the common case), or a bar or a line break against the edge of the covered run, reads back as other spoilers or other code, so no save could pass; a blank line inside the covered run saves (`~~~\n||a\n\nb||\n~~~`). The spoiler command (`setSpoiler`, `toggleSpoiler`) asks the codec first (`coveredCodeSaves`: the block, covered, saved in every dialect whose code takes spoilers) and refuses with no change, saying why in the editor's short notice (`spoiler`, cleared after a moment as the limit's is). Typing `||` into code that is already covered is still blocked at the save.
  - A source atom with a `||` it never closes (`<div>a || b</div>`) pairs with the first bar of any spoiler written after it, so that spoiler cannot be saved.
  - A source atom that opens an HTML block it never closes (`<!--`, `<?php`, `<![CDATA[`) takes in whatever is written after it, and a line of no-break or em spaces (or a byte order mark alone on a later line), which draws nothing at either end of a text, draws spacers between two blocks (`processContent` blanks a line that JavaScript reads as spaces): a block added after either is blocked.
- **After the phase 1 review** (2026-10-23):
  - **A piece that draws nothing** (`|| ||`, a line of no-break or em spaces at either end, an unclosed `<!--`, `<!DOCTYPE html>`, `<?php x`, `<![CDATA[x`) is a source atom; it threw before, so the editor could not open such a text.
  - **A byte order mark (U+FEFF) that opens a text** is not in micromark's offsets: they are counted back in (`markOffset`, also in the compact reading's spacers and code ranges), so the mark is leading text and every slice is whole. It stays in front of an edited text, a piece that opens with a second one is read with one more in front and kept as source, and a written text that opens with one takes one more (`withOpeningMark`), so nothing is dropped.
  - **A parse that throws anyway** (a text no test has met) keeps the whole text as one source atom, reported through `ClientErrorReporter` with the dialect and the error's name, and marked `failed`: the codec tests assert that no corpus text needs it, and the data check counts it as an error.
  - **Guarded saves:** the editor hook's `save()` and the form's submit listener treat a throw as a blocked save (the compact send goes through `save()`), so the hidden input's unchecked text is never sent.
  - **Load cost:** `parseMarkdown` fills `parsedOriginal`'s cache (a copy is returned, so a caller's change never reaches it), so the first serialize no longer parses the original again. In Node on the owner's desktop, the corpus's long showcase (1757 characters): parse plus first serialize 109 ms before, 53 ms after (first serialize 53 ms to 0.3 ms); four copies of it (7034 characters): 554 ms before, 223 ms after (first serialize 232 ms to 1.5 ms). The parse itself is unchanged.
  - **The spoiler's refusal** (second review): `spoilerBarred` tried the cover on `state.tr`, which inside a command is the command's own transaction; TipTap dispatches it even when the command answers false, so the refused cover went on and the save was then blocked. It now tries it on a scratch `Transform` of the document, and a refusal shows the `spoiler` notice (`rich-text-spoiler.test.mts` runs the commands on a headless editor).
- **The data check** compares the page's tree (`drawnKey`), not React markup, checks that the untouched document saves (`saveMarkdown`) as the text itself, and also counts the texts the editor would show with source atoms, per field, without printing a word: `ULOGGD_ALLOW_TEST_DATABASE=1 npx tsx scripts/maintenance/check-rich-text-roundtrip.mts` on the test database or a local restore. On the test database (2026-10-22: 397 reviews, 14 drawers and the other fields) every text passes; 5 reviews and 3 drawers would show source atoms. Not run against a production restore yet, which phases 4 and 5 need.

## 3. The two editors

### Layout

- **`src/shared/text/markdown/`** (pure code):
  - `dialects.ts` (below);
  - `pipeline.ts`, extracted from `markdown-content.tsx`: `processContent`, `remarkBlockDirectives`, `remarkAlert` and the sanitize schemas;
  - `spoiler-syntax.ts`, moved from `components/shared/markdown`;
  - `mentions.ts`: one pattern and `extractMentions`;
  - `highlight.ts`: lowlight with about 15 chosen languages, shared by the editor and the display;
  - `plain-text.ts`: `markdownPlainText(text, dialect)` for OG, metadata and `alt`;
  - `compact.ts`: how the compact dialects are read (section 6), for the codec and `RichText`;
  - `codec/`.
- **`src/components/shared/rich-text/`:**
  - `extensions/`: spoiler mark plus a `||x||` input rule, mention, game embed node view, image, spoiler image, callout, details, region, source atoms, Twemoji decorations, code block, compact keymap;
  - `extensions-for.ts`;
  - `full-editor.tsx` and `lazy-full-editor.tsx` (the skeleton moves here from `lazy-markdown-editor.tsx`);
  - `compact-field.tsx` (shell) and `compact-editor.tsx` (the lazy chunk);
  - `mention-suggestions.tsx`, `emoji-button.tsx`, `emoji-picker.tsx` (lazy);
  - `styles/`.
- **`src/components/shared/markdown/rich-text.tsx`:** the compact renderer. Built in phase 2 as `src/components/shared/rich-text/rich-text.tsx`, beside the editors and their shared classes, with its client code block in `code-block.tsx`.

### Dialects

`dialects.ts` is one config read by the editor, codec, renderer and server limits. For each dialect it sets marks, blocks, inline nodes, disabled micromark constructs, `multiline`, the Enter policy, the limit and how it is counted.

| Dialect          | Allowed                                                                                                                                              | Limit and counting                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `review`         | heading, bold, italic, strike, link, quote, inline code and code block, bullet and numbered lists, mention, spoiler, image, spoiler image (no width) | 5000, `.length`                              |
| `showcase`       | everything above plus checklist, width/height, YouTube links, games, callout, details, regions, hr, tables (as source blocks)                        | settings 10000 / studio 4000                 |
| `comment`        | bold, italic, inline code, code block (highlighted), bullet and numbered lists, spoiler, mention, emoji                                              | 500 code points after `normalizeCommentBody` |
| `caption`        | the comment set without spoiler                                                                                                                      | the field's current limit                    |
| `note` (journal) | the comment set; older constructs are kept as source atoms; display stays on the review renderer                                                     | 1000 (entry and session)                     |
| `bio`            | bold, italic, mention, emoji; multi-line                                                                                                             | 500                                          |
| `thought`        | bold, italic, mention, emoji; single line (Enter submits the form, pasted line breaks become spaces)                                                 | 100                                          |

**Built in phase 1** (`src/shared/text/markdown/dialects.ts`, `highlight.ts`, `src/components/shared/rich-text/extensions/` and `extensions-for.ts`). What the table left open, decided there:

- **Limits, as their owners count them.** `src/shared` cannot import the features that own them, so `dialects.ts` holds the numbers and `tests/unit/shared/text/markdown/dialects.test.mts` reads each source (the API routes, the database checks, the forms, `COMMENT_MAX_CHARACTERS`, `PROFILE_TEXT_LIMITS`, `LAYOUT_LIMITS`). Review 5000 and showcase 10000 / 4000 in UTF-16 units (the API's `.length`); comment 500 code points of `normalizeCommentBody`; bio 500 and thought 100 code points after trimming (the profile route and `update_profile_settings`); note 1000 in UTF-16 units for a journal entry and for a play session alike (`close_play_session` writes the session's note into `diary_entries.note`, `varchar(1000)` with a `char_length` check of 1000, so the 5000 the session's route and form allowed was refused past 1000; the dialects test pins both to the column and the check, 2026-10-23); caption has none of its own (each field brings its limit in phase 3).
- **Enter** is a policy per dialect: `paragraph` (review, showcase), `break` (caption, note, bio: Enter writes `\n`, as the textarea did), `send` (comment, the owner's decision above), `submit` (thought).
- **The audit reads the same constructs:** `audit-rich-text.mts` takes `disabledConstructs` from `dialects.ts`.
- **Schema choices the codec relies on:**
  - Inline code is exclusive only with itself, not with every mark as in StarterKit, so bold, links and spoilers can wrap it (``**`x`**``). Otherwise a spoiler laid over a selection skipped the code inside it and left it uncovered.
  - A code block takes the `spoiler` mark in dialects that have spoilers, so a spoiler across a fence is a mark on each block, as the table above says for blocks.
  - The image is inline, as Markdown reads it. `details` holds a `detailsSummary` node (inline content) and then one or more blocks.
  - A single-line dialect's document holds exactly one block (`content: "block"`), so `thought` has no line break and no second paragraph.
  - StarterKit's TrailingNode is off: it would add an empty paragraph to a text that ends in a list or a code block, and so change the stored text. Links are not made while typing (autolink off), because the page links a bare address itself.
  - Unknown or missing fence languages are shown as plain text in the editor and on the page. Lowlight's guessing (`highlightAuto`) is not used.
  - Backspace against a mention turns it back into its text, less one character, so the name can be corrected.

**Where each field goes:**

- **`caption`:** shot and clip descriptions, list descriptions, list item notes, award rules and category descriptions, review aspect notes.
- **Single-line plain inputs with only the emoji button:** review title, studio caption, heading and title, list name. Mentions stay out of titles; flag this for the owner.
- **Untouched (out of scope):** copy note, minerals, journey difficulty and progress, developer and arcade texts, staff and contact text.

### Full editor (`FullEditor`)

**Props:** `value`, `onChange`, `name`, `dialect`, `maxLength`, `lang`, `labelledBy`, `placeholder`. A hidden `<input name>` is kept, as in `markdown-editor.tsx:804`.

**Behaviour:**

- **Toolbar** per dialect, with the same groups, labels and the "+" menu as today. Every tool is a TipTap command (toggle bold, wrap in spoiler, insert game embed with a game search popover, …), not inserted text.
- **Shortcuts:** Ctrl+B/I/K/E, Ctrl+Shift+X/L/O/C. Underline is switched off in StarterKit because Markdown has no underline.
- **Tabs:** Write, Preview, Side by side.
  - The preview is `MarkdownContent` on the serialized string, through `useDeferredValue`.
  - Side by side works in full screen at 1024px or wider, and also whenever the editor's own width is at least 960px (ResizeObserver). The draggable 20–80% split stays.
- **Full screen** keeps the `fullScreenHost` + `createPortal` approach in `full-editor.tsx`. The popup-layers test is updated to this path.
- **Counter and limit:** the counter and bar show the serialized length. A transaction filter refuses edits and pastes that would pass the limit, with a short notice.
- **Placeholder:** `@tiptap/extensions` Placeholder.
- **Paste:**
  - HTML is parsed through the schema, so unknown markup is dropped; images are kept only if they are `https` and the dialect allows them.
  - `text/plain` and anything that looks like Markdown goes through the codec.
- **Showcase line numbers:** dropped, since they make no sense in WYSIWYG.
- **Loading:** `immediatelyRender:false` and `next/dynamic` with `ssr:false`.

### Compact field (`CompactField`)

**The shell:**

- The server renders a real `<textarea>`, styled like today's, with `name`, the placeholder and the counter. It works without JS, and the autosize manager keeps working.
- After idle time or when it scrolls into view, the TipTap chunk loads. The shell is then swapped for the editor, with the value and caret carried over. If the textarea has focus at that moment, the swap waits until it loses focus.
- A hidden input keeps `name` for `FormData`: settings reads `bio` and `thought` at `profile-settings-panel.tsx:325-326`.
- The editable region has `role=textbox`, `aria-multiline` and a label. The emoji button sits beside it.

**Formatting while typing:**

- Discord-like live formatting comes from StarterKit input rules, limited to the dialect's schema. In `comment`, `# ` stays text.
- Fenced code is highlighted with CodeBlockLowlight (`exitOnTripleEnter`).

**Enter (policy in the dialect config):**

- Shift+Enter adds a line break, written as `\n`.
- Inside lists and code blocks, Enter continues the list or code.
- **Comments, proposed default:** on a fine pointer, Enter sends; on touch devices, Enter adds a line break and the send button sends. Mod+Enter always sends.
- Enter never sends while composing (`isComposing` or `keyCode 229`, the pattern in `settings-parts.tsx`) or while the suggestion list is open.
- **The owner must confirm the comment policy,** because today Enter adds a line break.

**Built in phase 1** (`src/components/shared/rich-text/`: `full-editor.tsx`, `full-editor-toolbar.tsx`, `lazy-full-editor.tsx`, `compact-field.tsx`, `compact-editor.tsx`, `mention-suggestions.tsx` with `mention-suggestion.ts`, `node-views/`, `use-markdown-editor.ts`, and the extensions `compact-keymap.ts`, `length-limit.ts`, `rich-paste.ts`, `rich-shortcuts.ts`, `top-level-sources.ts`; tests `rich-text-enter`, `rich-text-toolbar`, `rich-text-limit`, `rich-text-mention-list` and `rich-text-paste` in `tests/unit/shared/text/`, `rich-text-editor-loading` in `tests/unit/shared/architecture/`). Nothing is wired into a surface yet. What the sections above left open, or what changed when it was built:

- **Using them.**
  - `<FullEditor value onChange dialect lang maxLength? name? labelledBy? placeholder? saveRef? />`, from `lazy-full-editor.tsx`. `maxLength` defaults to the dialect's limit (`dialectLimit`), so the showcase passes its field's (10000 in the drawer, 4000 in the studio).
  - `<CompactField id value onChange dialect lang label|labelledBy describedBy? name? maxLength? placeholder? rows? error? start? action? onSubmit? disabled? autoFocus? saveRef? />`: the label, the frame, the error, the notice and a footer with `start`, the counter and `action`, the parts `CommunityTextArea` has.
  - `onChange` gets the written text on every change, unchecked (the counter's and the preview's). The checked text is the save: a form that reads the hidden input (`name`) gets it on submit, the editor running `saveMarkdown` on the form before a React `onSubmit` and stopping a submit it refuses; a form that saves by itself calls `saveRef.current()` (a `SaveResult`). While a compact field is still its textarea, `saveRef.current` is null and `value` is the stored text as typed. A compact field's `onSubmit(text)` receives the checked text.
- **One hook for both editors** (`useMarkdownEditor`): the text is parsed once and written back on each change, reusing the original's untouched blocks; a `value` that is not the last one handed out (a reset, a restored draft) is loaded again outside the undo history and the limit; the limit (`LengthLimit`, a transaction filter on the written text as the dialect counts it) refuses a change past it with a short notice ("Limite de caracteres atingido."), and lets a text loaded over it shrink but not grow; a blocked save shows its notice under the text until the next change. The extensions' options read their values through holders (`holder.ts`) set after each render: the editor is made once, and a ref read by code made during render is what React's lint refuses.
- **Full editor:**
  - The frame, tabs and split are the Markdown editor's measurements, in utilities (`editor-classes.ts`); the text is drawn in the page's own `markdown-body`, so it reads as it will be read, except inline code, filled with `bg-line` because the page's inset fill vanished on the dark field. The length is not a bar under the tabs, which read as a second tab underline (2026-10-23), but a strip at the frame's foot at every width: the notice, a short meter and the counter. On a phone the tool groups scroll in their own row under the shared scroll fade (`useScrollFade`), and the showcase's "+" sits after that row, outside it. Lists take the page's markers; a spoiler a dashed underline on the hover fill, as CodeMirror marked it. The frame rings when the editable has focus (`has-[[contenteditable]:focus]`, which `control-border-contrast.test.mts` reads as focus), not when a button in the bar does.
  - The tools are commands. Those that need words or games (link, picture, sized picture, spoiler picture, YouTube, the four game kinds) answer in one popover anchored to the button that asked, or to "+" when asked from its menu (`Popover.Content` takes an `anchor` for this). The heading menu ticks the current level (a menu button takes no `aria-pressed`). New blocks (a callout or a region when the selection cannot be wrapped, details, a table as a source block, a YouTube line) go after the top-level block the caret is in, never inside a list or a quote. The emoji button follows the groups: an addition to the Markdown editor's bar.
  - Ctrl+K opens the link form (`RichShortcuts`); Ctrl+Shift+X, L, O and C toggle strikethrough, the two lists and the code block; Ctrl+B, I and E are the kit's.
  - Full screen keeps `fullScreenHost`; focus follows the full screen button in and out. The split also moves with the arrow keys.
  - The skeleton moved out of `lazy-markdown-editor.tsx`, which draws it too until phase 6, into `full-editor-loading.tsx` ("Carregando o editor de texto…") rather than `lazy-full-editor.tsx`: the editor draws it as well, until TipTap has made the editor, and the loader importing the editor that imported the loader was a cycle (`check:architecture`).
- **Node views** (`node-views/`, attached by name with `withNodeViews`; each editor passes only the views its dialects need, so the compact chunk has the source views alone): a game embed is a chip (its kind, its games by slug, a pencil opening the catalogue search, a grid's crowns kept); a picture is drawn at the page's size, with an edit button once selected (a spoiler picture marked "Spoiler" for its author, uncovered); a callout is the page's `md-alert`, its icon the menu of types; a details box is drawn open, its summary set apart; a region is a dashed box with a badge for its device, theme or language, centred when it centres; a source block shows its text (never as HTML) and "Editar código", whose textarea is read again on apply: nodes when every part fits the dialect, the atom kept when any part does not, nothing when emptied (`source-edit.ts`).
- **Source atoms stay at the top** (`TopLevelSources`): a change that would put one inside a quote, a list or a box is refused, the limit of section 2 found by the fuzz.
- **Paste** (`RichPaste`): HTML with formatting tags through the schema; ProseMirror's own copies as they are; plain text, or HTML that is only a wrapper (a code editor's coloured spans), through the codec; inside a code block a paste stays code; a one-line dialect takes line breaks as spaces.
- **Compact field:**
  - The chunk loads when the field is within 200px of the view, when the page is idle (`requestIdleCallback`, at most 5 s), or when the pointer or focus reaches the field. A field mounted after it arrived (a reply opened later) starts as the editor at once.
  - The handover: the editor is made hidden, then takes the textarea's place with its caret (`selectionForOffset`: the stored text is walked beside what the document shows, so the marks are skipped) and its focus, if it had it. Only someone who has typed in the focused textarea keeps it until they leave it; a field focused but untouched (`autoFocus`) is handed over at once. This refines "waits until it loses focus", which would have kept every reply form a textarea.
  - The emoji button sits in the frame's last corner, over room the frame leaves, outside the frame's own element, so the frame's ring (`has-[:focus-visible]`) follows the text alone. The server draws it disabled; it comes alive with the page.
  - The textarea follows the same Enter decision where it can (Mod+Enter, and Enter on a fine pointer in a comment).
  - Enter is `enterAction` (pure, tested) through `CompactKeymap`, a plugin ahead of the kit's keymaps that reads the key event itself (`isComposing`, 229). With the people list open, Enter is the list's. Shift+Enter in a code block adds a line to it, where the kit would leave the block.
  - Mod+Enter is also read from the DOM's keydown, before ProseMirror's own handler (`compactKeymapPlugin`, `handleDOMEvents`): on Chrome for Android ProseMirror drops every Enter keydown and reads Enter back from the change it makes to the page, as a plain Enter, so Mod+Enter, which changes nothing there, never reached `handleKeyDown`. The e2e on the phone project (an Android browser with a mouse and a keyboard) found it.
- **A trap in the unit tests:** `tsx` loads the `.ts` modules as CommonJS and the `.mts` tests as ES modules, so a test holds two copies of `prosemirror-model`, and a node or a slice built with one copy's classes from the other's schema throws ("multiple versions of prosemirror-model were loaded"). Code the tests reach builds through the schema and the document instead (`schema.nodeFromJSON`, `doc.slice`), never `Node.fromJSON` or `new Slice`. The browser has one copy.
- **Not built here:** the wiring into surfaces (phases 2 to 5) and a popover on a link itself (a link is changed by putting the caret in it and pressing Ctrl+K or the button). The gated test page and its e2e are phase 1's acceptance (section 7).
- **For phase 3** (built before the forms move; `tests/unit/shared/text/rich-text-field-wiring.test.mts`):
  - `describedBy` takes the ids of what describes the field (the thought's hint and its counter), merged before the error's id into the textarea's `aria-describedby` and the editor's: the field set only the error's, so a hint was lost.
  - The root carries `data-compact-field`, the hook a form's older stylesheet scopes its `label`, `input`, `textarea` and `footer` rules away with (`:not([data-compact-field] *)`); unlayered, they would draw over the field's utilities.
  - Enter, or Mod+Enter, that submits in an editor with no `onSubmit` goes through the form's default button, its first submit button (`submitImplicitly`, `implicit-submit.ts`), as Enter in an input does: `form.requestSubmit()` alone named no submitter, so a list's description sent with Mod+Enter would have left out the "Criar como rascunho" intent that Enter in the list's name sends. As Enter, nothing is submitted while that button is disabled, read as `:disabled` so a `<fieldset disabled>` around it counts (its `disabled` property stays false, and `requestSubmit` would send through it); a form with none is submitted by itself.
- **For phase 2:** the comment forms' unlayered rules (`.profile-comment-composer textarea`, `label`, `footer`, `small` and `.profile-comment-inline-form textarea` in `profile.css`, and the invalid ring in `base.css`'s gray rule) would draw over `CompactField`'s utilities inside those forms; they go when the forms move to it (`css-audit.mjs --for src/features/comments`). Done in phase 2 (section 6, "Comments, as built").

## 4. Emoji

- **Button and popover:** `EmojiButton` opens the shared `Popover` (`components/ui/popover.tsx`, Base UI, layer 1000). Inside, a lazy `EmojiPicker` mounts `new Picker({...})` into a ref.
- **Data:**
  - `data: () => import("@emoji-mart/data/sets/15/twitter.json")`: Next emits it as our own `/_next/static` chunk (93 KB gzip, cached for good). There is no CDN and no `connect-src` change.
  - `i18n: import(\`@emoji-mart/data/i18n/${pt|es}.json\`)`; English is built in. Locale mapping: pt-BR → `pt`, en → `en`, es → `es`.
- **Twemoji:**
  - `set: "twitter"`; `getSpritesheetURL` points to `/emoji/twemoji-17-{32|64}.webp` (chosen by `devicePixelRatio`); `getImageURL` returns our Twemoji SVG, using `iconId(native)` from `emoji-match.ts`.
  - The sheet is built once by `scripts/maintenance/build-emoji-sheet.mjs` with sharp. It places jdecked Twemoji 17.0.3 images on emoji-mart's 61×61 grid using each skin's `x,y`, in cells of s+2 px. This matches emoji-mart's percentage background math (`module.js:1256-1257`). The script fails if any data-15 emoji has no Twemoji asset. The output is committed.
  - **Cost:** about 1–2 MB, loaded only when the picker opens. It replaces emoji-datasource-twitter 15.0.1 art, which does not match the site's v17 art.
  - The Twemoji SVGs themselves already come from jsDelivr site-wide. Self-hosting all of Twemoji is a separate decision.
- **Theme:**
  - `theme` is `dark` for `gray|dark|onyx` and `light` otherwise, read from `documentElement.dataset.theme`. It updates on `uloggd:theme-change`.
  - The `em-emoji-picker` CSS variables (`--rgb-background`, `--rgb-accent`, `--rgb-color`, `--font-family`, `--border-radius`) are computed from our tokens.
- **Inserting:**
  - A native emoji is inserted as Unicode. Display draws it as Twemoji through `rehypeEmoji` / `withEmoji`.
  - In the editor, an inline decoration plugin runs `findEmoji` on changed text. The glyph is made transparent and the Twemoji image drawn behind it, so caret and IME behaviour stay intact. `twemoji-manager` already skips `[contenteditable]`.
- **Shortcodes (optional):** `:smi` suggestions through emoji-mart's `SearchIndex`, as a second Suggestion with the `:` trigger.
- **Custom emoji later:**
  - Reserve the stored form `<:name:id>`. Today's renderer shows it as text, because `<:` is neither HTML nor an autolink.
  - The picker's `custom` categories and the `onEmojiSelect` branch (`src` means custom) feed a future `customEmoji` inline node.

**Built in phase 1** (`src/components/shared/rich-text/emoji-button.tsx`, `emoji-picker.tsx`, `emoji-picker-options.ts`, `insert-at-caret.ts`, `extensions/twemoji-decorations.ts`, `scripts/maintenance/build-emoji-sheet.mjs`, `public/emoji/`). What the list above left open, or what changed when it was built:

- **Use.** `<EmojiButton lang onEmojiSelect />` (optional `disabled`, `size`, `className`, `container` for full screen, `side`, `align`). `onEmojiSelect` receives the emoji as Unicode and writes it, which also puts focus back in the field: `editor.chain().focus().insertContent(emoji).run()` in an editor, `insertAtCaret(field, emoji)` in a textarea or input (the browser's own insertion, so undo and React's `onChange` see it). Focus left anywhere else returns to the button. Editors add `TwemojiDecorations` beside `extensionsFor(dialect)`; it is not part of the schema.
- **Loading.** The picker's chunk and data start loading when the pointer or focus reaches the button; the sheet loads when it opens. The popover shows a placeholder of the picker's own size until the grid is drawn.
- **`getImageURL` is set but the picker never calls it:** emoji-mart 5.6.0 draws its grid and its preview from the sheet (`spritesheet: true`); only a standalone `<em-emoji>` would use it.
- **The sheet.** The art is the SVG the page draws (jsDelivr's copy of the v17.0.3 tag), downloaded four at a time into the git-ignored `.cache/`, rasterised at the cell size and placed 1 px inside cells of s+2 px. Lossy WebP was chosen per sheet by comparing crops at the size the picker draws: 1.2 MB at 32 px (quality 75) and 2.3 MB at 64 px (quality 55), against 2.8 and 5.8 MB lossless. That is above the 1–2 MB first estimated; a screen at 1x loads the first, any denser screen the second. Every emoji of data-15 has art.
- **Two matcher fixes found by holding the picker's set to `findEmoji`** (`src/shared/text/emoji-match.ts`): @twemoji/api 17.0.3 also misses 🏋 🏌 🕴 🕵 🖐 (outside the first plane) before U+FE0F or a skin tone, so "🖐️" drew nothing and "🕵🏽" a bare swatch; and the eye in a speech bubble's file is named without its U+FE0F, so its image never loaded on the page.
- **Theme.** It follows the `data-theme` attribute as well as `uloggd:theme-change`, because the system's own switch under the automatic theme changes the attribute without the event. The colours are the popup's surface (`--color-overlay`), the text, the bright accent (the search box's focus ring) and the field fill, computed to emoji-mart's "r, g, b"; its hover fill, font, type size and corner are set on its element.
- **Motion.** emoji-mart follows the system's reduced-motion setting itself; the site's own switch cannot reach its shadow root, so a small rule is added there when the switch is on.
- **Keyboard.** Under a fine pointer the search box takes focus when the picker opens; under a finger it does not, so the keyboard stays closed. Escape in an empty search box closes the popover (emoji-mart kept it to leave the box, which left the popover open).
- **Size.** Nine emoji per row, fewer on a narrow phone (seven at 320 px), so the popup fits inside the window's 12 px margins; its height is at most emoji-mart's 435 px and at most the room Base UI measured.
- **Content security policy:** nothing to add. The data and words are our own chunks, passed in whole so emoji-mart never fetches its CDN; the sheets are same-origin; its stylesheet is a `<style>` in its shadow root, and the policy names no `style-src`, `img-src` or `script-src` (`emoji-picker.test.mts` fails if one appears).
- **`EmojiInput`** (phase 3, `emoji-input.tsx`): the one-line texts that stay plain (a review's title, a play session's note) get the emoji button without the editor. A plain input in the compact field's frame, looking as a thought does before its editor arrives, with the button centred at the frame's end, drawn by the server and off until the page's script runs; the emoji goes in through `insertAtCaret`, so `onChange`, `maxLength` and undo see it. Every prop but `lang`, `className` (the frame's place in the form) and `inputClassName` (a shorter line in a tight row) is the input's, `ref` included, and Enter submits its form as any input's does. No formatting and no `@` list. Name it with `<label htmlFor>` or `aria-labelledby`: a label wrapped around it reads the button's name into the field's. Its root carries `data-compact-field` too, so the scoped rules leave its input alone.
- **Not built:** the optional `:smi` shortcode suggestions.

## 5. Mentions

- **Suggestion source:**
  - Today: `/api/igdb/search` (`route.ts:61-105`). It also searches games on every keystroke, returns 4 people and does not filter suspended accounts.
  - New: an internal `GET /api/people/suggest?q=`. It matches the username prefix, then the display name; people the viewer follows come first; it excludes `hidden_suspended_profiles()` and blocks; returns 8; sends `Cache-Control: private`. It is not part of the public API.
  - Client: `debounce: 150`, `minQueryLength: 1`; the response keeps `id, username, displayName, avatarUrl, verified`.
- **One grammar** in `shared/text/markdown/mentions.ts`:
  - `(?<!(?![\p{Variation_Selector}\p{Me}])[\p{L}\p{N}\p{M}_@/.])@([a-zA-Z0-9](?:[a-zA-Z0-9]|_(?!_)){1,30}[a-zA-Z0-9])(?![\p{L}\p{N}\p{M}_])` with the `u` flag, lower-cased for the link.
  - A variation selector (U+FE0F) and an enclosing mark (the keycap's U+20E3) are marks too, but they end an emoji, not a word: the lookahead inside the look-behind leaves them out, so `❤️@ana` and `1️⃣@ana` mention ana as `😀@ana` does (phase 1 review, 2026-10-23; phase 0 had made them words). `MentionText` puts the one code point before the `@` in the link's span, so there the selector is in the span and the heart outside, as before phase 0; `RichText` should keep the whole emoji together.
  - The boundaries are Unicode letters, digits and marks, not ASCII `\w`: `josé@example.com` is an address, not a mention of `@example`, and `@anaé` is a longer word. Case is written out as `A-Z` instead of the `i` flag, because under `iu` an ASCII class also matches the Kelvin sign (U+212A) and the long s (U+017F).
  - It is used by the renderer, `MentionText`/`RichText`, editor decorations and the server.
  - This fixes `ana@example.com` being turned into a mention, and usernames of 25–32 characters being linked only in part. Add tests.
  - Done in phase 0 (`tests/unit/shared/text/markdown/mentions.test.mts`, with `extractMentions` and `mentionTarget` beside the pattern). Only the boundary cases draw differently: an address is linked as an address, `@ana.` links `ana` with the dot outside (it linked `/u/ana.`), an `@` in a URL stays in the URL, a name the database could not hold (under 3 or over 32 characters, a double or trailing underscore) stays text, and the link is lower-cased while the text keeps its case. `MentionText` keeps its markup (the code point before the `@` inside the link's span; an emoji there stays whole, not split between its surrogates). The CodeMirror editor highlights with `mentionPattern()` and triggers suggestions with `MENTION_QUERY` until phase 6 removes it.
- **Stored form:** `@username`, which is what the renderer reads.
  - It survives a rename only through the 30-day alias.
  - **What durability would take (phase 7):** a mention index table `content_mentions(source_kind, source_id, field, written_username, profile_id)`, written on every save path. For each name in the text, keep the earlier `profile_id` for that source; otherwise resolve it now. On display, a server-resolved map from written name to current username is passed to `MarkdownContent`/`RichText`.
  - This needs no change to stored text or limits, and it also enables mention notifications. Its risk is that every save path must fill the index, including API saves, edits and deletes; DB tests should pin that.
- **Interface:**
  - The `@tiptap/suggestion` `render()` callbacks update a small store. A Base UI `Popover.Positioner` uses `anchor={{getBoundingClientRect: props.clientRect}}` (virtual anchors are accepted per `useAnchorPositioning.d.ts:75`), with `modal={false}` and `initialFocus={false}`.
  - There is no `props.mount`, `ReactRenderer` or `createPortal`, so the list nests inside the dialog's Base UI portal.
- **Keyboard and screen readers:**
  - ↑/↓, Home/End, Enter or Tab to choose, Escape to dismiss (it stays dismissed for that `@` unless reset).
  - The editable gets `aria-expanded`, `aria-controls`, `aria-autocomplete="list"` and `aria-activedescendant`; options are `role=option` with `aria-selected`; a polite live region announces the count.
  - The mention node is an atom drawn as `.md-mention`. Backspace turns it back into editable text (`deleteTriggerWithBackspace`).
- **Built in phase 1** (`mention-suggestion.ts`, `mention-suggestions.tsx`):
  - The `@` is found at the caret with `MENTION_QUERY` itself (a `findSuggestionMatch` over the line's text before the caret, an atom or a break counting as a character outside a word), never in code.
  - `aria-expanded` is left out: a textbox cannot carry it (axe's `aria-allowed-attr`), and the editable is a textbox. It takes `aria-autocomplete`, `aria-controls` and `aria-activedescendant`.
  - While the next query's people load, the last ones stay listed (no flicker per letter), and Enter and Tab are taken without inserting, so neither a person found for a shorter name nor a send goes through. A person is inserted with a space after it. Leaving the text, or a press outside both the text and the list, closes the list for that `@`.
  - The list is a suggestion list, not a select (`select-skin.test.mts` names it beside the game search).
  - The e2e's axe scan with the list open leaves out Base UI's focus guards (`[data-base-ui-focus-guard]`) and nothing else: the empty spans every open Base UI popup is bracketed by, hidden from screen readers and focusable so that Tab into or out of the popup lands on them and is moved on. axe reads them as `aria-hidden-focus`. They are the library's, on every popup of the site, and the list itself takes no focus.

## 6. Rendering the compact surfaces

**`RichText({text, dialect, lang})`** has no `"use client"`, so it works in server components:

- **Before parsing:** `shieldCode`; author `<` outside code becomes `&lt;` (so author HTML shows as text); `coverSpoilers` only if the dialect allows spoilers.
- **remark:** remark-parse with the dialect's constructs disabled through `micromarkExtensions.push({disable:{null:[…]}})`, the technique `remarkBlockDirectives` already uses. Disabled: `headingAtx`, `setextUnderline`, `blockQuote`, `thematicBreak`, `htmlFlow`, `htmlText`, `labelStartImage`, `labelStartLink`, `autolink`, `definition`, `codeIndented`; no GFM. Then remark-breaks, a spacer transform (3+ newlines, done on the syntax tree, not raw HTML), and a mention plugin on text nodes.
- **rehype:** remark-rehype, `rehypeSpoilerMarks`, raw nodes dropped, `rehype-sanitize` with a compact schema (`p br strong em code pre ul ol li spoiler mention`), `rehypeEmoji`.
- **Components:** `.user-mention` links, `SpoilerMark`, and a `CodeBlock` client component. It renders plain monospace on the server and loads `highlight.ts` on the client only when a code block is present. `MarkdownContent` reuses it, an optional bonus.
- **The "never more" test matrix:** for each dialect, inputs such as `# h`, `> q`, `![i](https://x)`, `[l](https://x)`, a table, `<b>x</b>`, `---`, a setext heading and four-space indents must come back as literal text, and `||x||` must stay covered.

**The reading built in phase 1** (`src/shared/text/markdown/compact.ts`, which the codec reads the compact dialects with and `RichText` must use): `processCompactContent`, `compactRemarkPlugins(dialect)`, `compactSanitizeSchema`, `compactRehypePlugins`. Where it departs from the list above:

- **Inline HTML is read in a dialect with spoilers.** `coverSpoilers` writes the spoiler's tags as HTML, so with `htmlText` disabled they would be text and nothing would be covered. The author's `<` is already `&lt;`, so the only HTML is the renderer's own; every raw node `rehypeSpoilerMarks` does not turn into a mark is dropped. Caption, bio and thought, which have no spoilers, keep `htmlText` disabled (the audit's reading).
- **Code is found by Markdown, not by the shield:** the author's `<` becomes `&lt;` outside the code remark-parse finds. The shield (`CODE_PATTERN`) pairs fences by three backticks and missed the code after a longer fence, which then showed `&lt;`.
- **Spacers** are counted on the gaps between top-level blocks, as `processContent` counts them (`blankLineSpacers`), and drawn as `br`; a compact text has none at its start or end.

**`markdownPlainText(text, dialect)`** (`src/shared/text/markdown/plain-text.ts`) reads the text through its dialect's reading and keeps the words, with `reviewPlainText`'s contract: each spoiler an ellipsis, pictures, game embeds, code blocks and footnotes left out, an address the page links by itself left out, a link keeping its words, a mention as `@name`, empty when no letter or digit is left. Language blocks are all kept (it has no reader's language).

**Plain-text consumers move to `markdownPlainText`:** OG images (bio at `u/[username]/opengraph-image.tsx:84`, lists, awards, notes), metadata, image `alt` from shot descriptions, and `title` tooltips.

**Old plain-text rows (gate before phases 2 and 3):**

- Old comments, bios and descriptions were plain text. Read as Markdown, `*x*`, backticks, `_x_` and `- ` or `1. ` lines change how they look.
- `scripts/maintenance/audit-rich-text.mts` renders each row both ways on a local restore and counts rows whose structure changes, per table.
  - Built in phase 0. It reads a local database only, inside a read-only transaction: `loadTestEnvironment` refuses anything but a flagged, loopback, test-named database, and the script refuses a non-loopback host itself, including one named by a `host` or `hostaddr` query parameter (pg connects to that over the URL's own host). Point it at the test database or at a portable restore into a local database named for tests (`uloggd_rehearsal`) with `DIRECT_URL`, then run `ULOGGD_ALLOW_TEST_DATABASE=1 npx tsx scripts/maintenance/audit-rich-text.mts`.
  - The fields: both comment bodies, bio, thought, shot and clip descriptions, aspect notes, list descriptions, list item notes, award rules and award category descriptions, each in its dialect. Per field it prints the rows, the rows that change, the rows that change beyond whitespace, and categories (emphasis, inline code, code block, list, escape, entity, mention, whitespace); never a row's words or ids. A field a copy does not have yet is reported as missing.
  - The audit reads the compact dialects as section 6 plans them (constructs disabled in remark-parse); `RichText` must keep to that or the audit is re-run against it.
- If the change is under about 0.5% of rows (the owner sets the threshold), accept it. Otherwise add a `*_format` column (`plain|markdown`, existing rows set to `plain`) through the db-migration skill. A `plain` row renders through `MentionText`; when edited, it is escaped once and becomes `markdown`.
- Update the API docs: `api-reference.ts`, `content/docs/resources/*` in three languages, using the api-endpoint skill.
- **Comments passed the gate:** the audit on a production copy (`uloggd_rehearsal`, newest row 2026-10-22) found no comment row that changes when read as Markdown, so comments have no format column (owner, 2026-10-23). The 173 rows that run read were the ten fields together; comments (both tables) were 10 of them.
- **Phase 3's fields passed too** (the same copy, 2026-10-24): 0 rows changed in every field, none beyond whitespace, no category hit, so no field needs a format column. Rows read: bio 13, thought 14, shot descriptions 11, clip descriptions 1, aspect notes 38, list descriptions 32, list item notes 37, award rules 2, award category descriptions 15, comments 10. Journal and session notes (`diary_entries.note`, the `note` dialect) are drawn as Markdown already, so the audit does not apply to them; the round trip (`check-rich-text-roundtrip.mts`) read their 9 rows, all journal notes (the copy has no session's closing note yet), with 0 failures on every check and no source atom, and passed the other fields too. The populations are small: one changed row would be at least 2.6% of any field, so the 0.5% threshold says little at this size.

**`RichText`, as built (phase 2)** (`src/components/shared/rich-text/rich-text.tsx`, `code-block.tsx`; `tests/unit/shared/text/rich-text-render.test.mts`):

- **Use.** `<RichText text dialect lang showSpoilers? className? />` for the compact dialects (`CompactDialectName`: comment, caption, bio, thought); any other prop goes on its `div` (the thread passes `data-context-text` with the text as written). The `div` carries `data-rich-text` (phase 3), after the caller's props so none takes it away, and so does every element the lazy boundary draws in its place: the hook a page's older stylesheet scopes its plain-text rules away with (`:not([data-rich-text] *)`, the `pre-line` and the paragraph margins). The corpus snapshot's 24 comment entries changed by that attribute alone. `showSpoilers` draws every spoiler revealed from the start, with the trace a revealed spoiler keeps (`SpoilerMark`'s `shown`): the moderation console's evidence, never a reader's page. Nothing at all for a text of only whitespace. It is react-markdown's synchronous `Markdown` over `processCompactContent`, `compactRemarkPlugins(dialect)` and `compactRehypePlugins`, so it draws exactly the tree the codec, the audit and `markdownPlainText` read. No `"use client"` and no hooks; its client parts are `SpoilerMark` inside one `SpoilerGroupScope` per text (one spoiler over two paragraphs reveals as one), `next/link` and `CodeBlock`. Phase 2 draws it inside client components only (the thread, the console), always through the lazy boundary below ("`RichText`, loading"); a server component, the phase 3 case, imports it directly.
- **Code.** `CodeBlock` (`"use client"`) draws `<pre><code>` with the code alone, on the server and at first on the client. A fence whose info string is a name (`[\w#+.-]+`, so `ts`, `c++`, `c#`; anything else is no language at all) loads `highlight.ts` by `import()` after it mounts and colours the block with the editors' `codeHighlightClass`. A block with no language never loads it; one whose name the highlighter does not know (a fence of `foo`) loads it all the same, since only `highlight.ts` knows its languages (`codeLanguage`), and stays plain. `rich-text-editor-loading.test.mts` holds `rich-text.tsx` to the static-import rule of the two editor entries, with `highlight.ts` among the modules none may reach. `MarkdownContent` does not use `CodeBlock` (the optional bonus above is not done).
- **The look.** No size or colour of its own: the thread gives it 13px `text-dim` at 1.6, a moderation quote its own. Top-level blocks are a line apart (`mt-[1lh]` on every block but the first and the spacers) and a spacer `br` is one more line, so a text keeps the spacing it had as plain text: a blank line between two paragraphs, two blank lines where it had two. Bold is `font-semibold text-fg`, as the Markdown pages make it bright; inline code is a 12px chip on the inset well; a code block sits on the inset well with the field's edge and scrolls sideways inside its own box; lists take `listClass`, shared with the editors (`editor-classes.ts`). No `white-space: pre-wrap`: the HTML keeps a newline after each `br` and between blocks, which `pre-wrap` drew as a second line.
- **Mentions** are `.user-mention` links, as `MentionText` drew them; an emoji right before the `@` is its Twemoji, whole, before the link (`MentionText` kept the code point before the `@` inside the link's span).
- **Tested:** each construct of the comment dialect; the spacing; a spoiler over two paragraphs as one group; the "never more" matrix in all four compact dialects (`# h`, `## h`, `> q`, a picture, a link, `<b>x</b>`, `<https://x.com>`, a bare address, `---`, `***`, `<div>`, a setext heading, a table, a four-space indent and a reference definition come back as their text; `||x||` is covered in a comment and text elsewhere; lists and code are text in the bio and the thought); 28 injection attempts in every compact dialect (script, event handlers, `javascript:` in a link, an autolink, a picture and a definition, raw HTML and comments, entities, escaped `<`, HTML inside a spoiler, the renderer's own `spoiler` and `mention` tags typed by hand, a fence's info string, code closing its own tags), where every element drawn must be one the dialect draws and carry only its own attributes (a mention's `href` is `/<lang>/u/<name>`, an emoji's `src` the Twemoji CDN); and the server render (no `window`, a known language drawn plain, the file free of the client directive and of hooks). The corpus snapshot draws comments through `RichText` now (`corpus-render.test.mts`; only the 24 comment entries changed), and `mentions.test.mts` holds both `RichText` and `MentionText` to the grammar.

**`RichText`, loading** (`src/components/shared/rich-text/lazy-rich-text.tsx`; `tests/unit/shared/text/lazy-rich-text.test.mts`, `tests/unit/shared/architecture/rich-text-editor-loading.test.mts`, `tests/e2e/comment-text-loading.spec.ts`):

- **Why.** Drawn by a static import, `RichText` put react-markdown, the compact reading and the sanitizer (about 157 KB uncompressed) in the First Load JS of every page with comments, measured against the deployed 676606b7: lists, awards, shots and clips +157 KB, the console +376 KB (with the case titles' reading, "Plain text" below), the pages that already held `MarkdownContent` +11 to +26 KB.
- **How.** Client components import `RichText` from `lazy-rich-text.tsx`, same props. The server draws the text in full: its bundle loads the renderer as the module is read, and `use()` waits for it on a request that comes first. In the browser the renderer is a chunk of its own. Until it is there, a text that was hydrated draws the same `div` (`richTextClass` from `rich-text-class.ts`, the caller's class and attributes, `data-context-text` included, so "Copiar texto" works) with an empty `dangerouslySetInnerHTML` (`{ __html: "" }`) and `suppressHydrationWarning`. React does not hydrate the children of an element whose inner HTML it sets, nor remove them, and writes that inner HTML again only when the prop is another object, so the prop is one module-level object (`serverDrawing`) and the server's drawing stays as it was through every render: no raw Markdown, no shift, no mismatch. (React 19 compares the object, not its `__html`: an object written in the markup wiped the drawing on the first render after hydration.) Whether a text was hydrated is the first render's answer from `useSyncExternalStore`, which reads the server's snapshot ("ready") only while hydrating, kept in state for the text it drew: an edit saved before the chunk came is not that drawing. The boundary asks for the chunk when it mounts, and the real text takes the `div`'s place in one commit, with the spoilers' buttons and the mentions' client links; until then a spoiler cannot be revealed and a mention navigates as a plain link.
- **Not a Suspense boundary.** `next/dynamic` (ssr kept) or `lazy` under `Suspense` leaves the text's boundary dehydrated until the chunk comes, and an update that reaches a dehydrated boundary switches it to client rendering: its fallback replaces the server's drawing. One reaches every page: `StaffProvider` (`[lang]/layout.tsx`) sets its answer after hydration, which gives its context a new value, and React marks every dehydrated boundary under a changed context as updated. Without a boundary of its own the suspension would hold the page's (the `loading.tsx` skeleton).
- **Texts drawn on the client.** A text mounted on the client draws at once when the chunk is there; no text is ever an empty element. The surfaces that mount texts on the client wait for the chunk first: the content thread with its rows (`fetchRows`, its two placeholders, "Tentar de novo" when either read failed), a profile wall drawn on the client (a profile opened from a link, which has no server drawing to keep) through `useRichTextStatus()`, which answers "ready" for a hydrated wall, "loading" (its two placeholders) or "failed" ("Não foi possível carregar." and "Tentar de novo", which asks again), a profile thread's first comment with the answer to its post (`createComment`), and an account's content in the console with its rows (`loadContent`). A text that comes before the chunk all the same (a case's quote in a console opened from a link, the removal dialog's quote) draws a bar a line, up to three (`skeleton-block`, `aria-busy`), and after a failed download says "Não foi possível carregar." in its place. `loadRichText()` is one promise for the page; a failed download is dropped, so the next caller (a later mount, "Tentar de novo") asks again, and every text waiting on it follows (a small store the boundary subscribes to). The wall's module and the console's ask for it as they are read in the browser, so a wall or a case drawn on the client usually finds it there; on a profile that costs the chunk's download even when the wall is empty.
- **Held by** `rich-text-editor-loading.test.mts`: every `"use client"` module under `src` (found by its directive prologue, about 400) reaches `rich-text.tsx` by no chain of static imports, nor `plain-text.ts` or `comment-text.ts` (plain text is worked out on the server, and they bring the codec's reading), so a client caller added in phase 3 is held without being listed, and an offender is named with the chain that reaches the first of them (phase 3; a client module importing one, directly or through another, fails, and the boundary or a type import does not). The boundary, `comment-parts.tsx`, both threads, the console, `report-target.tsx`, `moderation-dialogs.tsx`, `account-panel.tsx` and `cases.ts`, measured when the boundary was built, keep the whole rule: they reach none of `rich-text.tsx`, `code-block.tsx`, `compact.ts`, `pipeline.ts`, `plain-text.ts`, the codec or `comment-text.ts`, and no react-markdown, unified, remark, rehype, micromark, mdast or hast package, by static imports; the four call sites import the boundary. `lazy-rich-text.test.mts`: on the server the boundary draws the renderer's markup, character for character, and in a browser before the chunk its element's opening tag is the drawing's, with nothing inside. `useRichTextStatus()` answers "ready" on the server and while hydrating without the chunk, so the server's page draws the wall's comments, not its placeholders. `rich-text-editor-loading.test.mts` also holds, in the source, the failed download dropped, the one element with nothing inside being the hydrated text's, the placeholder line and the failure's words, the wall's and the console's early ask, and the wall's and the content thread's wait. `comment-text-loading.spec.ts` (the browser) holds the renderer's chunk back with `page.route` (the chunk with `RichText`'s fence-language pattern) and checks that a server-drawn comment keeps its words through `StaffProvider`'s answer and a render of the wall (a key typed in the composer), its spoiler not yet opening, then opens once the chunk is released; and that a wall reached by a link shows its two placeholders until then, with no comment body drawn empty at any moment (a `MutationObserver`).
- **Measured** (Turbopack build, each route's First Load JS uncompressed against 676606b7, before and after): lists +157.7 to +16.9 KB, awards +157.0 to +16.2, shots and clips +156.9 to +17.5, the console +376.1 to +6.7, entry and review +18.7 to +14.5, a profile +12.9 to +8.6, the studio +11.4 to +7.4, the game page +25.8 to -2.7 (it had the compact field's shell and `RichText` through the journey's editor, `CommunityTextArea` above). What the comment pages keep is the compact field's shell, which is meant to be there (section 3); `check-editor-first-load.mjs` still finds no editor code in any route.
- **Not verified in a browser:** `comment-text-loading.spec.ts` itself until it runs on a build; the console reached by a link (its quote's placeholder line), a failed download (the wall's "Tentar de novo", a text's "Não foi possível carregar."), the Twemoji `img` swapped in (a new element, cached), and the threads, the forms and the console at phone and desktop widths. A hydrated text whose download failed keeps the server's drawing, readable, with spoilers that do not open.

**Comments, as built (phase 2):**

- **The thread.** `CommentArticle`'s body is `RichText` (comment) in a `div` whose `data-context-text` holds the text as written, and the context menu's "Copiar texto" copies that: the source, Markdown markers included, as the editors copy plain text (section 2). The drawing's `textContent` lost each emoji (an `img` whose `alt` is the emoji) and a numbered list's numbers (drawn by CSS). The tombstone is a `p[data-deleted]` drawn by utilities (11px, muted, italic). The thread's unlayered `.profile-comment-list article p` (13px, 7px above, `pre-wrap`), `article p[data-deleted]` and `.profile-comment-thread > article[data-deleted] p` are gone: they would have drawn every paragraph of a comment with `pre-wrap` and its own margin, and they already drew the error of an edit form (which sits inside the article) in 13px dim instead of red.
- **The forms.** `CommentInlineForm` (a reply, an edit) and both composers (`content-comments.tsx`, `profile-comments.tsx`) are `CompactField` (comment). The author's spoiler switch is its `start`, the counter its own, cancel and submit its `action`, the error its `error`; a reply's "Respondendo a" keeps its accent inside the field's label, and an edit, which shows no label, names its field "Editar comentário" through a hidden one (`hiddenLabel`); the staff note stays under the field, read with the switch. A form's submit button takes the editor's checked save (`commentSave(saveRef, typed)`, `useCommentSave()` in `comment-parts.tsx`; the textarea's text while the field is still one), and Enter sends through `onSubmit` with the checked text, so both reach the same `submit` or `update`, which normalise and validate as before. A blocked save shows the field's notice and sends nothing. `CommunityTextArea` stays, for the journey's day note only (phase 3), and with it `.profile-comment-form-error`; it has its own module (`community-text-area.tsx`), since the comment parts hold the compact field and the lazy `RichText`, which the game page (through `game-log-actions.tsx` and the journey's editor) loaded with it. The composers' and the inline form's rules that would have drawn over the field (`label`, `textarea` with its focus and invalid rings, `footer`, `small`) are gone, with their two exceptions in `base.css`'s focus ring rule.
- **The limit.** The counter and the editor's refusal count `measureText("comment")`: code points of the text `normalizeCommentBody` leaves, as the forms, the routes (`optionalText(body, "body", 2000)`, then the database) and `normalize_comment_body` count. `tests/unit/features/comments/comment-limit.test.mts` holds the counter, the codec's `markdownLength`, the textarea's `fitText` and `allowsLength` to `isValidCommentBody`, to both routes' check and to the SQL function's source, on emoji (one code point, a ZWJ family, a flag, a heart with its selector, a keycap), a combining accent beside the precomposed letter, no-break and ideographic spaces (which nobody trims) and whitespace at the ends: what the editor lets through at 500 is taken, one code point more is refused by all. `tests/db/comment-body-limit.test.mts` runs `normalize_comment_body` itself on the same texts.
- **Plain text.** `commentPlainText(text, cut?)` (`src/features/comments/comment-text.ts`) is `markdownPlainText(text, "comment")`; where the database cut the text first (`left(..., n)`), a marker the cut left open (`**`, an `_` that is not inside a word, a backtick, `||`) would be drawn as text, so the line ends before it with an ellipsis. Its readers:
  - a notification's title for the six kinds titled with a comment's start (`profile_comment`, `screenshot_comment`, `post_comment` and their `_like`), through `notificationTitle` (`src/features/notifications/notification-title.ts`, cut 80): in `GET /api/v1/notifications`, which the inbox reads, and in the push's title (`push-delivery.ts`). `pushMessage` is unchanged: `push-copy.ts` is in the inbox's client bundle, and the reading would have come with it. A reply's title is written by `private.comment_notification_title`, whose `||...||` pattern does not know code: since 0139 a body with a backtick and two pipes gets no title, because the thread can read those pipes as code and cover words the pattern left out (``use `||` para spoiler: ||o chefe morre||`` was titled ``use `…o chefe morre||``), and 0139 cleared the titles already written for such a body on the three reply kinds; the three `_like` kinds go to the comment's author and keep theirs;
  - the moderation case's title (`caseTitle`), the comment's first line (`commentFirstLine`), read on the server: the console's read fills in the target's `excerpt_words` (`caseOf` in `console-read.ts`, for the queue and for a case's detail), and `caseTitle` only quotes it. `cases.ts` is in the console's bundle, and reading there brought `plain-text.ts` and the codec's reading (GFM, `rehype-raw` and parse5, directives) into it.
- **The moderation evidence is not plain text.** The reported comment in the case's quote, in the removal confirmation and in an account's content in the console, and the comment a reported reply answered (the database's first 280 characters, a construct the cut leaves open drawn as its text), are drawn by `RichText` with `showSpoilers`: plain text puts an ellipsis where a spoiler covered words, which can be what was reported, and the console labels rather than hides (the whole comment's spoiler flag is a pill over visible words), so each spoiler is shown with its trace instead of waiting for a click. No page has comment metadata or an OG image.
- **For API clients:** the stored body is unchanged, and the routes' contract (`body`, at most 500 code points after trimming, 2000 UTF-16 units on the wire) too. What changed is how the body is read: Markdown in the comment dialect (bold, italic, inline code, fenced code, bullet and numbered lists, `||spoilers||`, `@mentions`; everything else, HTML included, is its text), and `target_title` of the six comment notification kinds in `GET /api/v1/notifications` is now the comment's words as plain text (null when none is left, as for a comment that is all code, and for a reply marked as a spoiler or, since 0139, holding both a backtick and two pipes). The API reference and `content/docs` are updated separately.
- **E2E:** `fillRichText(field, text)` (`tests/e2e/fixtures/rich-text.ts`) waits for the editor to replace the textarea, clears it and types key by key, a line break as Shift+Enter; the field is found by its label (`getByRole("textbox", { name: "Inicie uma conversa" })`), which names the textarea and the editor alike, since the editor has no `placeholder` attribute for `getByPlaceholder`. `signed-in-flows`, `context-menu` and `awards` use it; no other spec typed into a comment.

## 7. Rollout (sizes in engineer-days; each phase can ship alone)

| Phase                                    | Contents                                                                                                                                                                                                                                                           | Acceptance and tests                                                                                                                                                                                                                                | Size  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| **0. Groundwork** (nothing visible)      | Extract `pipeline.ts`, move `spoiler-syntax.ts`, one mention grammar, `/api/people/suggest`, collect the corpus, the audit script                                                                                                                                  | Renderer output identical on all current tests except the new mention-boundary cases; route tests                                                                                                                                                   | 3     |
| **1. Foundation** (no surface)           | Packages; codec for all dialects; TipTap extensions; `FullEditor`, `CompactField`, emoji popover and sheet script, mention list, Twemoji decorations; a page gated by `E2E_ENABLED`                                                                                | Codec tests 1–6 from section 2; schema checks; whole-document check; e2e on the gated page (shortcuts, mention keyboard, emoji insert, paste, counter, full screen layering, axe); budget: no First Load JS growth on routes without fields         | 10–12 |
| **2. Comments**                          | `RichText` replaces `MentionText` at `comment-parts.tsx:246`; `CompactField` in `CommunityTextArea` and `CommentInlineForm`; Enter policy; API docs                                                                                                                | Audit gate passed; `comment-spoiler.test.mts` ported to `RichText`; code-point limits match the database; XSS cases; e2e (`signed-in-flows:52`, `context-menu:594`, `awards:308`) move to a `fillRichText` helper                                   | 5–6   |
| **3. Bio, thought, descriptions, notes** | bio and thought (hidden inputs, OG plain text); shot and clip descriptions (`alt`); aspect notes; lists, items, awards; journal notes and session notes (`note` dialect, display unchanged); emoji button on single-line fields                                    | `control-feedback.spec:108`, `gallery-upload.spec:350`, `playlog.spec:77` updated; `profile-limits.test` unchanged and passing; theme and three-language checks                                                                                     | 6–8   |
| **4. Reviews full editor**               | `FullEditor` (review dialect) in `review-studio-form.tsx:473`; local draft; preview; full screen                                                                                                                                                                   | e2e `signed-in-flows:217-325` checks for `h2` in `.ProseMirror` instead of `.cm-content` with `##`; `popup-layers.test` path; `markdown-editor-loading.test` → `lazy-full-editor`; excerpt and spoiler tests unchanged; reviews pass the data check | 5–7   |
| **5. Showcase full editor**              | Showcase node views: game embeds with search, callout, details, regions with language/theme/device badges, sized and spoiler images, YouTube badge, checklist, tables as source blocks (or extension-table, owner's call); the "+" menu; studio text block (4,000) | `profile-showcase.spec` (carousel, a multi-line spoiler with no `li`); the `giveShowcase` corpus byte-identical; the data check over every stored showcase                                                                                          | 8–10  |
| **6. Remove CodeMirror**                 | Delete `markdown-editor.tsx` and `lazy-markdown-editor.tsx`, the packages, `.cm-editor` in `twemoji-manager`; `control-border-contrast.test:935` moves to `.ProseMirror-focused`; docs `frontend-styling.md:1264`; the `ui-stability` fixture                      | Full unit, e2e and build pass; build output shows the CodeMirror chunks are gone                                                                                                                                                                    | 1–2   |
| **7. Durable mentions** (optional)       | `content_mentions` migration, every save path, display resolver, API docs                                                                                                                                                                                          | DB policy tests; a rename followed by someone else registering the old name keeps the link on the original person                                                                                                                                   | 4–6   |

**Total:** about 42–54 days (phase 7 included).

**Phase 1 acceptance, as built:**

- **The gated page** is `/[lang]/harness/rich-text` (`src/app/[lang]/(platform)/harness/rich-text/`): the full editor for a review, sent by a form reading `FormData`, and in a dialog for the showcase (4000, `saveRef`); the compact field for a comment (`saveRef` and `onSubmit`), a bio and a thought (forms reading `FormData`). Each section shows the text it last sent, exactly as stored (`data-no-twemoji`). A query parameter named after a field is its starting text (`?review=...`).
- **Only under `ULOGGD_E2E=1`.** The proxy lists `harness` among the known segments only under the flag (`harnessSegments` in `src/proxy.ts`). It has to be listed: `route-registration.test.mts` holds that every top-level route under `app/[lang]` is declared in the proxy, and a signed-in request under the harness would otherwise be answered 404. Without the flag the segment is unknown, so the proxy answers its real 404 before any page runs, and the page calls `notFound()` itself as a second lock (`e2e-harness-pages.test.mts`). The build served without the flag answered 404 there.
- **The e2e** (`tests/e2e/rich-text-editor.spec.ts`, on `desktop-chromium` and `mobile-chromium`): the shortcuts and the stored Markdown they give, the `@` list by keyboard (people answered with `page.route`), an emoji from the picker in a compact field and in the full editor, paste of Markdown text and of a web page's HTML, the counter on the stored text and the limit, full screen over the page and over a dialog with its menus, tooltip and people list on top, the Enter policy under a mouse and under a finger, "Editar código" on a source block, a checklist's box beside its words, and axe with the people list open and closed.
- **The budget** is `node scripts/maintenance/check-editor-first-load.mjs` after a build, and every build that is checked or ships runs it: `ci.ps1` after its build, `checks.yml` after `npm run build`, and `package-square.sh` right after the deploy's own build (`deploy:local` runs `ci.ps1 -Skip build`, so the packager's build is the one that must be held). It reads each route's First Load JS as Next lists it (`.next/diagnostics/route-bundle-stats.json`) and looks in those chunks for a string only each library's code holds (TipTap core and React, the four ProseMirror packages, lowlight, highlight.js, emoji-mart, and the codec's save message). A production chunk names its modules by number, so a fingerprint is the readable test; each must be found somewhere in the build, or the check fails as proving nothing (`check-editor-first-load.test.mts` holds them against the installed packages and the source). Measured on `work/editor`: none of 71 routes holds any of them, the harness included (1,359.7 KB, 442.4 KB gzip, against 1,314.1 KB and 426.3 KB for `/about`); TipTap, ProseMirror, lowlight, highlight.js and the codec are one lazy chunk of 589.5 KB (185.2 KB gzip), emoji-mart another of 77.6 KB (27.5 KB gzip). Unlike the risk list's "compare against the base", it needs no second build, and it says nothing about growth from code that is not the editor's.
- **Found by it, and fixed:** Mod+Enter on Chrome for Android (section 3); a task item's box on a line of its own above its words (the selectors read `data-type`, which TipTap's view of a task item does not draw); the full screen's scrim not reaching the strip the root keeps for a classic scrollbar (`rootVeilClass("scrim")`, as every modal does, and the frame's own surface below 621px, where the frame touches that edge); the people list's long names overflowing it (the list is a grid, whose column grew to the longest name).
- **Found, not fixed:** ProseMirror learns of a caret the browser moved itself (End, Home, Shift+Home, Ctrl+End) from `selectionchange`. At the e2e's typing speed, with eight browsers at once, the next key sometimes came first, or a redraw put the editor's older caret back, so an Enter after End replaced a selected text and a Ctrl+K after Shift+Home linked nothing. Nobody types that fast, so the spec presses such a key until the editor holds the caret it should (`moveCaret`); if slow phones show it, a keydown handler that reads the page's selection first is the fix.
- **Not covered:** IME composition and the soft keyboards of Android and iOS (the device checklist in section 8), screen readers, and the gray and onyx themes (the page was looked at in dark and light, at 390 and 1440).

**Phase 2 acceptance, as built** (what was built is in section 6, "`RichText`, as built" and "Comments, as built"):

- **Checks on `work/editor`:** typecheck, lint, `check:architecture` (0 violations), Prettier and the whole unit suite (2950 tests, 8 skipped) pass; `tests/db/comment-body-limit.test.mts` passes on the local test database.
- **The budget:** a build of the branch (Turbopack, as the deploy builds) with `check-editor-first-load.mjs`: none of 71 routes holds editor code in its First Load JS, the comment pages included, where `RichText` and the compact field's shell now are. That check knows only the editor's libraries: `RichText` itself had added up to 157 KB to the comment pages (376 KB to the console) and was moved behind a lazy boundary afterwards (section 6, "`RichText`, loading"). The harness is 1,375.6 KB (446.6 KB gzip). The editor's lazy chunk is 502.1 KB (157.7 KB gzip) without the highlighter, now a chunk of its own (section 8). A worktree's `node_modules` is a junction into the main checkout, which Turbopack refuses ("points out of the filesystem root"), so that build ran with a `turbopack.root` above both checkouts set in `next.config.ts` for the build only, not committed.
- **Not yet done:** the e2e (`signed-in-flows`, `context-menu`, `awards`, on both projects, with `fillRichText`) and the screenshots of the threads, the forms and the console at phone and desktop widths in both themes; they need the shared browser server.

## 8. Risks and mitigations

- **Bundle and load time:**
  - All editor code is in lazy chunks; the compact shell is a server-rendered textarea, preloaded on idle or when visible.
  - Emoji-mart and its data load only when the pointer or focus reaches the emoji button, and the sheet only when the picker opens.
  - lowlight loads only when a code block is present. As built in phase 1 it does not: the code block extension holds it, so lowlight and its languages are in the editor's own lazy chunk, loaded with any editor (section 7, phase 1 acceptance). Since phase 2 `RichText`'s code block imports `highlight.ts` too, so the build gives it a lazy chunk of its own (86.7 KB, 27.1 KB gzip), shared by the two: a page loads it for a code block that names a language, and an editor still loads it with the editor.
  - Set a budget per route and compare the build's `.next/static/chunks` against the base. Built in phase 1 as a stricter check that needs no second build: no route's First Load JS may hold any of the editor's libraries at all (`scripts/maintenance/check-editor-first-load.mjs`, section 7).
  - Risk: the first focus can come before the chunk arrives. The textarea simply keeps working until then.
- **IME, Android and mobile keyboards:**
  - ProseMirror composition can be broken by input rules, the suggestion list, Enter (`keyCode 229`) and autocorrect running across atoms.
  - Never act on Enter while composing; keep Twemoji as decorations, not node views; put spaces around mention atoms.
  - Manual device checklist for each surface phase: Android Chrome with Gboard and Samsung Keyboard, Samsung Internet, iOS Safari including dictation. If decorations break composition, turn them off on Android.
- **Accessibility:**
  - The toolbar uses `role=toolbar` with roving tabindex, `aria-pressed` and labels in three languages.
  - The editable is labelled by `labelledBy` and described by the counter and errors.
  - The mention list follows section 5. Focus returns correctly after full screen and after the picker.
  - The emoji-mart shadow DOM needs keyboard and NVDA checks; it is replaceable behind `emoji-picker.tsx`.
- **Paste from Word or HTML:** only schema nodes survive; `mso` styles, `<font>` and data/`http` images are dropped; Markdown text goes through the codec; oversized pastes are refused with a notice.
- **XSS:**
  - Node views never use `innerHTML`; source atoms are text.
  - Link `isAllowedUri` allows only http, https and mailto; images must be https.
  - The mapper checks against the dialect's sanitize schema.
  - The display sanitizer remains the security boundary. The codec is not one.
  - The compact renderer has no `rehype-raw`.
- **SSR and hydration:** `immediatelyRender:false` plus `ssr:false`; `RichText` uses no hooks and runs deterministically on the server.
- **Silent text changes:** rules (a) to (d) in section 2, the CI corpus, fuzzing, and the data check on a local restore before phases 4 and 5. Limits are counted on the serialized text, so any added escaping shows in the counter.
- **Spoilers:** the coverage-includes test and the existing excerpt-parity tests stay green in every phase.
- **Dependency health:**
  - emoji-mart's last release was 5.6.0 (2024-04-25) and its data stops at Emoji 15. That is acceptable, and the picker can be replaced in one file.
  - TipTap's own Markdown extension warns it is an early release; that does not affect us, since we do not use it.
- **Product changes the owner should confirm:**
  - The comment Enter policy.
  - The audit threshold, or the format column.
  - Single Enter in the full editor now starts a new paragraph (more space than CodeMirror's `\n`); Shift+Enter gives a line break.
  - Showcase line numbers go away.

## 9. Second opinion (Codex, gpt-6-luna, read-only, draft on stdin)

**Kept:**

- It agreed with keeping Markdown and with not using `@tiptap/markdown`.
- **Slicing caveat:** a block processed alone can read differently from the whole document. Hence the merge rules (wrappers, cross-block spoilers, references) and the whole-document check.
- **Source atoms:** they need an explicit editing contract, now defined in section 2.
- **Matching unedited blocks by content alone is ambiguous** when blocks repeat or are reordered. It became a stable `srcId` with adjacency checks, a document-level check and a defined fallback.
- **Cross-block spoilers** are now group marks instead of literal text with a highlight.
- **The plain-text gate** for old comments and other fields (the audit, or a format column).
- **The mapper must not get around the sanitizer;** the codec is not a security boundary.
- **The acceptance list:** undo across atoms, the textarea-to-editor handover keeping focus and form submission, and filling the mention index on every save path.

**Dropped:** nothing substantive. Its "keep the full original as a fallback" point became "write all blocks fresh, else block the save", because an edited document cannot fall back to the old text.

### Critical files for implementation

- C:/Users/UeKei/Desktop/uloggd/src/components/shared/markdown/markdown-content.tsx
- C:/Users/UeKei/Desktop/uloggd/src/shared/text/markdown/spoiler-syntax.ts (moved there in phase 0, beside `pipeline.ts` and `mentions.ts`)
- C:/Users/UeKei/Desktop/uloggd/src/components/shared/markdown/markdown-editor.tsx
- C:/Users/UeKei/Desktop/uloggd/src/features/comments/components/comment-parts.tsx
- C:/Users/UeKei/Desktop/uloggd/tests/unit/shared/ui/popup-layers.test.mts
