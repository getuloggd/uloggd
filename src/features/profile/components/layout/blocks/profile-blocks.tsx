import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { METRICS } from "@/features/profile/layout/layout-blocks";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { ProfileBundle } from "@/features/profile/layout/block-data";
import type { BlockViewProps } from "../block-types";
import {
  BlockTitle,
  SocialIcons,
  socialNetworks,
  titleOr,
} from "./block-parts";

/** The profile's own links: the header's squares, or a list with handles. */
export function SocialBlock({
  block,
  bundle,
  lang,
  placement,
}: BlockViewProps<"social">) {
  // Not the header's "Redes sociais": both can be on the page at once, and
  // two navigation landmarks with one name cannot be told apart.
  const name = bundle.profile.display_name || `@${bundle.profile.username}`;
  const title = tri(
    lang,
    `Onde encontrar ${name}`,
    `Where to find ${name}`,
    `Dónde encontrar a ${name}`,
  );
  if (block.config.variant === "icons")
    return (
      <SocialIcons
        profile={bundle.profile}
        lang={lang}
        flush
        label={title}
        // In a canvas the row lines up with the block's own alignment, so
        // aligning the block to a side takes its marks there too.
        align={placement.embedded ? block.style.align : undefined}
      />
    );
  return (
    <nav aria-label={title}>
      <ul className="flex min-w-0 flex-col gap-1">
        {socialNetworks(bundle.profile).map((link) => (
          <li key={link.network} className="min-w-0">
            <a
              href={link.href}
              target="_blank"
              rel="noreferrer"
              data-ui
              className="group flex min-w-0 items-center gap-3 rounded-10 px-2 py-2 text-start no-underline transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
            >
              <span
                aria-hidden
                className="grid size-9 flex-none place-items-center rounded-9 bg-raised text-fg"
              >
                {link.icon}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-13 font-semibold text-fg">
                  {link.name}
                </span>
                <span className="truncate text-11 text-muted">
                  {link.handle}
                </span>
              </span>
              <ArrowUpRight
                size="0.9375rem"
                aria-hidden
                className="flex-none text-muted transition-colors duration-(--motion-quick) group-hover:text-brand-bright"
              />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

type Metric = (typeof METRICS)[number];

function metric(
  item: Metric,
  bundle: ProfileBundle,
  lang: UiLang,
): { label: string; value: number; href: string } {
  const t = uiText(lang);
  const user = bundle.profile.username;
  const counts = bundle.summary;
  switch (item) {
    case "library":
      return {
        label: t.games,
        value: counts.library,
        href: `/${lang}/library/${user}`,
      };
    case "reviews":
      return {
        label: t.reviews,
        value: counts.reviews,
        href: `/${lang}/reviews/${user}?type=review`,
      };
    case "diary":
      return {
        label: t.sessions,
        value: counts.diary,
        href: `/${lang}/reviews/${user}?type=diary`,
      };
    case "journeys":
      return {
        label: t.journeys,
        value: counts.journeys,
        href: `/${lang}/reviews/${user}?type=journey`,
      };
    case "lists":
      return {
        label: t.lists,
        value: counts.lists,
        href: `/${lang}/lists/${user}`,
      };
    case "screenshots":
      return {
        label: t.screenshots,
        value: counts.screenshots,
        href: `/${lang}/shots/${user}`,
      };
    case "followers":
      return {
        label: t.followers,
        value: counts.followers,
        href: `/${lang}/u/${user}/connections?tab=followers`,
      };
    case "following":
      return {
        label: t.following,
        value: counts.following,
        href: `/${lang}/u/${user}/connections?tab=following`,
      };
    // The library's shelves, each to its own filter there.
    case "played":
    case "playing":
    case "backlog":
    case "wishlist":
      return libraryShelf(item, bundle, lang);
  }
}

/**
 * A library shelf as a count and a way in: the label the library's own chip
 * uses and the filter that opens it. Shared by the numbers and the shortcuts,
 * so the two cannot name or link a shelf differently.
 *
 * "Jogados" is the summary's played count, the COMPLETED status, which is
 * exactly what the library's chip of that name holds, so the number and the
 * shelf it opens agree.
 */
export function libraryShelf(
  shelf: "played" | "playing" | "backlog" | "wishlist",
  bundle: ProfileBundle,
  lang: UiLang,
): { label: string; value: number; href: string } {
  const t = uiText(lang);
  const base = `/${lang}/library/${bundle.profile.username}`;
  const counts = bundle.summary;
  switch (shelf) {
    case "played":
      return {
        label: tri(lang, "Jogados", "Played", "Jugados"),
        value: counts.played ?? 0,
        href: `${base}?filter=completed`,
      };
    case "playing":
      return {
        label: t.playing,
        value: counts.playing ?? 0,
        href: `${base}?filter=playing`,
      };
    case "backlog":
      return {
        label: "Backlog",
        value: counts.backlog ?? 0,
        href: `${base}?filter=backlog`,
      };
    case "wishlist":
      return {
        label: t.wishlist,
        value: counts.wishlist ?? 0,
        href: `${base}?filter=wishlist`,
      };
  }
}

/** Real counts from the profile summary, each a way into what it counts. */
export function StatsBlock({
  block,
  bundle,
  lang,
  placement,
}: BlockViewProps<"stats">) {
  const { title, metrics, variant } = block.config;
  const items = metrics.map((item) => ({
    item,
    ...metric(item, bundle, lang),
  }));
  const number = new Intl.NumberFormat(lang);
  return (
    <section className="min-w-0">
      {title.trim() && <BlockTitle title={title} />}
      {variant === "tiles" ? (
        <ul className="grid grid-cols-2 gap-2.5 @md/block:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
          {items.map((entry) => (
            <li key={entry.item} className="min-w-0">
              <Link
                href={entry.href}
                data-ui
                className="flex min-w-0 flex-col gap-1 rounded-12 border border-line bg-panel px-3.5 py-3 no-underline transition-[border-color,background-color] duration-(--motion-quick) hover:border-control-hover hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
              >
                <strong className="text-24 font-semibold tracking-tight text-fg tabular-nums">
                  {number.format(entry.value ?? 0)}
                </strong>
                <span className="truncate text-11 text-muted">
                  {entry.label}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ul
          className={cn(
            "flex min-w-0 flex-wrap gap-x-5 gap-y-2",
            block.style.align === "center" && "justify-center",
            block.style.align === "end" && "justify-end",
          )}
        >
          {items.map((entry) => (
            <li key={entry.item}>
              <Link
                href={entry.href}
                data-ui
                className={cn(
                  "group items-baseline gap-1.5 text-11 text-muted no-underline hover:text-brand-bright",
                  // In a canvas a row of its own, without the line box an
                  // inline one sits in, so its box ends where its numbers do.
                  placement.embedded ? "flex" : "inline-flex",
                )}
              >
                <strong className="text-15 font-semibold text-fg tabular-nums group-hover:text-brand-bright">
                  {number.format(entry.value ?? 0)}
                </strong>
                {entry.label}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The heading the profile's showcase has always had. */
export function showcaseTitle(title: string, lang: UiLang) {
  return titleOr(title, tri(lang, "Vitrine", "Showcase", "Vitrina"));
}
