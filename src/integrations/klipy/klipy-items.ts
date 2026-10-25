import { isCommentGif } from "@/features/comments/comment-gif";
import type { CommentGif } from "@/features/comments/comment-types";

/*
 * KLIPY's answers as the GIF picker reads them, and the one mapping from a
 * KLIPY item to the GIF a comment stores. Plain functions, no requests: the
 * client (`klipy-client.ts`) fetches, this reads, and the tests run it in
 * Node. KLIPY's rules (docs/architecture/rich-text.md, "GIFs in comments"):
 * addresses are used exactly as returned and results are shown in KLIPY's
 * order, so nothing here rewrites a URL or sorts a page.
 */

/** One format of one size, as KLIPY answers it. */
export type KlipyFile = {
  url: string;
  width: number;
  height: number;
  size?: number;
};

/** A size's formats (`gif`, `webp`, `jpg`, `mp4`, `webm`). */
export type KlipyRendition = Partial<
  Record<"gif" | "webp" | "jpg" | "mp4" | "webm", KlipyFile>
>;

/** One result of `gifs/trending` or `gifs/search`. */
export type KlipyItem = {
  id?: number;
  slug: string;
  title?: string | null;
  /** `gif`, or `ad` on a key with ads switched on (ours has them off). */
  type?: string;
  file?: Partial<Record<"hd" | "md" | "sm" | "xs", KlipyRendition>>;
};

/** A page of results: `{ result, data: { data, current_page, has_next } }`. */
export type KlipyPage = {
  data: KlipyItem[];
  current_page?: number;
  per_page?: number;
  has_next?: boolean;
};

/** One of KLIPY's localized categories, a search in disguise. */
export type KlipyCategory = {
  category: string;
  query: string;
  preview_url?: string | null;
};

/** What the picker draws for a result: its preview, and what a pick stores. */
export type KlipyTile = {
  slug: string;
  title: string;
  /**
   * The small animated WebP the grid shows, sized so nothing moves, and its
   * JPG still for a reader who asked for less motion.
   */
  preview: { url: string; still: string; width: number; height: number };
  gif: CommentGif;
};

/** KLIPY's media hosts (network-requirements), over https only. */
const MEDIA_HOSTS = new Set([
  "static.klipy.com",
  "static1.klipy.com",
  "static2.klipy.com",
]);

/** C0 controls, which jsonb or a one-line title cannot keep. */
const CONTROLS = /[\u0000-\u001f\u007f]/;
/** Half of a surrogate pair, which is no character at all. */
const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/** An address on KLIPY's media hosts, taken as it is or not at all. */
export function isKlipyMedia(url: unknown): url is string {
  if (typeof url !== "string" || CONTROLS.test(url) || LONE_SURROGATE.test(url))
    return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && MEDIA_HOSTS.has(parsed.hostname);
  } catch {
    return false;
  }
}

/**
 * A title as a comment keeps it: one line, well formed, at most 200 code
 * points (the database's limit). The title is only the GIF's name for
 * screen readers, so cutting it changes nothing KLIPY counts.
 */
export function gifTitle(title: string | null | undefined) {
  const line = (title ?? "")
    .replace(new RegExp(LONE_SURROGATE, "g"), String.fromCharCode(0xfffd))
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim();
  return Array.from(line).slice(0, 200).join("");
}

const side = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;

/**
 * The GIF a comment stores from a KLIPY item: the medium size's MP4 (what
 * plays), WebP and JPG (the still), their addresses byte for byte, sized
 * from the MP4. Null when the item lacks one of them or when the result
 * would not pass `isCommentGif`, the rule the routes and the database
 * repeat.
 */
export function toCommentGif(item: KlipyItem): CommentGif | null {
  const md = item.file?.md;
  const mp4 = md?.mp4;
  const webp = md?.webp;
  const poster = md?.jpg;
  if (!mp4 || !webp || !poster) return null;
  if (![mp4.url, webp.url, poster.url].every(isKlipyMedia)) return null;
  const gif = {
    provider: "klipy" as const,
    slug: item.slug,
    title: gifTitle(item.title),
    width: side(mp4.width),
    height: side(mp4.height),
    mp4: mp4.url,
    webp: webp.url,
    poster: poster.url,
  };
  return isCommentGif(gif) ? gif : null;
}

/**
 * A result as the picker draws it: the small WebP as the preview (the
 * medium one when an item has no small one), and the GIF a pick stores.
 * Null for what the picker cannot offer: an ad, which our key never gets
 * (KLIPY sends none with ads off), or an item without the files a comment
 * keeps, which KLIPY's answers always carry.
 */
export function toTile(item: KlipyItem): KlipyTile | null {
  if (item.type && item.type !== "gif") return null;
  const gif = toCommentGif(item);
  if (!gif) return null;
  const small = item.file?.sm?.webp ? item.file.sm : item.file?.md;
  const preview = small?.webp;
  if (!preview || !isKlipyMedia(preview.url)) return null;
  const still = small?.jpg?.url;
  const width = side(preview.width);
  const height = side(preview.height);
  return {
    slug: item.slug,
    title: gif.title,
    preview: {
      url: preview.url,
      still: isKlipyMedia(still) ? still : gif.poster,
      width: width > 0 ? width : gif.width,
      height: height > 0 ? height : gif.height,
    },
    gif,
  };
}

/** A page's results in KLIPY's order, each drawn as it came. */
export function tilesOf(page: KlipyPage): KlipyTile[] {
  return page.data.flatMap((item) => {
    const tile = toTile(item);
    return tile ? [tile] : [];
  });
}
