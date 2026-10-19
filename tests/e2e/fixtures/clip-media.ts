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
 * a file that is gone.
 */
const CLIP_KEY =
  /\/clips\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(webm|mp4|avif|webp)(?:\?.*)?$/i;

const FILES = {
  webm: ["media-native/fixtures/vp9-opus.webm", "video/webm"],
  mp4: ["media-native/fixtures/h264-aac.mp4", "video/mp4"],
  avif: ["tests/e2e/fixtures/clip-poster.avif", "image/avif"],
  webp: ["tests/e2e/fixtures/clip-thumbnail.webp", "image/webp"],
} as const;

export async function serveClipMedia(
  page: Page,
  { missing = [] }: { missing?: (keyof typeof FILES)[] } = {},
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
    const [file, contentType] = FILES[extension];
    let body = bodies.get(file);
    if (!body) {
      body = await readFile(path.join(process.cwd(), file));
      bodies.set(file, body);
    }
    await route.fulfill({
      status: 200,
      contentType,
      // The whole file, even for a range: Chromium plays a 200 answer to a
      // range request, and a few kilobytes need no seeking.
      headers: { "cache-control": "no-store" },
      body,
    });
  });
  return asked;
}
