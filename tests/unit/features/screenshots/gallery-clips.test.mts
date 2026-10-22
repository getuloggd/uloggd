import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isClip, screenshotPath } from "@/features/screenshots/screenshot-kind";
import {
  ClipDuration,
  ClipPlayMark,
  clipDurationText,
} from "@/components/shared/clip-marks";

/**
 * The Galeria's two kinds, as every page reads them. A replica on the build
 * before clips answers without `kind` while the replicas are replaced one at
 * a time, so a missing kind has to read as a shot everywhere, and a clip's
 * marks must never draw a length that is not one.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

test("a missing kind is a shot, and each kind has its own address", () => {
  assert.equal(isClip({ kind: "clip" }), true);
  assert.equal(isClip({ kind: "shot" }), false);
  assert.equal(isClip({}), false);
  assert.equal(isClip({ kind: null }), false);
  assert.equal(
    screenshotPath("pt-BR", { public_id: "Clip234567", kind: "clip" }),
    "/pt-BR/clip/Clip234567",
  );
  assert.equal(
    screenshotPath("en", { public_id: "Shot234567", kind: "shot" }),
    "/en/shot/Shot234567",
  );
  assert.equal(
    screenshotPath("es", { public_id: "Shot234567" }),
    "/es/shot/Shot234567",
  );
});

test("a clip's length reads as a player writes it", () => {
  assert.equal(clipDurationText(7_000), "0:07");
  assert.equal(clipDurationText(42_400), "0:42");
  assert.equal(clipDurationText(59_600), "1:00");
  assert.equal(clipDurationText(60_000), "1:00");
  // Never "0:00" for a clip that has a length.
  assert.equal(clipDurationText(300), "0:01");
  for (const missing of [null, undefined, 0, -5, Number.NaN])
    assert.equal(clipDurationText(missing), "");
});

test("the marks over a poster say it is a clip, and for how long", () => {
  const mark = renderToStaticMarkup(createElement(ClipPlayMark));
  assert.match(mark, /^<span aria-hidden="true" data-clip-mark="true"/);
  assert.match(
    mark,
    /rounded-full bg-black\/65 text-white ring-1 ring-white\/25/,
  );
  const length = (lang: "pt-BR" | "en" | "es") =>
    renderToStaticMarkup(createElement(ClipDuration, { ms: 42_000, lang }));
  assert.match(length("pt-BR"), /<span class="sr-only">Duração <\/span>0:42/);
  assert.match(length("en"), /Duration <\/span>0:42/);
  assert.match(length("es"), /Duración <\/span>0:42/);
  // No pill at all without a length, rather than one saying nothing.
  assert.equal(
    renderToStaticMarkup(
      createElement(ClipDuration, { ms: null, lang: "pt-BR" }),
    ),
    "",
  );
});

test("a clip previews only under a pointer that hovers, and loads nothing before", async () => {
  const source = await read(
    "src/features/screenshots/components/clip-preview.tsx",
  );
  // A mouse or a trackpad, and no ask for less motion, either way.
  assert.match(source, /"\(hover: hover\) and \(pointer: fine\)"/);
  assert.match(source, /useStill\(\)/);
  assert.match(source, /return hovers && !still;/);
  // Listened for on the frame (the link or the button that opens the clip):
  // a mouse or a pen, never a finger, and the keyboard's visible focus.
  assert.match(source, /closest<HTMLElement>\("a, button"\)/);
  assert.match(
    source,
    /if \(event\.pointerType !== "touch"\) setPointed\(true\);/,
  );
  assert.match(source, /if \(frame\.matches\(":focus-visible"\)\) setPointed/);
  assert.doesNotMatch(source, /autoPlay/);
  // A published clip: no source until it starts, and it is emptied again
  // when it stops. (The upload tray's `LocalClipPreview` keeps its blob's
  // address: the file is already on the computer, and is its own poster.)
  const preview =
    /export function ClipPreview\([\s\S]*?\n\}\r?\n/.exec(source)?.[0] ?? "";
  assert.match(preview, /const active = pointed && !paused;/);
  assert.match(preview, /preload="none"/);
  assert.doesNotMatch(preview, /<video[^>]*\ssrc=/);
  assert.match(
    preview,
    /node\.removeAttribute\("src"\);\s*[\s\S]*?node\.load\(\);/,
  );
  assert.match(preview, /\bmuted\b/);
  // Every poster of a clip previews through one piece, only for a reader
  // who gets previews, its play mark stepping aside while it plays.
  const poster =
    /export function ClipHoverPreview\([\s\S]*?\n\}\r?\n/.exec(source)?.[0] ??
    "";
  assert.match(poster, /const previews = useClipPreviews\(\);/);
  assert.match(poster, /preview && playing && "opacity-0"/);

  const gallery = await read(
    "src/features/screenshots/components/shots-gallery.tsx",
  );
  // Never under a veil, never behind the viewer.
  assert.match(
    gallery,
    /\{veiled \? \(\s*<SpoilerVeil[^>]*\/>\s*\) : \(\s*clip && <ClipHoverPreview src=\{videoUrl\} paused=\{paused\} \/>\s*\)\}/,
  );
  assert.match(gallery, /paused=\{open !== null\}/);
  // The tabs come from the address, Shots first, and each says its count
  // only when the answer has one.
  assert.match(
    gallery,
    /const kind: GalleryKind = params\.get\("kind"\) === "clips" \? "clips" : "shots";/,
  );
  assert.match(gallery, /typeof count === "number" && \(/);
  // The viewer walks the grid in its order and skips what is still covered.
  assert.match(
    gallery,
    /\(!\(shot\.contains_spoilers \|\| shot\.sensitive\) \|\| revealed\.has\(shot\.id\)\)/,
  );
});

test("the viewer plays a clip in the site's player, and stops it", async () => {
  const lightbox = await read(
    "src/features/media/components/media-lightbox.tsx",
  );
  const video = /<VideoPlayer\s[\s\S]*?\/>/.exec(lightbox)?.[0] ?? "";
  assert.match(video, /key=\{current\.id\}/);
  assert.match(video, /poster=\{current\.url\}/);
  assert.match(video, /durationMs=\{current\.durationMs\}/);
  assert.match(video, /audio=\{current\.audio\}/);
  // The player itself never autoplays, plays inline and reads only the
  // metadata until it is played.
  const player = await read(
    "src/components/shared/video-player/video-player.tsx",
  );
  const element = /<video\s[\s\S]*?\/>/.exec(player)?.[0] ?? "";
  assert.match(element, /\bplaysInline\b/);
  assert.match(element, /preload="metadata"/);
  assert.doesNotMatch(element, /autoPlay|\bloop\b|\bcontrols\b/);
  // No zoom or pan on a video, and the arrows are the player's while it has
  // the keyboard.
  assert.match(
    lightbox,
    /const picture = current && !current\.youtubeId && !current\.videoUrl;/,
  );
  assert.match(
    lightbox,
    /if \(\s*event\.target instanceof Element &&\s*event\.target\.closest\("\[data-video-player\]"\)\s*\)\s*return;\s*if \(event\.key === "ArrowLeft"\) move\(-1\);/,
  );
  // Paused when the viewer moves on and when it closes.
  assert.equal(lightbox.match(/player\.current\?\.pause\(\);/g)?.length, 4);
});
