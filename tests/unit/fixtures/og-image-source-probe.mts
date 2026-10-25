// Spawned by tests/unit/server/seo/og-image-source.test.mts with
// --conditions=react-server, since the picture loader is server-only.
// Prints one JSON line of what it observed.
import sharp from "sharp";
import {
  coverStrip,
  igdbImageSize,
  renderableImage,
} from "../../../src/server/seo/og-image-source.ts";
import { inCardScope } from "../../../src/server/seo/og-scope.ts";

const jpeg = await sharp({
  create: { width: 90, height: 128, channels: 3, background: "#5865f2" },
})
  .jpeg()
  .toBuffer();
const webp = await sharp({
  create: { width: 512, height: 512, channels: 3, background: "#d3b55b" },
})
  .webp()
  .toBuffer();

const seen: { url: string; cache?: string; signal: boolean }[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  seen.push({ url, cache: init?.cache, signal: Boolean(init?.signal) });
  if (url.includes("/fail-503")) return new Response("busy", { status: 503 });
  if (url.includes("/gone-404")) return new Response("gone", { status: 404 });
  if (url.includes("/throws")) throw new Error("connect ETIMEDOUT");
  // A host answering 200 with something that is not a picture.
  if (url.includes("/corrupt"))
    return new Response("<html>not a picture</html>".repeat(64));
  if (url.includes(".webp")) return new Response(new Uint8Array(webp));
  return new Response(new Uint8Array(jpeg));
}) as typeof fetch;

async function scoped<T>(work: () => Promise<T>) {
  return inCardScope(async (state) => ({
    value: await work(),
    degraded: state.degraded,
  }));
}

const small = await scoped(() =>
  renderableImage(
    "https://images.igdb.com/igdb/image/upload/t_cover_big/a.jpg",
  ),
);
const converted = await scoped(() =>
  renderableImage("https://media.example/avatars/x.webp", {
    width: 96,
    height: 96,
  }),
);
const busy = await scoped(() =>
  renderableImage("https://media.example/fail-503.jpg"),
);
const gone = await scoped(() =>
  renderableImage("https://media.example/gone-404.jpg"),
);
const thrown = await scoped(() =>
  renderableImage("https://media.example/throws.jpg"),
);
const none = await scoped(() => renderableImage(null));
const strip = await scoped(() =>
  coverStrip([
    "https://images.igdb.com/igdb/image/upload/t_cover_big/one.jpg",
    "https://media.example/throws.jpg",
    null,
  ]),
);
const corrupt = await scoped(() =>
  renderableImage("https://media.example/corrupt.jpg"),
);
const corruptStrip = await scoped(() =>
  coverStrip([
    "https://images.igdb.com/igdb/image/upload/t_cover_big/two.jpg",
    "https://media.example/corrupt.jpg",
  ]),
);
const stripMeta = strip.value
  ? await sharp(
      Buffer.from(strip.value.image.split(",")[1], "base64"),
    ).metadata()
  : null;
const convertedMeta = converted.value
  ? await sharp(Buffer.from(converted.value.split(",")[1], "base64")).metadata()
  : null;

console.log(
  JSON.stringify({
    small: {
      prefix: small.value?.slice(0, 23),
      asIs: small.value?.endsWith(jpeg.toString("base64")),
      degraded: small.degraded,
    },
    converted: {
      width: convertedMeta?.width,
      height: convertedMeta?.height,
      degraded: converted.degraded,
    },
    busy: busy,
    gone: gone,
    thrown: thrown,
    none: none,
    corrupt: corrupt,
    corruptStrip: {
      width: corruptStrip.value?.width,
      degraded: corruptStrip.degraded,
    },
    strip: {
      width: strip.value?.width,
      pixels: stripMeta?.width,
      height: stripMeta?.height,
      alpha: stripMeta?.hasAlpha,
      degraded: strip.degraded,
    },
    stripAsked: seen
      .filter((call) => call.url.includes("one.jpg"))
      .map((call) => call.url),
    allNoStore: seen.every((call) => call.cache === "no-store" && call.signal),
    resized: igdbImageSize(
      "https://images.igdb.com/igdb/image/upload/t_cover_big/co1.jpg",
      "t_cover_small",
    ),
    untouched: igdbImageSize(
      "https://media.uloggd.com/avatars/a.webp",
      "t_cover_small",
    ),
  }),
);
