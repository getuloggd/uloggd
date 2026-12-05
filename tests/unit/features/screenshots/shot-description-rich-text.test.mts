import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import { StaffProvider } from "@/features/moderation/components/staff-context";
import {
  SHOT_DESCRIPTION_MAX,
  ShotDescriptionField,
  checkedDescription,
  shotDraftTitle,
} from "@/features/screenshots/components/screenshot-fields";
import { GalleryTile } from "@/features/screenshots/components/shots-gallery";
import type { ScreenshotPreview } from "@/features/screenshots/screenshot-types";
import { TextField } from "@/features/profile/studio/studio-controls";
import type { SaveRef } from "@/components/shared/rich-text/notices";
import { dialectLimit } from "@/shared/text/markdown/dialects";

/**
 * Shot and clip descriptions in phase 3 of the rich text rollout
 * (docs/architecture/rich-text.md): written in the compact field (caption
 * dialect) in the upload tray and the edit dialog, sent as the editor
 * checked them, drawn by `RichText` on the item's page and under every
 * tile, and said as plain words wherever Markdown cannot be drawn (a
 * picture's `alt`, a label, the share card, the page's description, a
 * draft's title).
 */

await loadRichText();

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");
const html = (node: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(node).replace(/<!-- -->/g, "");

test("a description is the compact field in the caption dialect, counted as the database counts it", () => {
  assert.equal(SHOT_DESCRIPTION_MAX, dialectLimit("caption", "shot"));
  assert.equal(SHOT_DESCRIPTION_MAX, 2200);
  const field = (value: string) =>
    html(
      createElement(ShotDescriptionField, {
        id: "shot-words",
        label: "Descrição",
        value,
        placeholder: "O que estava acontecendo nesse momento?",
        lang: "pt-BR",
        onChange() {},
      }),
    );
  const empty = field("");
  assert.match(empty, /^<div data-compact-field=""/);
  assert.match(empty, /<label [^>]*for="shot-words"[^>]*>Descrição<\/label>/);
  assert.match(empty, /<textarea [^>]*id="shot-words"/);
  assert.match(empty, /aria-label="Inserir emoji"/);
  // An emoji is one code point, as `screenshots_description_check` counts
  // it: 1500 of them are 1500 of 2200, not 3000 (the textarea counted
  // UTF-16 units and stopped at 1100 emoji).
  assert.match(field("🎮".repeat(1500)), />1500\/2200</);
  assert.match(field("  um chefe  "), />8\/2200</);
});

test("what a description field sends is its editor's checked save, or the text typed before the editor came", () => {
  const save: SaveRef = { current: null };
  assert.deepEqual(checkedDescription(save, "como digitado"), {
    ok: true,
    text: "como digitado",
  });
  assert.deepEqual(checkedDescription(undefined, "sem campo"), {
    ok: true,
    text: "sem campo",
  });
  save.current = () => ({ ok: true, text: "**O chefe** cai" });
  assert.deepEqual(checkedDescription(save, "O chefe cai"), {
    ok: true,
    text: "**O chefe** cai",
  });
  // A refusal goes back as it is: the form sends nothing. The compact
  // field never gives one, but the result type is the full editor's too.
  save.current = () => ({ ok: false, text: "x", blocks: ["paragraph"] });
  assert.equal(checkedDescription(save, "x").ok, false);
});

test("a draft's title is never Markdown: its words when they read the same, otherwise the game", () => {
  assert.equal(shotDraftTitle("O chefe cai", "Celeste"), "O chefe cai");
  assert.equal(
    shotDraftTitle("  linha um\n\nlinha dois ", "C"),
    "linha um linha dois",
  );
  assert.equal(shotDraftTitle("", "Celeste"), "Celeste");
  assert.equal(shotDraftTitle(" \n ", "Celeste"), "Celeste");
  for (const marked of [
    "**O chefe** cai",
    "_quase_ lá",
    "o `código`",
    "um \\* solto",
    "- um\n- dois",
    "texto\n1. primeiro",
    "~~~\ncódigo\n~~~",
    "AT&amp;T",
  ])
    assert.equal(shotDraftTitle(marked, "Celeste"), "Celeste", marked);
  // Eighty code points, an emoji never cut in half.
  const long = "🎮".repeat(100);
  assert.equal(Array.from(shotDraftTitle(long, "C")).length, 80);
  assert.equal(shotDraftTitle(long, "C"), "🎮".repeat(80));
  // A mention reads the same as plain words.
  assert.equal(shotDraftTitle("com @ana", "C"), "com @ana");
});

function tile(extra: Partial<ScreenshotPreview>) {
  const shot: ScreenshotPreview = {
    id: "1",
    public_id: "ShotOne123",
    igdb_id: 1,
    game_slug: "hollow-knight",
    // A local path: next/image refuses remote hosts outside a Next build.
    image_url: "/test/shot.avif",
    thumbnail_url: null,
    thumbnail_width: null,
    thumbnail_height: null,
    description: null,
    contains_spoilers: false,
    sensitive: false,
    width: 1920,
    height: 1080,
    created_at: "2026-10-19T00:00:00.000Z",
    ...extra,
  };
  return html(
    createElement(
      StaffProvider,
      { signedIn: false, viewerId: null } as Parameters<
        typeof StaffProvider
      >[0],
      createElement(GalleryTile, {
        shot,
        name: "Hollow Knight",
        lang: "pt-BR",
        removal: null,
        like: { like_count: 0, liked_by_viewer: false },
        comments: 0,
        revealed: false,
        gone: false,
        paused: false,
        onOpen() {},
        onReveal() {},
        onGone() {},
      }),
    ),
  );
}

test("a Galeria tile draws its words' Markdown and names its picture by their plain words", () => {
  const drawn = tile({
    description: "**O chefe** cai\n\n- e levanta",
    description_text: "O chefe cai e levanta",
  });
  assert.match(
    drawn,
    /<div data-rich-text="" class="[^"]*\bline-clamp-2\b[^"]*"><p><strong>O chefe<\/strong> cai<\/p>/,
  );
  assert.match(drawn, /<li>e levanta<\/li>/);
  // In the two lines, blocks follow each other with no blank line and a
  // list is no grid, so the clamp can cut it.
  const [, words] = /<div data-rich-text="" class="([^"]*)"/.exec(drawn) ?? [];
  const classes = words.replace(/&amp;/g, "&").replace(/&gt;/g, ">").split(" ");
  for (const flow of [
    "[&>:not(br):not(:first-child)]:mt-0",
    "[&>br]:hidden",
    "[&_ul]:block",
    "[&_ol]:block",
  ])
    assert.ok(classes.includes(flow), flow);
  assert.ok(!classes.includes("[&>:not(br):not(:first-child)]:mt-[1lh]"));
  assert.ok(!classes.includes("[&_ul]:grid"));
  assert.match(drawn, /<img [^>]*alt="O chefe cai e levanta"/);
  assert.doesNotMatch(drawn, /\*\*/);
  // An answer without the plain words (a replica on the build before):
  // the game names the picture, never the Markdown.
  const older = tile({ description: "**O chefe** cai" });
  assert.match(older, /<img [^>]*alt="Hollow Knight"/);
  assert.doesNotMatch(older, /alt="[^"]*\*\*/);
  // A spoiler's words are the spoiler: not under the tile, not in its alt.
  const spoiler = tile({
    description: "**O chefe** cai",
    description_text: "O chefe cai",
    contains_spoilers: true,
  });
  assert.doesNotMatch(spoiler, /O chefe/);
});

test("the upload runner sends the checked text the dialog collected, and a retry sends it again", async () => {
  // The runner's request, recorded rather than sent; each one fails at
  // once, as a dropped connection does, so the item can be retried.
  const sent: FormData[] = [];
  class RecordingRequest {
    upload: Record<string, unknown> = {};
    responseType = "";
    status = 0;
    responseText = "";
    onerror: (() => void) | null = null;
    open() {}
    setRequestHeader() {}
    getResponseHeader() {
      return null;
    }
    abort() {}
    send(body: FormData) {
      sent.push(body);
      queueMicrotask(() => this.onerror?.());
    }
  }
  (globalThis as { XMLHttpRequest?: unknown }).XMLHttpRequest =
    RecordingRequest;
  const { newGalleryItem } =
    await import("@/features/screenshots/components/gallery-upload-model.ts");
  const {
    attachGalleryBatch,
    editGalleryBatch,
    getGalleryQueue,
    retryGalleryItem,
  } = await import("@/features/screenshots/upload/upload-queue.ts");
  const { findQueued } =
    await import("@/features/screenshots/upload/upload-queue-model.ts");
  const { publishGalleryItems } =
    await import("@/features/screenshots/upload/upload-runner.ts");

  // A draft's picture, already stored: the item goes without preparing a
  // file, which this process cannot decode.
  const item = {
    ...newGalleryItem(
      new File([new Uint8Array(8)], "boss.png", { type: "image/png" }),
      "shot",
      "blob:boss",
    ),
    file: null,
  };
  attachGalleryBatch({
    id: "words",
    game: { id: 7, slug: "e2e-game-1", name: "Game" },
    viewer: null,
    items: [item],
  });
  // What the card held as typed, before the editor's checked save.
  editGalleryBatch("words", {
    type: "edit",
    key: item.key,
    edit: { description: "O chefe cai" },
  });
  publishGalleryItems(
    "words",
    {
      [item.key]: {
        visibility: "PUBLIC",
        commentsScope: "EVERYONE",
        draft: { publicId: "Draft12345", imageInDraft: true },
      },
    },
    { [item.key]: "**O chefe** cai" },
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0].get("description"), "**O chefe** cai");
  // The item holds it, so the tray's retry sends the same words.
  const phase = () =>
    findQueued(getGalleryQueue(), item.key)?.item.status.phase;
  for (let tries = 0; phase() !== "failed" && tries < 100; tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(phase(), "failed");
  assert.equal(
    findQueued(getGalleryQueue(), item.key)?.item.description,
    "**O chefe** cai",
  );
  retryGalleryItem(item.key);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].get("description"), "**O chefe** cai");
});

test("the upload dialog collects every card's checked text before anything goes", async () => {
  const form = await read(
    "src/features/screenshots/components/screenshot-studio-form.tsx",
  );
  // Every field is asked before anything goes; a refusal (which the
  // compact field never gives, but the result type allows) sends nothing.
  assert.match(
    form,
    /const checked = checkedDescription\(\s*saves\.current\.get\(item\.key\),\s*item\.description,?\s*\);/,
  );
  assert.match(form, /return refused \? null : texts;/);
  assert.match(
    form,
    /const descriptions = checkedDescriptions\(going\);\s*if \(!descriptions\) return;/,
  );
  assert.match(form, /publishGalleryItems\(batchId, sends, descriptions\);/);
  // A draft saves the checked text too, titled without Markdown.
  assert.match(
    form,
    /const description = checkedDescriptions\(\[item\]\)\?\.\[item\.key\];\s*if \(description === undefined\) return;/,
  );
  assert.match(form, /shotDraftTitle\(description, game\.name\)/);
  assert.doesNotMatch(form, /item\.description\.trim\(\)\.slice\(0, 80\)/);
  assert.match(form, /saves=\{saves\}/);
  // Each card puts its field's save there under its key.
  const card = await read(
    "src/features/screenshots/components/gallery-upload-item.tsx",
  );
  assert.match(card, /registry\.set\(item\.key, save\);/);
  assert.match(card, /<ShotDescriptionField[\s\S]*?saveRef=\{save\}/);
});

test("where Markdown cannot be drawn, the words are the server's plain reading", async () => {
  // The page's description and the share card: read before the cut.
  const post = await read(
    "src/features/screenshots/components/screenshot-post.tsx",
  );
  assert.match(
    post,
    /shot\.description_text \?\? markdownPlainText\(shot\.description, "caption"\)/,
  );
  // Cut by code points, so an emoji at the cut is never split in two.
  assert.match(
    post,
    /Array\.from\(descriptionWords\(data\)\)\.slice\(0, 160\)\.join\(""\)/,
  );
  assert.doesNotMatch(post, /descriptionWords\(data\)\.slice\(/);
  assert.doesNotMatch(post, /data\.description\?\.slice/);
  const card = await read("src/server/seo/og-screenshot-card.tsx");
  assert.match(
    card,
    /clamp\(markdownPlainText\(shot\.description, "caption"\), 140\)/,
  );
  assert.doesNotMatch(card, /clamp\(shot\.description/);
  // In the browser, the plain words the API answers beside the Markdown.
  const gallery = await read(
    "src/features/screenshots/components/shots-gallery.tsx",
  );
  assert.match(
    gallery,
    /alt=\{\(!covered && shot\.description_text\) \|\| name\}/,
  );
  assert.match(
    gallery,
    /alt: \(!shot\.contains_spoilers && shot\.description_text\) \|\| name/,
  );
  const home = await read(
    "src/features/home/components/community-highlights.tsx",
  );
  assert.match(home, /shot\.contentText \|\| shot\.game\?\.name/);
  assert.match(home, /<RichText\s+text=\{shot\.content\}\s+dialect="caption"/);
  const library = await read(
    "src/features/profile/studio/studio-media-library.tsx",
  );
  assert.match(
    library,
    /\(!shot\.contains_spoilers && shot\.description_text\) \|\|/,
  );
  // None of these reads a description itself where Markdown is not drawn.
  for (const [file, source] of [
    ["shots-gallery", gallery],
    ["community-highlights", home],
    ["studio-media-library", library],
  ])
    assert.doesNotMatch(
      source,
      /(?:alt|aria-label)[=:]\s*\{?\(?[^}\n]*\.(?:description|content)\b(?!_text|Text)/,
      file,
    );
});

test("a grid read in the browser waits for the words' renderer with its placeholder", async () => {
  const gallery = await read(
    "src/features/screenshots/components/shots-gallery.tsx",
  );
  assert.match(
    gallery,
    /\(texts === "loading" &&\s*shown\.some\([\s\S]*?\)\)\s*\)\s*return <ShotsBodySkeleton \/>;/,
  );
  const home = await read(
    "src/features/home/components/community-highlights.tsx",
  );
  assert.match(
    home,
    /const shotsWaiting =\s*gallery\.loading \|\|\s*\(texts === "loading" &&/,
  );
});

test("the Studio's one-line texts have the emoji button, named by their label", () => {
  const field = html(
    createElement(TextField, {
      label: "Título",
      value: "Meus jogos",
      maxLength: 60,
      lang: "pt-BR",
      onChange() {},
    }),
  );
  const [, id] = /<label for="([^"]+)"[^>]*>Título<\/label>/.exec(field) ?? [];
  assert.ok(id, field);
  assert.match(field, /data-compact-field=""/);
  assert.match(
    field,
    new RegExp(`<input [^>]*id="${id.replace(/[^\w-]/g, "\\$&")}"`),
  );
  assert.match(field, /maxLength="60"/);
  assert.match(field, /aria-label="Inserir emoji"/);
  assert.match(field, />10\/60</);
});
