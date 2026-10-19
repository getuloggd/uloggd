import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppRouterContext,
  type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import {
  SensitiveFlagField,
  SpoilerFlagField,
} from "@/components/shared/spoiler-flag-field";
import { SpoilerVeil } from "@/components/shared/spoiler-veil";
import {
  spoilerRanges,
  wrapSpoiler,
} from "@/components/shared/markdown/spoiler-syntax";
import { JournalGallery } from "@/features/journal/components/journal-gallery";
import { ActivityStream } from "@/features/activity/components/activity-stream";
import type { SocialEntry } from "@/features/activity/types";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * One pattern for spoilers across the site (frontend-styling.md): a cover for
 * whole content, a veil for pictures, a mark for inline words, one author
 * switch, and one ask when a picture is both a spoiler and sensitive.
 */

const html = (node: ReactNode) =>
  renderToStaticMarkup(node).replace(/<!-- -->/g, "");

type SpoilerCoverProps = Parameters<typeof SpoilerCover>[0];
type SensitiveCoverProps = Parameters<typeof SensitiveCover>[0];
const spoilerCover = (
  props: Omit<SpoilerCoverProps, "children">,
  child: ReactNode,
) => html(createElement(SpoilerCover, props as SpoilerCoverProps, child));
const sensitiveCover = (
  props: Omit<SensitiveCoverProps, "children">,
  child: ReactNode,
) => html(createElement(SensitiveCover, props as SensitiveCoverProps, child));

test("the spoiler cover is a closed details that says what it covers", () => {
  const titles: Record<string, [string, string, string]> = {
    review: [
      "Esta avaliação contém spoilers",
      "This review contains spoilers",
      "Esta reseña contiene spoilers",
    ],
    session: [
      "Esta sessão contém spoilers",
      "This session contains spoilers",
      "Esta sesión contiene spoilers",
    ],
    comment: [
      "Este comentário contém spoilers",
      "This comment contains spoilers",
      "Este comentario contiene spoilers",
    ],
    images: ["Imagens com spoilers", "Spoiler images", "Imágenes con spoilers"],
    // The Galeria's items: a shot (the row's kind is still `screenshot`)
    // and a clip, named as the gallery names them in every language.
    screenshot: [
      "Este shot contém spoilers",
      "This shot contains spoilers",
      "Este shot contiene spoilers",
    ],
    clip: [
      "Este clip contém spoilers",
      "This clip contains spoilers",
      "Este clip contiene spoilers",
    ],
  };
  const langs: UiLang[] = ["pt-BR", "en", "es"];
  for (const [kind, words] of Object.entries(titles))
    langs.forEach((lang, index) => {
      const cover = spoilerCover(
        { kind: kind as "review", lang },
        createElement("p", null, "O segredo"),
      );
      assert.match(
        cover,
        new RegExp(
          `^<details[^>]*data-cover="spoiler"[^>]*><summary[^>]*>[\\s\\S]*${words[index]}[\\s\\S]*</summary><p>O segredo</p></details>$`,
        ),
        `${kind} ${lang}`,
      );
      assert.doesNotMatch(cover, /<details[^>]*\bopen\b/);
    });
  const cover = spoilerCover({ kind: "review", lang: "pt-BR" }, "x");
  // The warning tone, the hint for the pointer in hand, and the open row.
  assert.match(cover, /bg-warning\/10 text-warning/);
  assert.match(cover, /pointer-fine:hidden">Toque para revelar/);
  assert.match(cover, /pointer-fine:inline">Clique para revelar/);
  assert.match(cover, />Ocultar spoilers</);
  // The open look keys on its own details, so a cover inside another open
  // disclosure keeps its closed face.
  assert.match(cover, /\[details\[open\]&gt;&amp;\]:bg-transparent/);
  // The dashed edge is the controls' 3:1 outline, with its hover step: the
  // strong line colour all but vanished in dark and onyx.
  const summary = /<summary[^>]*class="([^"]*)"/.exec(cover)?.[1] ?? "";
  assert.match(summary, /\bborder-dashed\b/);
  assert.match(summary, /(?:^| )border-field(?: |$)/);
  assert.match(summary, /(?:^| )hover:border-field-hover(?: |$)/);
  assert.doesNotMatch(summary, /border-line-strong/);
  // The title keeps its line height next to its size.
  assert.match(cover, /class="text-13 leading-snug/);
  assert.doesNotMatch(cover, /group-open/);
  assert.match(
    spoilerCover({ kind: "review", lang: "en" }, "x"),
    />Hide spoilers</,
  );
});

test("the sensitive cover is the heavier sibling, and says spoilers when it is the one ask", () => {
  const sensitive = (spoilers: boolean, lang: UiLang, open = true) =>
    sensitiveCover({ sensitive: open, spoilers, lang }, "img");
  const plain = sensitive(false, "pt-BR");
  assert.match(plain, /^<details[^>]*data-cover="sensitive"/);
  assert.match(plain, /Conteúdo sensível/);
  assert.match(plain, /Clique para mostrar/);
  assert.match(plain, /Ocultar conteúdo sensível/);
  assert.match(plain, /min-h-24/);
  assert.doesNotMatch(plain, /spoilers/);
  assert.match(sensitive(true, "en"), /Also contains spoilers\. Click to show/);
  assert.match(
    sensitive(true, "es"),
    /También contiene spoilers\. Toca para mostrar/,
  );
  // Not sensitive: no cover at all.
  assert.equal(sensitive(true, "en", false), "img");
});

const images = [
  {
    id: "i1",
    url: "https://cdn.example.com/a.webp",
    width: 1280,
    height: 720,
    caption: null,
  },
];

test("a gallery that is both a spoiler and sensitive is asked about once", () => {
  const both = html(
    createElement(JournalGallery, {
      images,
      lang: "pt-BR",
      spoilers: true,
      sensitive: true,
      className: "diary-entry-gallery",
    }),
  );
  assert.equal(both.match(/<details/g)?.length, 1);
  assert.match(both, /data-cover="sensitive"/);
  assert.match(both, /Também contém spoilers/);
  // The caller's layout class goes on the outermost element, the cover.
  assert.match(both, /^<details class="[^"]*diary-entry-gallery/);
  const spoiler = html(
    createElement(JournalGallery, {
      images,
      lang: "pt-BR",
      spoilers: true,
      className: "diary-entry-gallery",
    }),
  );
  assert.equal(spoiler.match(/<details/g)?.length, 1);
  assert.match(spoiler, /data-cover="spoiler"/);
  assert.match(spoiler, /Imagens com spoilers/);
  const open = html(
    createElement(JournalGallery, {
      images,
      lang: "pt-BR",
      className: "diary-entry-gallery",
    }),
  );
  assert.doesNotMatch(open, /<details/);
  assert.match(open, /^<ol class="journal-gallery diary-entry-gallery"/);
});

function diary(overrides: Partial<SocialEntry>): SocialEntry {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    publicId: "Abc2345678",
    kind: "diary",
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
    content: "A nota da sessão.",
    images,
    playedOn: "2026-10-01",
    spoilers: false,
    visibility: "PUBLIC",
    createdAt: "2026-10-01T12:00:00.000Z",
    ...overrides,
  } as SocialEntry;
}

const router = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
} as unknown as AppRouterInstance;

test("the feed covers a session's note and pictures under one cover", () => {
  const feed = (entry: SocialEntry) =>
    html(
      createElement(
        AppRouterContext.Provider,
        { value: router },
        createElement(ActivityStream, { entries: [entry], lang: "pt-BR" }),
      ),
    );
  const spoiler = feed(diary({ spoilers: true }));
  assert.equal(spoiler.match(/<details/g)?.length, 1);
  assert.match(
    spoiler,
    /data-cover="spoiler"[\s\S]*Esta sessão contém spoilers[\s\S]*<\/summary>[\s\S]*A nota da sessão[\s\S]*journal-gallery[\s\S]*<\/details>/,
  );
  // Spoiler and sensitive: still one cover, the sensitive one.
  const both = feed(diary({ spoilers: true, sensitive: true }));
  assert.equal(both.match(/<details/g)?.length, 1);
  assert.match(both, /data-cover="sensitive"[\s\S]*A nota da sessão/);
  // Sensitive pictures alone: the note reads, the pictures wait.
  const sensitive = feed(diary({ sensitive: true }));
  assert.equal(sensitive.match(/<details/g)?.length, 1);
  assert.match(sensitive, /A nota da sessão[\s\S]*data-cover="sensitive"/);
  // Neither: nothing covered.
  assert.doesNotMatch(feed(diary({})), /<details/);
});

test("the picture veil: black and white over artwork, sensitive wording wins", () => {
  const spoiler = html(createElement(SpoilerVeil, { lang: "pt-BR" }));
  assert.match(spoiler, /data-veil="spoiler"/);
  assert.match(spoiler, /bg-black\/40[^"]*text-white/);
  assert.match(spoiler, />Spoiler</);
  assert.match(
    html(createElement(SpoilerVeil, { lang: "en", sensitive: true })),
    />Sensitive content</,
  );
  // Thumbnails too small for the full words get the short one.
  assert.match(
    html(
      createElement(SpoilerVeil, {
        lang: "pt-BR",
        sensitive: true,
        compact: true,
      }),
    ),
    />Sensível</,
  );
});

test("the author's switch keeps a form's checkbox semantics and says what it does", () => {
  const field = (checked: boolean) =>
    html(
      createElement(SpoilerFlagField, {
        lang: "pt-BR",
        kind: "session",
        name: "spoilers",
        checked,
        onCheckedChange: () => {},
      }),
    );
  // FormData reads "on" when set, nothing when not, as the checkbox gave.
  assert.match(
    field(true),
    /<input type="hidden" name="spoilers" value="on"\/>/,
  );
  assert.doesNotMatch(field(false), /<input/);
  assert.match(field(true), /role="switch" aria-checked="true"/);
  // A div, not a label: the composers' legacy label rules lay labels out as
  // fields.
  assert.match(field(false), /^<div/);
  assert.match(field(false), /bg-warning\/10 text-warning/);
  assert.match(field(false), /A anotação e as imagens ficam cobertas/);
  // The review hint reminds the author that the title stays visible.
  const review = html(
    createElement(SpoilerFlagField, {
      lang: "en",
      kind: "review",
      checked: false,
      onCheckedChange: () => {},
    }),
  );
  assert.match(review, /The title stays visible, so keep spoilers out of it\./);
  assert.match(
    html(
      createElement(SensitiveFlagField, {
        lang: "es",
        checked: false,
        onCheckedChange: () => {},
      }),
    ),
    /Contenido sensible/,
  );
});

test("the editor marks what the renderer covers, and only that", () => {
  const source =
    "a ||um\ndois|| b `||código||` c\n```\n||cerca||\n```\n||fim||";
  const marked = spoilerRanges(source).map(([from, to]) =>
    source.slice(from, to),
  );
  assert.deepEqual(marked, ["||um\ndois||", "||fim||"]);
  // A fence inside a spoiler is part of it, for the editor as for the page.
  const fenced = "||a\n```\n||b\n```\nc||";
  assert.deepEqual(spoilerRanges(fenced), [[0, fenced.length]]);
  // A spoiler's paragraphs are covered one by one; the spacers stay out.
  assert.equal(
    wrapSpoiler("um\n\ndois\n\n<br />\n\ntrês"),
    "<spoiler>um</spoiler>\n\n<spoiler>dois</spoiler>\n\n<br />\n\n<spoiler>três</spoiler>",
  );
});

test("the replaced spoiler looks are gone from the stylesheets and the markup", async () => {
  const root = path.join(process.cwd(), "src");
  const files: string[] = [];
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(css|tsx?)$/.test(entry.name)) files.push(full);
    }
  };
  await walk(root);
  const legacy =
    /\b(?:spoiler-content|md-spoiler|review-spoiler-toggle|review-preview-spoiler|journal-gallery-spoiler|sensitive-cover|activity-screenshot-spoiler|social-check)\b(?![-/])/;
  const found: string[] = [];
  for (const file of files) {
    const text = await readFile(file, "utf8");
    text.split(/\r?\n/).forEach((line, index) => {
      // The module path of the shared cover is not the old class.
      if (/components\/shared\/sensitive-cover/.test(line)) return;
      if (legacy.test(line))
        found.push(`${path.relative(root, file)}:${index + 1}`);
    });
  }
  assert.deepEqual(found, []);
});
