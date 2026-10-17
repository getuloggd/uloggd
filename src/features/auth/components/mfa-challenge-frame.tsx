import type { ReactNode } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * The second-factor step's page and card, shared by the page, its client
 * form and the route's wait state, so the card waits where it lands. A plain
 * module: `page.tsx` and `loading.tsx` are Server Components, and a string
 * exported from a client module reaches them as a reference, not a string.
 */

/**
 * Under the header, over a faint wash of the accent. The card's top sits
 * where centring would put the card as it first appears (about 34rem tall),
 * but as a fixed offset: an error under the code then grows the card
 * downwards, where centring moved the code up by half the error's height
 * and back down again on the next digit.
 */
const frameClass =
  "grid min-h-[calc(100dvh-64px)] w-full content-start justify-items-center bg-canvas bg-[radial-gradient(circle_at_50%_22%,var(--brand-blurple-wash),transparent_34%)] px-4 pt-[max(2rem,calc(50dvh-32px-17rem))] pb-8 sm:px-6";

/**
 * The card: the mark, the title, a line of help, the method and the code.
 * Its width is a container (`mfa`) so the skeleton can tell where the real
 * card's lines wrap.
 */
export const mfaCardClass =
  "@container/mfa flex w-full max-w-[440px] min-w-0 flex-col items-center rounded-16 border border-line-strong bg-panel px-5 py-7 text-center sm:px-8 sm:py-9";

export function MfaChallengeFrame({ children }: { children: ReactNode }) {
  return <main className={frameClass}>{children}</main>;
}

/**
 * The pill under the title that names the account owing its code, and its
 * placeholder: one box, so both are as tall at every reading size (a 24px
 * picture, 4px of padding and a 1px border; the 12px name is shorter).
 */
const accountPillBox =
  "mt-3 mb-1 inline-flex max-w-full min-w-0 items-center gap-2 rounded-full border p-1 pr-3";

export const mfaAccountClass = cn(
  accountPillBox,
  "border-line bg-raised text-12 font-semibold text-fg",
);

/** The pill while the browser's list says which account it is. */
export function MfaAccountPlaceholder() {
  return (
    <span
      className={cn(accountPillBox, "skeleton-block border-transparent")}
      aria-hidden
      data-account-placeholder
    >
      <span className="size-6 flex-none" />
      <span className="h-3 w-28" />
    </span>
  );
}

/** One line of the title (24px, tight) and of the trust row (12px). */
const titleLine = "flex h-7.5 items-center justify-center";
const trustLine = "flex h-lh items-center justify-center";

/**
 * The card before the form arrives: the mark, the title, the account's pill
 * when a session owes the code (`account`), the help lines, the method
 * picker, "Confiar neste dispositivo" when the page will offer it (`trust`),
 * six cells, the button and the way out. Hidden
 * rather than named, like the site's other route skeletons, and a div rather
 * than a second `main` beside the page Next streams in.
 *
 * Where the real card's text wraps depends on its language, which a wait
 * state does not know, so the wraps are measured in Portuguese with Inter,
 * at each reading size, and read from the width of the card's inside (a
 * container query, so a larger reading size moves them with the text). The
 * title takes one line from 14.27rem and the help two from 11.73rem. The
 * picker's options sit side by side from 241px (290px at the largest size)
 * and the trust row takes one line from 237px (289px): their 15px icons and
 * 18px box do not grow with the text, hence a rem part and a px part.
 */
export function MfaChallengeSkeleton({
  trust = false,
  account = false,
}: {
  trust?: boolean;
  account?: boolean;
}) {
  return (
    <div className={frameClass} aria-busy="true" aria-hidden>
      <div className={mfaCardClass}>
        <span className="skeleton-block size-14 rounded-14" />
        {/* The title's line box (24px type, tight), two of them where a
            narrow card wraps it. */}
        <span className="mt-5 flex w-full flex-col">
          <span className={titleLine}>
            <span className="skeleton-block h-6 w-[62%] max-w-60" />
          </span>
          <span className={cn(titleLine, "@min-[14.25rem]/mfa:hidden")}>
            <span className="skeleton-block h-6 w-1/3" />
          </span>
        </span>
        {account && <MfaAccountPlaceholder />}
        {/* The help is held to two lines on the page, so the same height,
            and three where the card is too narrow for two (the larger
            reading sizes on a 320px phone). */}
        <span className="mt-2 flex h-[3lh] w-full max-w-[340px] flex-col items-center justify-center gap-2 text-13 leading-relaxed @min-[11.75rem]/mfa:h-[2lh]">
          <span className="skeleton-block h-3 w-full" />
          <span className="skeleton-block h-3 w-full @min-[11.75rem]/mfa:hidden" />
          <span className="skeleton-block h-3 w-2/3" />
        </span>
        {/* The picker's track (1px border, 4px padding) around two 40px
            options (44px on touch), side by side or stacked as the page
            draws them. */}
        <span className="mt-6 flex w-full flex-wrap gap-1 skeleton-block rounded-12 border border-transparent p-1">
          {[0, 1].map((option) => (
            <span
              key={option}
              className="min-h-10 min-w-full flex-1 pointer-coarse:min-h-11 @min-[calc(12.75rem+37px)]/mfa:min-w-0"
            />
          ))}
        </span>
        {/* The trust row: 12px text beside an 18px box, then the form's
            16px gap before the code. */}
        {trust && (
          <span className="mt-6 flex w-full flex-col text-12">
            <span className={trustLine}>
              <span className="skeleton-block h-3 w-56 max-w-full" />
            </span>
            <span
              className={cn(trustLine, "@min-[calc(13.5rem+21px)]/mfa:hidden")}
            >
              <span className="skeleton-block h-3 w-24" />
            </span>
          </span>
        )}
        <span
          className={cn(
            trust ? "mt-4" : "mt-6",
            "flex w-full min-w-0 justify-center-safe gap-1.5 sm:gap-3",
          )}
        >
          {Array.from({ length: 6 }, (_, index) => (
            <span
              key={index}
              className="h-13 w-0 min-w-6 max-w-14 flex-1 skeleton-block rounded-10 sm:h-14"
            />
          ))}
        </span>
        <span className="mt-4 skeleton-block h-11 w-full rounded-10" />
        {/* The way out ("Entrar com outra conta", or "Sair da conta" for a
            session owing its code) is a 40px button, 44px on touch. */}
        <span className="mt-5 flex w-full justify-center border-t border-line pt-4">
          <span className="my-3 skeleton-block h-4 w-40 pointer-coarse:my-3.5" />
        </span>
      </div>
    </div>
  );
}
