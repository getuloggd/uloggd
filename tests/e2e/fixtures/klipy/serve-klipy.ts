import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * KLIPY for the GIF specs, answered from the fixtures beside this file:
 * specs never reach KLIPY. Every `https://api.klipy.com/**` call gets the
 * trending, search or categories answer (`*.json`), or an empty 200 for
 * the share event; every `https://static*.klipy.com/**` file gets the tiny
 * WebP, JPG or MP4 by its extension (the MP4 is the media pipeline's own
 * fixture clip, `media-native/fixtures/h264-aac.mp4`). `refuse` answers
 * every API call 429, as the test key does past its hundred calls an hour.
 *
 * Returns what the page asked for, in order: the API calls with their
 * query and referrer, the share events with their body, and the media by
 * extension, so a spec can say what reached KLIPY and what a GIF loaded.
 */
const HERE = "tests/e2e/fixtures/klipy";

const API =
  /^https:\/\/api\.klipy\.com\/api\/v1\/([^/?]+)\/gifs\/(trending|search|categories|share\/([A-Za-z0-9_-]+))(?:\?|$)/;

const MEDIA = {
  webp: [`${HERE}/preview.webp`, "image/webp"],
  jpg: [`${HERE}/still.jpg`, "image/jpeg"],
  gif: [`${HERE}/preview.webp`, "image/webp"],
  mp4: ["media-native/fixtures/h264-aac.mp4", "video/mp4"],
} as const;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "*",
};

export type KlipyCall = {
  kind: "trending" | "search" | "categories" | "share";
  key: string;
  params: Record<string, string>;
  /** A share event's JSON body. */
  body?: Record<string, unknown>;
  slug?: string;
  /** The `Referer` the call carried, which should be none. */
  referer?: string;
};

export async function serveKlipy(
  page: Page,
  { refuse = false }: { refuse?: boolean } = {},
) {
  const calls: KlipyCall[] = [];
  const media: string[] = [];
  const read = (file: string) => readFile(path.join(process.cwd(), file));

  await page.route("https://api.klipy.com/**", async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 204, headers: CORS });
    const found = API.exec(request.url());
    if (!found) return route.fulfill({ status: 404, headers: CORS });
    const kind = (
      found[2].startsWith("share/") ? "share" : found[2]
    ) as KlipyCall["kind"];
    const params = Object.fromEntries(new URL(request.url()).searchParams);
    const { referer } = await request.allHeaders();
    calls.push({
      kind,
      key: decodeURIComponent(found[1]),
      params,
      slug: found[3],
      referer,
      body:
        kind === "share"
          ? (request.postDataJSON() as Record<string, unknown>)
          : undefined,
    });
    if (refuse)
      return route.fulfill({
        status: 429,
        headers: CORS,
        contentType: "application/json",
        body: JSON.stringify({ result: false }),
      });
    if (kind === "share")
      return route.fulfill({
        status: 200,
        headers: CORS,
        contentType: "application/json",
        body: JSON.stringify({ result: true }),
      });
    return route.fulfill({
      status: 200,
      headers: CORS,
      contentType: "application/json",
      body: await read(`${HERE}/${kind}.json`),
    });
  });

  await page.route("https://static*.klipy.com/**", async (route) => {
    const extension = new URL(route.request().url()).pathname
      .split(".")
      .pop()
      ?.toLowerCase() as keyof typeof MEDIA | undefined;
    const file = extension && MEDIA[extension];
    if (!file) return route.fulfill({ status: 404 });
    media.push(extension);
    return route.fulfill({
      status: 200,
      contentType: file[1],
      headers: { "cache-control": "no-store" },
      body: await read(file[0]),
    });
  });

  return { calls, media };
}
