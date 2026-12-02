import Image from "next/image";
import { AmbientBackdrop } from "@/components/shared/ambient-backdrop";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { AccessArt } from "@/features/auth/server/access-art";
import { AccessExitLink } from "./access-exit-link";
import { accessGradientClass, accessPanelClass } from "./auth-ui";

/**
 * The sign-in pages' frame, drawn by their layout (`(access)/layout.tsx`)
 * and kept across them: the blurred page behind the card and the picture's
 * panel inside it. Each is drawn first without a picture (the accent's
 * gradient) and then with the game's, behind a Suspense boundary, so the
 * form never waits for the catalogue.
 */

/**
 * The page behind the card: the panel's picture, blurred and washed in the
 * canvas so the card stands out of it in both themes, with two soft pools
 * of the accent over it and the ambient decoration beside the card, fainter
 * over a picture. On a phone the card covers almost all of it, so the
 * picture is not fetched twice there and the pools and the lines remain.
 */
export function AccessBackdrop({ art }: { art: AccessArt | null }) {
  return (
    <div
      className="pointer-events-none fixed inset-0 -z-1 overflow-hidden"
      aria-hidden
    >
      {art && (
        <Image
          src={art.backdrop}
          alt=""
          fill
          sizes="100vw"
          unoptimized
          className="hidden scale-125 object-cover blur-3xl saturate-150 sm:block"
        />
      )}
      <div className="absolute inset-0 bg-canvas/65" />
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_18%_0%,var(--brand-blurple-wash),transparent_45%),radial-gradient(circle_at_85%_100%,var(--brand-blurple-wash),transparent_40%)]" />
      <AmbientBackdrop
        scene="page"
        className={art ? "opacity-60" : undefined}
      />
    </div>
  );
}

/**
 * The game's picture filling what holds it (a `relative` or `absolute`
 * box), or the accent's gradient without one. The picture is marked
 * (`data-access-art`) so the welcome can leave its decoration off it.
 *
 * The picture is landscape (a 1080p artwork or screenshot) and the box is
 * tall in the card's left half and in the welcome, so covering it showed
 * only the picture's middle, and some pictures read badly cut there (the
 * owner's request of 2026-10-24). It is drawn whole at the box's height,
 * in its own proportions, and pans very slowly from one side to the other
 * and back, a minute a way (`ambient-pan` in `styles/motion.css`): about
 * 12px a second on average in a 1440px window's panel, the pace of the
 * panel's own waves, easing to rest at each edge. The loop starts half a
 * way in, with the picture centred where it is drawn, so nothing moves
 * into place; the reduced-motion stop in `reset.css` ends it there, still
 * and centred, and no fill mode holds it at an edge. Where the box is
 * wider than the picture at its height (the 80px band up to 1024px), the
 * picture covers it as before and the pan has no distance to go. The box
 * is the pan's query container (`@container`): its width is what the pan
 * measures.
 *
 * `still` is the welcome dialog's (`WelcomeArt`): the picture covers the
 * dialog and stays where it is. The owner (2026-12-02), of the pan there:
 * "só deixar a imagem normal mesmo". A dialog is looked at for a moment,
 * and a picture sliding behind three lines and three buttons read as the
 * dialog scrolling.
 */
export function AccessArtFill({
  art,
  className,
  still = false,
}: {
  art: AccessArt | null;
  className?: string;
  still?: boolean;
}) {
  if (!art)
    return (
      <span
        className={cn("absolute inset-0", accessGradientClass, className)}
        aria-hidden
      />
    );
  if (still)
    return (
      <span
        className={cn("absolute inset-0 overflow-hidden", className)}
        aria-hidden
      >
        <Image
          src={art.image}
          alt=""
          width={1920}
          height={1080}
          unoptimized
          loading="eager"
          className="absolute inset-0 size-full max-w-none object-cover"
          data-access-art
        />
      </span>
    );
  return (
    <span
      className={cn("absolute inset-0 @container overflow-hidden", className)}
      aria-hidden
    >
      {/* The size is the picture's proportions until it loads (IGDB's
          1080p), then its own; unoptimized, so no other copy is asked for. */}
      <Image
        src={art.image}
        alt=""
        width={1920}
        height={1080}
        unoptimized
        loading="eager"
        className="absolute top-0 left-1/2 h-full w-auto max-w-none min-w-full -translate-x-1/2 animate-[ambient-pan_60s_ease-in-out_-30s_infinite_alternate] object-cover"
        data-access-art
      />
    </span>
  );
}

/**
 * The panel: the site's mark at its top left and "Voltar ao site" at its
 * top right, over a scrim that keeps both readable on any picture; from
 * 1024px, where it is the card's left half, the game's name at its foot.
 * Without a picture the gradient carries the ambient decoration, under the
 * scrim so the top row reads as it does over a picture; a picture keeps
 * the panel to itself. A banner landmark, as the site's header is on the
 * other pages.
 */
export function AccessPanel({
  art,
  lang,
}: {
  art: AccessArt | null;
  lang: UiLang;
}) {
  return (
    <header className={accessPanelClass}>
      <AccessArtFill art={art} className="-z-1" />
      {!art && <AmbientBackdrop scene="panel" className="-z-1" />}
      <span
        className="absolute inset-0 -z-1 bg-[linear-gradient(to_bottom,rgb(0_0_0/0.5),rgb(0_0_0/0.12)_45%,rgb(0_0_0/0.12)_65%,rgb(0_0_0/0.6))]"
        aria-hidden
      />
      {/* One line at any width. The mark, the word and the longest way out
          ("Back to the site") need about 15.5rem, and a 320px phone gives
          the row 15.4rem: under 17rem (in rem, so it follows the reading
          size as the type does) the word is left to screen readers, and
          past that the way out's label is ellipsised rather than clipped. */}
      <div className="@container flex min-w-0 items-center justify-between gap-3">
        <span className="flex flex-none items-center gap-2.5 text-20 font-[760] tracking-[-0.055em]">
          {/* The 96px copy the sidebar draws, not the 1280px one. */}
          <Image
            className="size-9 rounded-9 object-cover outline outline-white/10 -outline-offset-1"
            src="/logo-mark.webp"
            alt=""
            width={36}
            height={36}
          />
          <span className="sr-only @min-[17rem]:not-sr-only">uloggd</span>
        </span>
        <AccessExitLink lang={lang} />
      </div>
      {art && (
        <p
          className="m-0 hidden min-w-0 truncate text-11 font-medium text-white/80 lg:block"
          aria-hidden
        >
          {tri(lang, "Arte de", "Art from", "Arte de")} {art.name}
        </p>
      )}
    </header>
  );
}
