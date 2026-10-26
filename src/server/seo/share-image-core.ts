import { createHash } from "node:crypto";
import type { ReactElement } from "react";
import type {
  RenderedImage,
  ShareImage,
} from "@/server/cache/share-image-cache";
import type { UiLang } from "@/shared/i18n/ui-text";
import { ogCard, type OgCardProps, type ShareDrawing } from "./og-card";
import { inCardScope } from "./og-scope";

/**
 * How long each kind of card is kept, in hours.
 *
 * A card is looked up before anything is read, from the address alone, so
 * nothing about its content is known at that point and the time is the whole
 * invalidation. That matters less for an edit than for what must stop
 * showing: a review made private or marked as a spoiler, a shot deleted, a
 * profile taken down by moderation. Nothing deletes a card on those yet, so
 * every card of something a person owns is kept an hour, no longer than
 * before this cache (an hour of card data, then an hour of PNG, in each
 * worker). Only what nobody owns is kept longer: the site's own card and its
 * pages' (their words are in the build), and the catalogue's game and
 * company entries, which move slowly. An Arcade game is owned by its
 * developer and can be withdrawn, so it is an hour like the rest.
 */
export const SHARE_IMAGE_HOURS = {
  site: 24,
  page: 24,
  game: 12,
  company: 12,
  arcade: 1,
  review: 1,
  entry: 1,
  journey: 1,
  shot: 1,
  clip: 1,
  award: 1,
  list: 1,
  profile: 1,
  library: 1,
  reviews: 1,
  gallery: 1,
  wallet: 1,
  year: 1,
  stats: 1,
  connections: 1,
  "lists-shelf": 1,
  "awards-shelf": 1,
} as const;

export type ShareImageKind = keyof typeof SHARE_IMAGE_HOURS;

export type ShareImageCard = {
  kind: ShareImageKind;
  lang: UiLang;
  /** The slug, public id or username (lower-cased by the route) from the address. */
  subject: string;
};

/**
 * How long a rendered card may be reused, and by whom.
 *
 * Next answers a dynamic route with `max-age=0, must-revalidate`, which tells
 * every cache in the path to keep nothing: each time somebody pasted a link,
 * the card was drawn again from scratch.
 *
 * `s-maxage` is the one that matters, since the shared cache in front of the
 * app is what a link previewer actually talks to. A day, because a card is a
 * snapshot of something that changes slowly and redrawing it is the expensive
 * part. `stale-while-revalidate` means the boundary costs nobody a wait: for a
 * week after it, the old card is served instantly and the new one is drawn
 * behind it.
 *
 * `max-age=0` keeps browsers honest, so somebody who opens the image URL
 * directly to check a change is not shown a copy from yesterday.
 */
export const OG_CACHE_CONTROL =
  "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800";

/** A fallback or a card missing a picture: a minute, here as in Redis. */
export const BRIEF_CACHE_CONTROL = "public, max-age=0, s-maxage=60";

/**
 * The longest a previewer waits for a card that has to be drawn. Past it the
 * plain card answers, and the real one, when it finishes, replaces it in the
 * store. Each picture has its own, shorter limit (og-image-source.ts).
 */
export const CARD_DEADLINE_MS = 3_000;

/** Where the last resort points: the site's logo, a file the build serves. */
const LAST_RESORT = "/logo.jpg";

const PLAIN_SUBJECT = /^[A-Za-z0-9._~:-]{1,64}$/;

/** The card's name in the store: `<kind>:<locale>:<subject>`. */
export function shareImageMember({ kind, lang, subject }: ShareImageCard) {
  // An address segment can be anything somebody typed; anything unusual is
  // named by its hash, so a key is always short and plain.
  const named = PLAIN_SUBJECT.test(subject)
    ? subject
    : createHash("sha256").update(subject).digest("hex").slice(0, 32);
  return `${kind}:${lang}:${named}`;
}

function etagOf(bytes: Buffer) {
  return `"${createHash("sha256").update(bytes).digest("base64url").slice(0, 32)}"`;
}

function matches(header: string, etag: string) {
  if (header.trim() === "*") return true;
  return header
    .split(",")
    .some((tag) => tag.trim().replace(/^W\//, "") === etag);
}

/** The bytes as sent: JPEG, its length, an ETag, and the edge's directive. */
export function shareImageResponse(
  image: ShareImage,
  ifNoneMatch: string | null,
) {
  const etag = etagOf(image.bytes);
  const headers = {
    ETag: etag,
    "Cache-Control": image.brief ? BRIEF_CACHE_CONTROL : OG_CACHE_CONTROL,
  };
  if (ifNoneMatch && matches(ifNoneMatch, etag))
    return new Response(null, { status: 304, headers });
  return new Response(new Uint8Array(image.bytes), {
    headers: {
      ...headers,
      "Content-Type": "image/jpeg",
      "Content-Length": String(image.bytes.length),
    },
  });
}

function reasonOf(reason: unknown) {
  return reason instanceof Error ? reason.message : String(reason);
}

type Cache = {
  get(
    member: string,
    seconds: number,
    render: () => Promise<RenderedImage>,
  ): Promise<ShareImage>;
};

export function createShareImages({
  cache,
  render,
  ifNoneMatch,
  rethrow,
  deadlineMs = CARD_DEADLINE_MS,
  warn = (message: string) => console.warn(message),
}: {
  cache: Cache;
  render: (element: ReactElement) => Promise<Buffer>;
  ifNoneMatch: () => Promise<string | null>;
  /**
   * Next's `unstable_rethrow` (share-image.ts): throws again what is Next's
   * own (a static render that read the request, `notFound`, a redirect).
   * Every catch on the card's path calls it first, here and, through
   * og-scope.ts, in the picture loader. Swallowed, a static render's
   * `DynamicServerError` became the plain card and Next kept that as the
   * route's answer: on the build of 2026-10-25 every card was the plain one.
   */
  rethrow: (reason: unknown) => void;
  deadlineMs?: number;
  warn?: (message: string) => void;
}) {
  async function drawPlain(fallback: OgCardProps): Promise<RenderedImage> {
    return { bytes: await render(ogCard(fallback)), brief: true };
  }

  async function produce(
    card: ShareImageCard,
    draw: () => Promise<ShareDrawing>,
    fallback: OgCardProps,
  ): Promise<RenderedImage> {
    const work = inCardScope(async (state) => {
      const drawing = await draw();
      const bytes = await render(drawing.element);
      return { bytes, brief: drawing.plain === true || state.degraded };
    }, rethrow);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), deadlineMs);
    });
    try {
      const outcome = await Promise.race([work, late]);
      if (outcome !== "late") return outcome;
    } catch (reason) {
      rethrow(reason);
      // A card is decoration: the right answer to "IGDB said 429" is the
      // plain card, not a five hundred handed to whichever crawler asked.
      // Logged once per failed render, with the kind that hit it.
      warn(
        `[og] ${card.kind} fell back to the plain card: ${reasonOf(reason)}`,
      );
      return drawPlain(fallback);
    } finally {
      clearTimeout(timer);
    }
    warn(
      `[og] ${card.kind} took longer than ${deadlineMs} ms; the plain card stands in until it is drawn`,
    );
    return {
      ...(await drawPlain(fallback)),
      // A late draw that throws, with Next's own errors too, has nobody left
      // to tell: the plain card has answered, and stays its minute.
      later: work.then(
        (image) => image,
        () => null,
      ),
    };
  }

  /**
   * The one way a share image route answers.
   *
   * The finished card is looked up in Redis before anything is read; on a
   * miss it is drawn once across every worker and replica (the lease in
   * share-image-cache.ts), within `deadlineMs`, and kept for its kind's
   * hours, or for a minute when it is a fallback or lacks a picture. Nothing
   * reaches a crawler as an error: a failed card is the plain card, and if
   * even that cannot be drawn, a redirect to the site's logo. Next's own
   * errors are not failures and go to Next (`rethrow`), except from a draw
   * past its deadline, whose plain card has already answered.
   */
  return async function shareImage(
    card: ShareImageCard,
    draw: () => Promise<ShareDrawing>,
    fallback: OgCardProps,
  ): Promise<Response> {
    let image: ShareImage;
    try {
      image = await cache.get(
        shareImageMember(card),
        SHARE_IMAGE_HOURS[card.kind] * 3600,
        () => produce(card, draw, fallback),
      );
    } catch (reason) {
      rethrow(reason);
      warn(`[og] ${card.kind} could not be drawn: ${reasonOf(reason)}`);
      try {
        image = await drawPlain(fallback);
      } catch (failure) {
        rethrow(failure);
        return new Response(null, {
          status: 307,
          headers: {
            Location: LAST_RESORT,
            "Cache-Control": BRIEF_CACHE_CONTROL,
          },
        });
      }
    }
    const etags = await ifNoneMatch().catch((reason: unknown) => {
      rethrow(reason);
      return null;
    });
    return shareImageResponse(image, etags);
  };
}
