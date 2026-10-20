import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The files behind the keys `giveClip` writes, answered from the fixtures,
 * since the test environment has no Blob to upload them to: any
 * `clips/<owner>/<uuid>.<extension>` the page asks for, on whatever origin
 * the media base names, gets the tiny fixture clip (VP9 and Opus in WebM, or
 * H.264 and AAC in MP4), its AVIF poster or its WebP thumbnail.
 *
 * Returns what was asked for, by extension, so a spec can say what a page
 * loaded before anybody pressed play (the poster, never the video).
 * `missing` answers 404 for those extensions instead, as storage does for
 * a file that is gone. `webm` answers another of the fixture WebMs: the
 * player's specs need one without sound (`vp9-silent`, three seconds) and
 * one that plays long enough for its controls to go (`long-70s`, seventy
 * seconds, silent too).
 */
const CLIP_KEY =
  /\/clips\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webm|mp4|avif|webp)(?:\?.*)?$/i;

const FILES = {
  webm: ["media-native/fixtures/vp9-opus.webm", "video/webm"],
  mp4: ["media-native/fixtures/h264-aac.mp4", "video/mp4"],
  avif: ["tests/e2e/fixtures/clip-poster.avif", "image/avif"],
  webp: ["tests/e2e/fixtures/clip-thumbnail.webp", "image/webp"],
} as const;

const WEBMS = {
  "vp9-opus": "media-native/fixtures/vp9-opus.webm",
  "vp9-silent": "media-native/fixtures/vp9-silent.webm",
  "long-70s": "media-native/fixtures/long-70s.webm",
} as const;

export async function serveClipMedia(
  page: Page,
  {
    missing = [],
    webm = "vp9-opus",
  }: { missing?: (keyof typeof FILES)[]; webm?: keyof typeof WEBMS } = {},
) {
  const asked: string[] = [];
  const bodies = new Map<string, Buffer>();
  await page.route(CLIP_KEY, async (route) => {
    const extension = CLIP_KEY.exec(
      route.request().url(),
    )![1].toLowerCase() as keyof typeof FILES;
    asked.push(extension);
    if (missing.includes(extension))
      return route.fulfill({
        status: 404,
        headers: { "cache-control": "no-store" },
        body: "",
      });
    const [listed, contentType] = FILES[extension];
    const file = extension === "webm" ? WEBMS[webm] : listed;
    let body = bodies.get(file);
    if (!body) {
      body = await readFile(path.join(process.cwd(), file));
      bodies.set(file, body);
    }
    // A range is answered as storage answers it, with the part asked for:
    // Chromium plays a whole-file 200 too, but cannot seek in it, and the
    // player's specs move through a clip by its bar, its keys and a double
    // tap.
    const range = /^bytes=(\d+)-(\d*)$/.exec(
      route.request().headers()["range"] ?? "",
    );
    if (range && Number(range[1]) < body.length) {
      const start = Number(range[1]);
      const end = Math.min(
        range[2] ? Number(range[2]) : body.length - 1,
        body.length - 1,
      );
      return route.fulfill({
        status: 206,
        contentType,
        headers: {
          "cache-control": "no-store",
          "accept-ranges": "bytes",
          "content-range": `bytes ${start}-${end}/${body.length}`,
        },
        body: body.subarray(start, end + 1),
      });
    }
    await route.fulfill({
      status: 200,
      contentType,
      headers: { "cache-control": "no-store" },
      body,
    });
  });
  return asked;
}
