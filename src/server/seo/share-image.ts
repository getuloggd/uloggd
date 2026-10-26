import "server-only";
import { headers } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { sharedRedis } from "@/integrations/redis/redis-client";
import { createRedisShareImageStore } from "@/integrations/redis/redis-share-image-store";
import { createShareImageCache } from "@/server/cache/share-image-cache";
import { renderCardJpeg } from "./og-render";
import { createShareImages, type ShareImageCard } from "./share-image-core";
import type { OgCardProps, ShareDrawing } from "./og-card";

/**
 * Every share image route answers through this (share-image-core.ts has the
 * how): the finished JPEG from Redis when it is there, else one render
 * across the fleet, kept within the namespace's 32 MiB budget.
 *
 * Without Redis (not configured, or unreachable) every request draws its
 * card, as every cold worker did before, and renders still running in this
 * process are shared. Nothing falls back to keeping cards in memory.
 *
 * The request's `If-None-Match` is the one thing read from the request, for
 * the 304; never a cookie, since a previewer has none and the card is the
 * same for everybody.
 */
let serve: ReturnType<typeof createShareImages> | undefined;

export function shareImage(
  card: ShareImageCard,
  draw: () => Promise<ShareDrawing>,
  fallback: OgCardProps,
) {
  serve ??= createShareImages({
    cache: createShareImageCache({
      store: (() => {
        const redis = sharedRedis();
        return redis ? createRedisShareImageStore(redis) : null;
      })(),
    }),
    render: renderCardJpeg,
    ifNoneMatch: async () => (await headers()).get("if-none-match"),
    rethrow: unstable_rethrow,
  });
  return serve(card, draw, fallback);
}

export type { ShareImageCard, ShareImageKind } from "./share-image-core";
