import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ClipFailed,
  clipContainer,
  clipFailure,
} from "@/features/media/components/media-lightbox";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A clip whose video cannot be played, on its page and in the viewer. The
 * page only heard the player's error event, which React does not replay when
 * it fired before the page hydrated, so a shared link to a clip whose file
 * is gone opened on the browser's dead player; the viewer had no error state
 * at all. Both now say what the clip page says, from one classification.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

const html = (why: "gone" | "unplayable", lang: UiLang) =>
  renderToStaticMarkup(createElement(ClipFailed, { why, lang })).replace(
    /<!-- -->/g,
    "",
  );

test("a missing file is gone, and a format this browser lacks is unplayable", () => {
  const plays = { canPlayType: () => "probably" as const };
  const lacks = { canPlayType: () => "" as const };
  assert.equal(clipFailure(plays, "webm"), "gone");
  assert.equal(clipFailure(lacks, "webm"), "unplayable");
  assert.equal(clipFailure(lacks, "mp4"), "unplayable");
  // Without a format to ask about, a failure is the file's.
  assert.equal(clipFailure(lacks, null), "gone");
  assert.equal(clipFailure(lacks, undefined), "gone");
  // The question is the clip's own codec, not the container alone.
  const asked: string[] = [];
  clipFailure(
    {
      canPlayType: (type: string) => {
        asked.push(type);
        return "";
      },
    },
    "webm",
  );
  assert.deepEqual(asked, ['video/webm; codecs="vp9"']);
});

test("the viewer reads a clip's format from its file's address", () => {
  assert.equal(
    clipContainer("https://media.uloggd.com/clips/a/b.webm"),
    "webm",
  );
  assert.equal(clipContainer("https://media.uloggd.com/clips/a/b.MP4"), "mp4");
  assert.equal(clipContainer("/clips/a/b.webm?v=2"), "webm");
  assert.equal(clipContainer("https://media.uloggd.com/clips/a/b.avif"), null);
  assert.equal(clipContainer(""), null);
});

test("a clip that cannot play says why, in every language", () => {
  assert.match(html("gone", "pt-BR"), /Este clip não está mais disponível\./);
  assert.match(html("gone", "en"), /This clip is no longer available\./);
  assert.match(html("gone", "es"), /Este clip ya no está disponible\./);
  assert.match(
    html("unplayable", "pt-BR"),
    /Este navegador não consegue tocar este clip\./,
  );
  assert.match(
    html("unplayable", "en"),
    /This browser cannot play this clip\./,
  );
  assert.match(
    html("unplayable", "es"),
    /Este navegador no puede reproducir este clip\./,
  );
  // The clip page's mark on a gone clip; over the whole of its frame.
  assert.match(html("gone", "pt-BR"), /lucide-video-off/);
  assert.doesNotMatch(html("unplayable", "pt-BR"), /<svg/);
  assert.match(
    html("gone", "pt-BR"),
    /^<div class="absolute inset-0 grid place-content-center[^"]*text-muted" data-clip-failed="gone">/,
  );
});

test("the clip's page asks its player how it went once it is live", async () => {
  const player = await read(
    "src/features/screenshots/components/clip-player.tsx",
  );
  // The player the server drew may have failed before React listened.
  assert.match(
    player,
    /useEffect\(\(\) => \{\s*const video = player\.current;\s*if \(\s*video &&\s*\(video\.error \|\| video\.networkState === video\.NETWORK_NO_SOURCE\)\s*\)\s*setFailed\(clipFailure\(video, container\)\);\s*\}, \[container\]\);/,
  );
  // And a failure heard later takes the same turn.
  assert.match(
    player,
    /onError=\{\(event\) =>\s*setFailed\(clipFailure\(event\.currentTarget, container\)\)\s*\}/,
  );
  assert.match(player, /<ClipFailed why="unplayable" lang=\{lang\} \/>/);
});

test("the viewer's clip says it is gone instead of opening a dead player", async () => {
  const lightbox = await read(
    "src/features/media/components/media-lightbox.tsx",
  );
  assert.match(
    lightbox,
    /\{clipFailed \? \(\s*<ClipFailed why=\{clipFailed\} lang=\{lang\} \/>\s*\) : \(\s*<video/,
  );
  const video = /<video[\s\S]*?\/>/.exec(lightbox)?.[0] ?? "";
  assert.match(
    video,
    /onError=\{\(event\) =>\s*setFailedClip\(\{\s*id: current\.id,\s*why: clipFailure\(\s*event\.currentTarget,\s*clipContainer\(current\.videoUrl \?\? ""\),?\s*\),\s*\}\)\s*\}/,
  );
  // Only the clip that failed, by its id: the next one in the set plays.
  assert.match(
    lightbox,
    /const clipFailed =\s*current\?\.videoUrl && failedClip\?\.id === current\.id \? failedClip\.why : null;/,
  );
});
