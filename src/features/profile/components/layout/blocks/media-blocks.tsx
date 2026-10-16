import Image from "next/image";
import Link from "next/link";
import { EyeOff } from "lucide-react";
import { getMediaUrl } from "@/features/media/media-url";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import type { BlockViewProps } from "../block-types";
import { BlockTitle, titleOr } from "./block-parts";

/**
 * A spoiler (or a capture marked sensitive) stays blurred on the profile;
 * the capture's own page is where it is revealed.
 */
export function SpoilerVeil({
  lang,
  sensitive,
}: {
  lang: UiLang;
  sensitive?: boolean;
}) {
  return (
    <span className="absolute inset-0 grid place-items-center bg-black/35 text-11 font-semibold text-white">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1">
        <EyeOff size={14} aria-hidden />
        {sensitive
          ? tri(
              lang,
              "Conteúdo sensível",
              "Sensitive content",
              "Contenido sensible",
            )
          : tri(lang, "Spoiler", "Spoiler", "Spoiler")}
      </span>
    </span>
  );
}

/** The latest captures, as a grid or a strip that slides sideways. */
export function ScreenshotsBlock({
  block,
  data,
  bundle,
  lang,
}: BlockViewProps<"screenshots">) {
  const t = uiText(lang);
  const strip = block.config.variant === "strip";
  return (
    <section className="min-w-0">
      <BlockTitle
        title={titleOr(block.config.title, t.screenshots)}
        action={
          <Link
            className="profile-lists-all"
            href={`/${lang}/shots/${bundle.profile.username}`}
          >
            {tri(lang, "Ver todas", "View all", "Ver todas")}
          </Link>
        }
      />
      <ul
        className={cn(
          "min-w-0",
          strip
            ? "flex snap-x snap-mandatory gap-3 overflow-x-auto [scrollbar-width:none]"
            : "grid grid-cols-2 gap-3 @xl/block:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]",
        )}
      >
        {data.map((shot) => {
          const game = slugTitle(shot.game_slug);
          // "safe" leaves spoilers out of the read, and "all" veils them; a
          // sensitive capture is veiled either way, never shown in the clear.
          const veiled = shot.contains_spoilers || shot.sensitive;
          return (
            <li
              key={shot.id}
              className={cn("min-w-0", strip && "w-60 flex-none snap-start")}
            >
              <Link
                prefetch={false}
                href={`/${lang}/shot/${shot.public_id}`}
                data-ui
                aria-label={tri(
                  lang,
                  `Abrir captura de ${game}`,
                  `Open screenshot from ${game}`,
                  `Abrir captura de ${game}`,
                )}
                className="group relative block aspect-video overflow-hidden rounded-10 border border-line bg-raised focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
              >
                <Image
                  src={getMediaUrl(shot.image_url)}
                  alt={shot.description || game}
                  fill
                  sizes="(max-width: 620px) 50vw, 280px"
                  unoptimized
                  className={cn(
                    "object-cover transition-transform duration-(--motion-quick) group-hover:scale-[1.02] motion-reduce:transition-none",
                    veiled && "blur-lg",
                  )}
                />
                {veiled && (
                  <SpoilerVeil
                    lang={lang}
                    sensitive={!shot.contains_spoilers && shot.sensitive}
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const ASPECT = {
  "16/9": "aspect-video",
  "4/3": "aspect-4/3",
  "1/1": "aspect-square",
  "21/9": "aspect-21/9",
} as const;

/**
 * One of the owner's images, featured: a layout media, a capture (linking
 * to its page) or a game's cover (linking to the game). The loader only
 * hands over a source that resolved to a picture.
 */
export function ImageBlock({ block, data, lang }: BlockViewProps<"image">) {
  const { aspect, fit, caption } = block.config;
  const frame = cn(
    "relative block overflow-hidden rounded-12 bg-raised",
    aspect !== "auto" && ASPECT[aspect],
  );
  const picture = (
    <>
      {aspect === "auto" ? (
        // A picture of any shape at its own proportions: the width is the
        // block's and the height follows, set here because the base style
        // would otherwise keep the file's own size. A cover's size is not
        // known; 3:4 is the catalogue's shape.
        <Image
          src={data.url}
          alt={data.alt}
          width={data.width || (data.source.kind === "cover" ? 600 : 1600)}
          height={data.height || (data.source.kind === "cover" ? 800 : 900)}
          sizes="(max-width: 620px) 100vw, 60vw"
          unoptimized
          className={cn("block h-auto w-full", data.veiled && "blur-lg")}
        />
      ) : (
        <Image
          src={data.url}
          alt={data.alt}
          fill
          sizes="(max-width: 620px) 100vw, 60vw"
          unoptimized
          className={cn(
            fit === "cover" ? "object-cover" : "object-contain",
            data.veiled && "blur-lg",
          )}
        />
      )}
      {data.veiled && <SpoilerVeil lang={lang} sensitive={data.sensitive} />}
    </>
  );
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      {data.href ? (
        <Link
          prefetch={false}
          href={`/${lang}${data.href}`}
          data-ui
          className={cn(
            frame,
            "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
          )}
        >
          {picture}
        </Link>
      ) : (
        <span className={frame}>{picture}</span>
      )}
      {caption.trim() && (
        <figcaption className="text-11 leading-normal text-muted">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
