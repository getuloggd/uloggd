import Image from "next/image";
import Link from "next/link";
import { Gamepad2 } from "lucide-react";
import { arcadeStoreHref } from "@/features/arcade/arcade-links";
import type { DirectoryItem } from "@/features/arcade/contracts";
import { getMediaUrl } from "@/features/media/media-url";
import { arcadeTagLabel } from "@/features/arcade/tags";
import type { UiLang } from "@/shared/i18n/ui-text";
import { ArcadeIcon } from "../common/arcade-icon";
import { ArcadeRatingBadge } from "../common/rating-badge";

/** The grid every directory card sits in, shared with its placeholder. */
export const directoryGridClass =
  "m-0 grid list-none grid-cols-1 gap-3 p-0 min-[460px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4";

/**
 * One listed game: its tile, icon, approved name and tagline, its tags, its
 * rating and who answers for it. The card leads to the store page, never straight to
 * the player: a game is opened only from Jogar, after the page has said
 * where it runs.
 */
export function DirectoryCard({
  item,
  lang,
}: {
  item: DirectoryItem;
  lang: UiLang;
}) {
  return (
    <li className="min-w-0">
      <Link
        href={arcadeStoreHref(lang, item.slug)}
        className="group flex h-full min-w-0 flex-col overflow-hidden rounded-12 border border-line bg-panel text-fg no-underline transition-[background-color,border-color,transform] duration-(--motion-quick) hover:border-brand/40 hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.99]"
        data-ui
      >
        <span className="relative block aspect-video w-full overflow-hidden border-b border-line bg-raised">
          {item.tile_url ? (
            <Image
              src={getMediaUrl(item.tile_url)}
              alt=""
              fill
              sizes="(min-width: 1280px) 25vw, (min-width: 768px) 33vw, (min-width: 460px) 50vw, 100vw"
              className="object-cover transition-transform duration-(--motion-normal) group-hover:scale-[1.02] motion-reduce:transition-none"
            />
          ) : (
            <span
              className="grid size-full place-items-center bg-brand-wash text-brand-bright"
              aria-hidden
            >
              <Gamepad2 size={34} strokeWidth={1.6} />
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 items-start gap-3 p-3">
          <ArcadeIcon src={item.icon_url} size={40} />
          <span className="grid min-w-0 flex-1 gap-1">
            <strong className="truncate text-14 font-[650] text-fg">
              {item.name}
            </strong>
            <span className="line-clamp-2 text-12 leading-snug text-dim">
              {item.tagline}
            </span>
            {item.tags.length > 0 && (
              <span className="truncate text-11 text-muted">
                {item.tags.map((tag) => arcadeTagLabel(tag, lang)).join(" · ")}
              </span>
            )}
            <span className="mt-1 flex min-w-0 items-center gap-2 text-11 text-muted">
              <ArcadeRatingBadge
                rating={item.age_rating}
                lang={lang}
                size={20}
              />
              <span className="min-w-0 truncate">{item.controller_name}</span>
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

/** The card while the directory loads: the same tile, icon and lines. */
export function DirectoryCardSkeleton() {
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-12 border border-line bg-panel">
      <span className="skeleton-block aspect-video w-full rounded-none" />
      <span className="flex items-start gap-3 p-3">
        <span className="skeleton-block size-10 flex-none rounded-[22%]" />
        <span className="grid min-w-0 flex-1 gap-1.5">
          <span className="skeleton-block h-3.5 w-[60%]" />
          <span className="skeleton-block h-3 w-full" />
          <span className="skeleton-block h-3 w-[70%]" />
          <span className="skeleton-block h-2.5 w-[45%]" />
          <span className="mt-1 flex items-center gap-2">
            <span className="skeleton-block size-5 rounded-4" />
            <span className="skeleton-block h-2.5 w-24" />
          </span>
        </span>
      </span>
    </li>
  );
}
