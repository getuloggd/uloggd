import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getMediaUrl } from "@/features/media/media-url";
import { acquireImageSlot, loadSharp } from "@/server/media/image-processing";
import { markCardDegraded, rethrowNextError } from "./og-scope";

/**
 * Turns an image URL into something the card renderer can actually draw.
 *
 * Satori decodes PNG and JPEG but not AVIF or WebP. New uploads use AVIF/WebP,
 * and legacy storage can serve WebP bytes from an older URL ending in
 * `.jpg`, so the fetched signature rather than the filename decides whether
 * conversion is needed.
 *
 * Embedded as a data URI rather than served from another route, because this
 * keeps the finished card independent from the source CDN. Anything that
 * needs converting, and anything large, is resized first, to the size the
 * card draws it at: a full-size screenshot would be megabytes for pixels
 * nobody sees, held in memory the renderer never gives back.
 *
 * Every failure returns null and the caller draws its fallback (a cover's
 * name on a panel, a person's letter on a disc). A share card is
 * not worth failing a page over, and an image host having a bad minute should
 * not turn into a broken unfurl. A failure that may pass (a timeout, a busy
 * image slot, a 5xx) also marks the card being drawn (og-scope.ts), which is
 * then kept for a minute instead of its kind's hours; a picture that is gone
 * (a 404) or whose bytes cannot be decoded is simply not there, and the card
 * without it is the real card. Next's own errors are not failures: every
 * catch here hands them back to Next first (`rethrowNextError`): a static
 * render's `fetch` with `no-store` throws one, and swallowed here it would be
 * a card without its pictures that Next keeps as the route's answer.
 *
 * Fetched every time it is drawn, never through the Next data cache, which is
 * process memory: the card is what is kept, in Redis, with the picture in it.
 *
 * `sharp` is imported inside the attempt rather than at module scope on
 * purpose. It is a native module with no build for every platform, and a
 * top-level import turns "this machine cannot convert images" into "this route
 * cannot be built at all", which is what happened the first time. Failing to
 * decode a WebP should cost a picture, not a page.
 */
/** Twice the ordinary drawn size, so the card stays sharp on a retina preview. */
const DEFAULT_TARGET = 448;
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;
/**
 * The longest one picture's download may take, and the longest it may wait
 * for the worker's image slot after it. It was 8 s and 2 s, inside a card
 * with no deadline at all; the card now has 3 s in all (share-image-core.ts)
 * and its pictures are fetched side by side.
 */
const IMAGE_TIMEOUT_MS = 1500;
const CARD_IMAGE_WAIT_MS = 1000;
const CARD_IMAGE_QUEUE = 32;
/**
 * Above this, a PNG or JPEG is resized rather than embedded. An IGDB cover is
 * a few dozen kilobytes; a screenshot or a banner is hundreds.
 */
const EMBED_AS_IS_BYTES = 160 * 1024;

type RenderableImageOptions = {
  width?: number;
  height?: number;
  /**
   * Where a picture of another shape is cut: `attention` (the default) for
   * an avatar, which is cut to a circle around whatever is in it; `centre`
   * for a cover, a banner or a screenshot, cut as the site cuts them.
   */
  position?: "attention" | "centre";
  /**
   * `inside` keeps the whole picture within the size (a company's logo,
   * which is never cut); `cover` (the default) fills it.
   */
  fit?: "cover" | "inside";
  /**
   * The colour the picture is drawn over, when nothing behind it shows
   * through (a backdrop under its veil, a cover, a screenshot, a logo on
   * its plate): its transparency is flattened onto it and it is sent as a
   * JPEG. A banner with an alpha channel took 0.7 s to encode as PNG at
   * 470x630, and 0.06 s as JPEG.
   */
  ground?: string;
};

function nativeMime(source: Buffer): "image/png" | "image/jpeg" | null {
  if (
    source.length >= 8 &&
    source[0] === 0x89 &&
    source[1] === 0x50 &&
    source[2] === 0x4e &&
    source[3] === 0x47 &&
    source[4] === 0x0d &&
    source[5] === 0x0a &&
    source[6] === 0x1a &&
    source[7] === 0x0a
  )
    return "image/png";
  if (
    source.length >= 3 &&
    source[0] === 0xff &&
    source[1] === 0xd8 &&
    source[2] === 0xff
  )
    return "image/jpeg";
  return null;
}

/**
 * An IGDB picture at another of IGDB's sizes. Covers are stored as
 * `t_cover_big` (264x374); a card asks for the size it draws (`coverSize`):
 * `t_cover_small` (90x128, a few kilobytes) for a tier list's tiles,
 * `t_cover_big_2x` (528x748) for the one large cover beside a game. Any other
 * address is returned as it is.
 */
export function igdbImageSize(url: string | null | undefined, size: string) {
  if (!url) return url;
  return url.replace(
    /^(https:\/\/images\.igdb\.com\/igdb\/image\/upload\/)t_[a-z0-9_]+\//,
    `$1${size}/`,
  );
}

/** IGDB's cover size for a cover drawn `pixels` wide. */
export function coverSize(pixels: number) {
  return pixels <= 128
    ? "t_cover_small"
    : pixels <= 264
      ? "t_cover_big"
      : "t_cover_big_2x";
}

/** Statuses that say "try again later" rather than "there is nothing here". */
function passing(status: number) {
  return status >= 500 || status === 408 || status === 429;
}

/** A picture's bytes, or null; a failure that may pass marks the card. */
async function download(url: string): Promise<Buffer | null> {
  try {
    const response = await fetch(getMediaUrl(url), {
      cache: "no-store",
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
    if (!response.ok) {
      if (passing(response.status)) markCardDegraded();
      return null;
    }
    const announcedSize = Number(response.headers.get("content-length") ?? 0);
    if (announcedSize > MAX_SOURCE_BYTES) return null;
    const source = Buffer.from(await response.arrayBuffer());
    if (!source.length || source.length > MAX_SOURCE_BYTES) return null;
    return source;
  } catch (reason) {
    rethrowNextError(reason);
    markCardDegraded();
    return null;
  }
}

/**
 * The worker's image slot and sharp, or null. Not getting them says
 * something about this worker at this moment (the slot busy with uploads, or
 * sharp not loading here), not about the picture, so it marks the card to be
 * drawn again in a minute.
 */
async function imageTools() {
  let release: (() => void) | undefined;
  try {
    release = await acquireImageSlot({
      timeoutMs: CARD_IMAGE_WAIT_MS,
      maxQueued: CARD_IMAGE_QUEUE,
    });
    return { sharp: await loadSharp(), release };
  } catch (reason) {
    release?.();
    rethrowNextError(reason);
    markCardDegraded();
    return null;
  }
}

export async function renderableImage(
  url: string | null | undefined,
  options: RenderableImageOptions = {},
): Promise<string | null> {
  if (!url) return null;
  const source = await download(url);
  if (!source) return null;

  // Trust the bytes, never the extension or Content-Type. ImgChest keeps a
  // few older profile URLs ending in `.jpg` while serving RIFF/WebP bytes;
  // Satori sees that WebP only after the request and otherwise leaves an
  // empty avatar ring in the generated card. Real PNG/JPEG assets can be
  // embedded directly and do not need a native image dependency at all.
  const mime = nativeMime(source);
  // Small PNG and JPEG go in as they are: a catalogue cover is a few dozen
  // kilobytes and already about the size it is drawn at.
  //
  // Large ones used to go in as they were too, and that was the expensive
  // mistake. Only WebP was ever resized, because only WebP needed converting,
  // so a 1920x1080 screenshot or a full-width banner reached the renderer at
  // full size to be drawn at 224 points. The renderer decodes in WebAssembly,
  // whose memory grows to fit the largest image it has ever seen and never
  // shrinks: measured, a worker serving screenshot cards went from 117MB to
  // 350MB resident with its live heap flat at 70MB. And the card's data is
  // cached with the image inside it, so each of those megabytes was stored a
  // second time as base64.
  if (mime && source.length <= EMBED_AS_IS_BYTES)
    return `data:${mime};base64,${source.toString("base64")}`;

  const tools = await imageTools();
  if (!tools) return null;
  const { sharp } = tools;
  try {
    const prepared = options.ground
      ? sharp(source).flatten({ background: options.ground })
      : sharp(source);
    const resized = prepared.resize(
      options.width ?? DEFAULT_TARGET,
      options.height ?? DEFAULT_TARGET,
      options.fit === "inside"
        ? { fit: "inside", withoutEnlargement: true }
        : { fit: "cover", position: options.position ?? "attention" },
    );
    // A photograph as JPEG: as PNG the same 448px square is several times
    // the size for no visible difference. Anything that may be transparent,
    // an avatar cut out of its background or a logo, stays PNG.
    const { hasAlpha } = options.ground
      ? { hasAlpha: false }
      : await sharp(source).metadata();
    if (!options.ground && (hasAlpha || mime === "image/png")) {
      const png = await resized
        .png({ quality: 82, compressionLevel: 9 })
        .toBuffer();
      return `data:image/png;base64,${png.toString("base64")}`;
    }
    const jpeg = await resized.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch (reason) {
    rethrowNextError(reason);
    // Bytes sharp cannot read (an error page served as 200, a truncated
    // file) will be just as unreadable in a minute: like a 404, the card
    // without the picture is the real card and keeps its hours.
    return null;
  } finally {
    tools.release();
  }
}

/**
 * A row of covers as one picture, the way a tier list card draws them: each
 * cover cut to the tile, its corners rounded and its hairline border drawn,
 * side by side with the gap between them, at twice the drawn size.
 *
 * One picture per row rather than one per cover because the renderer's time
 * grows with the number of pictures it places, not their size: a board of
 * 24 covers took 1.4 s to draw as 24 pictures and 0.8 s as four rows
 * (measured locally, before JPEG). The covers come from IGDB's
 * `t_cover_small` (90x128), fetched side by side; one that does not arrive
 * leaves an empty tile, and marks the card (then kept a minute) when the
 * failure may pass.
 */
export async function coverStrip(
  urls: (string | null | undefined)[],
  tile = { width: 50, height: 68, gap: 8, radius: 5 },
  scale = 2,
): Promise<{ image: string; width: number } | null> {
  if (!urls.length) return null;
  const size = coverSize(tile.width * scale);
  const sources = await Promise.all(
    urls.map((url) => (url ? download(igdbImageSize(url, size)!) : null)),
  );
  const width = tile.width * scale;
  const height = tile.height * scale;
  const radius = tile.radius * scale;
  const gap = tile.gap * scale;
  const svg = (body: string) =>
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`,
    );
  const mask = svg(
    `<rect width="${width}" height="${height}" rx="${radius}" fill="#fff"/>`,
  );
  const border = svg(
    `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="${radius - 1}" fill="none" stroke="#fff" stroke-opacity="0.12" stroke-width="2"/>`,
  );
  const empty = svg(
    `<rect width="${width}" height="${height}" rx="${radius}" fill="#fff" fill-opacity="0.06"/>`,
  );
  const tools = await imageTools();
  if (!tools) return null;
  const { sharp } = tools;
  try {
    const tiles = await Promise.all(
      sources.map(async (source) => {
        if (!source) return { input: empty };
        try {
          const cover = await sharp(source)
            .resize(width, height, { fit: "cover" })
            .ensureAlpha()
            .composite([{ input: mask, blend: "dest-in" }])
            .png()
            .toBuffer();
          return { input: cover };
        } catch (reason) {
          rethrowNextError(reason);
          // A cover sharp cannot read is an empty tile for good, like one
          // IGDB no longer has; it neither marks the card nor costs the row
          // the covers that did arrive.
          return { input: empty };
        }
      }),
    );
    const strip = await sharp({
      create: {
        width: urls.length * width + (urls.length - 1) * gap,
        height,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite(
        tiles.flatMap((tileImage, index) => [
          { ...tileImage, left: index * (width + gap), top: 0 },
          { input: border, left: index * (width + gap), top: 0 },
        ]),
      )
      .png({ compressionLevel: 6 })
      .toBuffer();
    return {
      image: `data:image/png;base64,${strip.toString("base64")}`,
      width: urls.length * tile.width + (urls.length - 1) * tile.gap,
    };
  } catch (reason) {
    rethrowNextError(reason);
    // Only our own tiles and shapes are composed here, so a failure is this
    // worker's (memory, most likely), and the card is drawn again in a minute.
    markCardDegraded();
    return null;
  } finally {
    tools.release();
  }
}

/**
 * Where each picture of a grid sits in it, in the card's points, and which
 * of the addresses it came from (`source`, its index in the list given,
 * nulls counted): a ranked list numbers its tiles by that, not by where a
 * missing cover left them.
 */
export type GridTile = { left: number; top: number; source: number };

export type PictureGrid = {
  image: string;
  width: number;
  height: number;
  tiles: GridTile[];
};

/**
 * Several pictures as one: covers in a wall, shots in a mosaic. Each is cut
 * to the tile (`fit: cover`, from the centre), its corners rounded over the
 * ground it will sit on and a hairline drawn round it, at the size drawn,
 * then sent as one JPEG. One picture rather than one per tile because the
 * renderer's time grows with the pictures it places (see `coverStrip`); a
 * JPEG rather than a PNG because a wall of photographs is ten times smaller
 * that way, which is why the corners are drawn over `ground` instead of left
 * transparent.
 *
 * Only the pictures that arrive are placed, in their order, up to `max`: a
 * cover that is missing leaves no hole, and the grid is as wide as what it
 * holds (`columns` at most, then rows). IGDB covers are asked at the size
 * the tile needs (`coverSize`). Null when none arrived.
 */
export async function pictureGrid(
  urls: (string | null | undefined)[],
  {
    columns,
    tile,
    gap,
    radius,
    ground,
    max = columns * 2,
    covers = true,
  }: {
    columns: number;
    tile: { width: number; height: number };
    gap: number;
    radius: number;
    /** The colour behind the grid, as `#rrggbb`. */
    ground: string;
    max?: number;
    /** IGDB covers, asked at the tile's size; false for other pictures. */
    covers?: boolean;
  },
): Promise<PictureGrid | null> {
  const wanted = urls
    .flatMap((url, source) => (url ? [{ url, source }] : []))
    .slice(0, max + 4);
  if (!wanted.length) return null;
  const size = coverSize(tile.width);
  const downloads = await Promise.all(
    wanted.map(({ url }) => download(covers ? igdbImageSize(url, size)! : url)),
  );
  const arrived = downloads.flatMap((buffer, index) =>
    buffer ? [{ buffer, source: wanted[index].source }] : [],
  );
  if (!arrived.length) return null;
  const tools = await imageTools();
  if (!tools) return null;
  const { sharp } = tools;
  try {
    const mask = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${tile.width}" height="${tile.height}"><rect width="${tile.width}" height="${tile.height}" rx="${radius}" fill="#fff"/></svg>`,
    );
    const border = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${tile.width}" height="${tile.height}"><rect x="0.5" y="0.5" width="${tile.width - 1}" height="${tile.height - 1}" rx="${radius - 0.5}" fill="none" stroke="#fff" stroke-opacity="0.1" stroke-width="1"/></svg>`,
    );
    const pictures: { input: Buffer; source: number }[] = [];
    for (const { buffer, source } of arrived) {
      if (pictures.length >= max) break;
      try {
        pictures.push({
          input: await sharp(buffer, { animated: false })
            .rotate()
            .resize(tile.width, tile.height, {
              fit: "cover",
              position: "centre",
            })
            .ensureAlpha()
            .composite([{ input: mask, blend: "dest-in" }])
            .png()
            .toBuffer(),
          source,
        });
      } catch (reason) {
        rethrowNextError(reason);
        // A picture sharp cannot read is left out, like one that is gone.
      }
    }
    if (!pictures.length) return null;
    const across = Math.min(columns, pictures.length);
    const down = Math.ceil(pictures.length / across);
    const width = across * tile.width + (across - 1) * gap;
    const height = down * tile.height + (down - 1) * gap;
    const tiles = pictures.map(({ source }, index) => ({
      left: (index % across) * (tile.width + gap),
      top: Math.floor(index / across) * (tile.height + gap),
      source,
    }));
    const grid = await sharp({
      create: { width, height, channels: 3, background: ground },
    })
      .composite(
        pictures.flatMap(({ input }, index) => [
          { input, left: tiles[index].left, top: tiles[index].top },
          { input: border, left: tiles[index].left, top: tiles[index].top },
        ]),
      )
      .jpeg({ quality: 88, mozjpeg: true })
      .toBuffer();
    return {
      image: `data:image/jpeg;base64,${grid.toString("base64")}`,
      width,
      height,
      tiles,
    };
  } catch (reason) {
    rethrowNextError(reason);
    markCardDegraded();
    return null;
  } finally {
    tools.release();
  }
}

/**
 * A picture the site serves from `public/` (a mineral's art), read from the
 * working directory as the fonts are: the standalone build carries `public`
 * beside its server. Null when it cannot be read.
 */
export async function publicImage(file: string): Promise<string | null> {
  if (!/^\/[a-z0-9/_-]+\.png$/.test(file)) return null;
  try {
    const bytes = await readFile(path.join(process.cwd(), "public", file));
    return `data:image/png;base64,${bytes.toString("base64")}`;
  } catch (reason) {
    rethrowNextError(reason);
    return null;
  }
}
