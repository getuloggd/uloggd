"use client";

import { useId, type ReactNode, type RefObject } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { cn } from "@/shared/utils/utils";
import { motion } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import { X } from "lucide-react";
import {
  levelPosition,
  points,
  type ProfileLevel,
  type XpActivity,
} from "@/features/profile/profile-level";
import {
  LevelProgress,
  xpNumber,
} from "@/features/profile/components/level-progress";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/** Radius of the ring in the SVG's own units, which the CSS then scales. */
const RADIUS = 16;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * What each activity is called in the breakdown.
 *
 * The numbers are the database's and arrive with the standing; only the
 * wording is decided here. That split is the point: this file used to carry
 * its own copy of the rates and explained a scheme the database had already
 * stopped using, twice. Each line had an icon tile too; seven tinted squares
 * were most of what made the dialog busy, and the names say it alone.
 */
const ACTIVITY_LABEL: Record<XpActivity, (lang: UiLang) => string> = {
  REVIEW: (lang) => uiText(lang).reviews,
  JOURNEY: (lang) => uiText(lang).journeys,
  LIST: (lang) => uiText(lang).lists,
  SESSION: (lang) => uiText(lang).sessions,
  SCREENSHOT: (lang) => uiText(lang).gallery,
  COMMENT: (lang) => uiText(lang).comments,
  GAME: (lang) =>
    tri(
      lang,
      "Jogos na biblioteca",
      "Games in the library",
      "Juegos en la biblioteca",
    ),
};

/**
 * The level, with a ring around it for progress through the current one.
 *
 * Drawn as one SVG rather than a bordered element with a conic gradient: the
 * gradient version cannot round its own ends, and at this size the difference
 * between a rounded arc and a hard-cut one is most of what makes it read as a
 * progress bar rather than a slice.
 *
 * Painted at its value from the first frame, everywhere: beside a name it is
 * part of the page (the server's HTML included), and in the two level dialogs
 * it is the badge that was just pressed, or the level just reached, drawn as
 * it stands. It moves only when the value changes while it is on screen, as
 * XP arrives.
 */
export function LevelRing({
  level,
  progress,
}: {
  level: number;
  progress: number;
}) {
  const still = useStill();
  return (
    <svg className="level-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle className="level-ring-track" cx="18" cy="18" r={RADIUS} />
      <motion.circle
        className="level-ring-fill"
        cx="18"
        cy="18"
        r={RADIUS}
        strokeDasharray={CIRCUMFERENCE}
        // Drawn from the top rather than from three o'clock, so a nearly empty
        // ring still points where a person expects a progress bar to start.
        transform="rotate(-90 18 18)"
        initial={false}
        animate={{ strokeDashoffset: CIRCUMFERENCE * (1 - progress) }}
        transition={
          still
            ? { duration: 0 }
            : { duration: MOTION_MS.slow / 1000, ease: EASE_OUT }
        }
      />
      <text className="level-ring-value" x="18" y="18">
        {level}
      </text>
    </svg>
  );
}

/**
 * The level as a plain mark, with no dialog.
 *
 * For the two places a button cannot go and a modal would not work anyway:
 * inside a search result, which is one link acting as a listbox option, and
 * inside the account menu's own trigger. Opening a dialog from either would
 * mean opening it out of a thing that closes on the same click.
 *
 * Everywhere else uses `ProfileLevelBadge`, which is interactive.
 */
export function LevelMark({
  lang,
  standing,
}: {
  lang: UiLang;
  standing: ProfileLevel;
}) {
  return (
    <span className="level-badge" data-static>
      <LevelRing
        level={standing.level}
        progress={levelPosition(standing).progress}
      />
      <span className="sr-only">{levelName(lang, standing.level)}</span>
    </span>
  );
}

const levelName = (lang: UiLang, level: number) =>
  tri(lang, `Nível ${level}`, `Level ${level}`, `Nivel ${level}`);

/**
 * The head of both level dialogs, the XP breakdown and reaching a level: the
 * ring at 56px, the level as the title, a line under it, and the close button.
 * One component, so the two dialogs cannot drift apart again; they had one
 * panel between them and two different looks around it.
 */
export function LevelDialogHeader({
  lang,
  standing,
  eyebrow,
  children,
}: {
  lang: UiLang;
  standing: ProfileLevel;
  /** A small capitals line over the title ("Você subiu de nível"). */
  eyebrow?: string;
  /** The line under the title, the dialog's description. */
  children: ReactNode;
}) {
  return (
    <header className={dialogHeaderClass}>
      <div className="flex min-w-0 items-center gap-3.5">
        <span
          className="level-dialog-ring flex size-14 flex-none"
          aria-hidden="true"
        >
          <LevelRing
            level={standing.level}
            progress={levelPosition(standing).progress}
          />
        </span>
        <div className="grid min-w-0 gap-0.5">
          {eyebrow && <span className={eyebrowClass}>{eyebrow}</span>}
          <Dialog.Title className={dialogTitleClass}>
            {levelName(lang, standing.level)}
          </Dialog.Title>
          <Dialog.Description className="m-0 text-13 text-dim tabular-nums">
            {children}
          </Dialog.Description>
        </div>
      </div>
      <Dialog.Close
        className={dialogCloseClass}
        aria-label={uiText(lang).close}
        data-ui
      >
        <X size={18} aria-hidden />
      </Dialog.Close>
    </header>
  );
}

/**
 * The level beside a name.
 *
 * The same control in every place it appears, opening the same breakdown: a
 * badge that reacts on a profile and ignores a click in a comment thread is
 * read as broken, not as restrained.
 *
 * It renders a button, so a call site has to place it as a sibling of the name
 * rather than inside the link around it. That is a constraint worth keeping:
 * a button nested in an anchor is invalid, and the two would fight over the
 * same click even where a browser tolerated it.
 *
 * It sits before the verified mark, and takes the same slot, so the two match
 * in a heading, in a comment byline and in a card without any of them saying
 * so.
 *
 * It owns its dialog, except where it is given `onOpen`: inside the account
 * menu, whose closing would unmount a dialog living in it. There it only asks,
 * and the menu closes and opens `LevelDialog` beside itself, as a menu item
 * that opens a dialog does.
 */
export function ProfileLevelBadge({
  lang,
  standing,
  onOpen,
}: {
  lang: UiLang;
  standing: ProfileLevel;
  /** Open the breakdown somewhere else instead of in a dialog of its own. */
  onOpen?: () => void;
}) {
  const badge = (
    <button
      className="level-badge"
      type="button"
      aria-label={tri(
        lang,
        `Nível ${standing.level}. Ver detalhes de XP`,
        `Level ${standing.level}. See XP details`,
        `Nivel ${standing.level}. Ver detalles de XP`,
      )}
      {...(onOpen && { "aria-haspopup": "dialog" as const, onClick: onOpen })}
    >
      <LevelRing
        level={standing.level}
        progress={levelPosition(standing).progress}
      />
    </button>
  );
  if (onOpen) return badge;
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{badge}</Dialog.Trigger>
      <LevelBreakdown lang={lang} standing={standing} />
    </Dialog.Root>
  );
}

/**
 * The XP breakdown with nothing to open it: for a badge given `onOpen`, the
 * account menu's. `finalFocus` is where focus goes when it closes, since the
 * badge that asked for it went with its menu.
 */
export function LevelDialog({
  lang,
  standing,
  open,
  onOpenChange,
  finalFocus,
}: {
  lang: UiLang;
  standing: ProfileLevel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <LevelBreakdown lang={lang} standing={standing} finalFocus={finalFocus} />
    </Dialog.Root>
  );
}

/** The breakdown itself, inside whichever dialog root opened it. */
function LevelBreakdown({
  lang,
  standing,
  finalFocus,
}: {
  lang: UiLang;
  standing: ProfileLevel;
  finalFocus?: RefObject<HTMLElement | null>;
}) {
  const sourcesId = useId();
  // The total with its tenths (`levelPosition`), so it is the sum of the lines
  // under it, and the ring, the bar and the wallet all read the same number.
  const position = levelPosition(standing);
  const number = xpNumber(lang);

  return (
    <Dialog.Portal>
      {/* Forced, because on a phone the account menu that opens it is inside
          the drawer, itself a dialog, and Base UI draws a nested dialog's
          backdrop only when told to. */}
      <Dialog.Overlay className={dialogBackdropClass()} forceRender />
      {/* On the dialog skin, as the site's other dialogs are: a sheet on a
          phone, a card from 621px, white in the light theme. It was the
          verified badge's frame, grey in light, with a grey panel inside.
          `level-dialog` is the specs' hook only; no stylesheet rule may
          name it (dialog-skin-adoption.test.mts). */}
      <Dialog.Content
        className={dialogPopupClass({
          size: "sm",
          className: "level-dialog gap-5 text-left",
        })}
        finalFocus={finalFocus}
      >
        <LevelDialogHeader lang={lang} standing={standing}>
          {number.format(position.xp)} XP
        </LevelDialogHeader>

        {/* The level once: how far into it, and what is left. The panel
            this replaces said the same two numbers five times (the XP into
            the level over its width, what was left, both ends of the level
            and the total again). */}
        <LevelProgress lang={lang} standing={standing} />

        {/* Straight from `profile_level`, in the order it scored them, so
            the dialog cannot go on describing a scheme the database has
            stopped using. One figure per line, what it earned; the rate
            under the name answers how, and the count is that figure over
            the rate, so it is not printed beside them. The lines add up to
            the total above, so the note about flooring it went with the
            flooring. */}
        <section aria-labelledby={sourcesId}>
          <h3 id={sourcesId} className={cn(eyebrowClass, "m-0")}>
            {tri(
              lang,
              "Como se ganha XP",
              "How XP is earned",
              "Cómo se gana XP",
            )}
          </h3>
          <ul className="m-0 mt-1.5 grid list-none p-0">
            {standing.sources.map((source) => {
              // Kept rather than hidden: the list doubles as "how do I earn
              // XP", so a line at nothing is quieter, not gone.
              const empty = source.earned_tenths === 0;
              const capped = source.count > source.scored;
              const rate = tri(
                lang,
                `${number.format(points(source.tenths))} XP cada`,
                `${number.format(points(source.tenths))} XP each`,
                `${number.format(points(source.tenths))} XP cada uno`,
              );
              return (
                <li
                  key={source.activity}
                  className="flex min-w-0 items-center justify-between gap-4 py-1.75"
                >
                  <span className="grid min-w-0 gap-0.5">
                    <span
                      className={cn(
                        "text-13 font-[560]",
                        empty ? "text-dim" : "text-fg",
                      )}
                    >
                      {ACTIVITY_LABEL[source.activity](lang)}
                    </span>
                    <span className="text-11 text-muted">
                      {capped
                        ? // Names the limit rather than only announcing one.
                          tri(
                            lang,
                            `${rate} · ${number.format(source.scored)} de ${number.format(source.count)} contam, é o limite`,
                            `${rate} · ${number.format(source.scored)} of ${number.format(source.count)} count, that is the cap`,
                            `${rate} · cuentan ${number.format(source.scored)} de ${number.format(source.count)}, es el límite`,
                          )
                        : rate}
                    </span>
                  </span>
                  <span
                    className={cn(
                      "flex-none text-13 whitespace-nowrap tabular-nums",
                      empty ? "text-muted" : "font-[620] text-fg",
                    )}
                  >
                    {number.format(points(source.earned_tenths))} XP
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
