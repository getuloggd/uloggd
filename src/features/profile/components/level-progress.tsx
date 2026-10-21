import {
  levelPosition,
  type LevelPosition,
  type ProfileLevel,
} from "@/features/profile/profile-level";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The level's progress, drawn and said one way wherever it appears: the XP
 * breakdown, reaching a level, the wallet's next draw and the XP notice. Each
 * drew its own bar and wrote its own numbers ("0 / 8 XP", "0,1 / 8 XP",
 * "faltam 7,9 para o nível 3"), and they disagreed on the same standing.
 *
 * No hooks and no Motion, so a Server Component can draw it as well as the
 * client ones that do today.
 */

/** Points with their tenths: every rate and line is a whole number of tenths. */
export function xpNumber(lang: UiLang) {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
}

/** What is left of the level, as one sentence ("7,9 XP para o nível 3"). */
export function levelRemainingText(lang: UiLang, position: LevelPosition) {
  if (position.remaining <= 0)
    return tri(lang, "Nível máximo", "Top level", "Nivel máximo");
  const left = xpNumber(lang).format(position.remaining);
  return tri(
    lang,
    `${left} XP para o nível ${position.next}`,
    `${left} XP to level ${position.next}`,
    `${left} XP para el nivel ${position.next}`,
  );
}

/**
 * The bar. Its track and fill are the level ring's (`--shell-line-strong`,
 * the bright accent), so the ring and the bar read as one measure; the inset
 * well the wallet's bar used all but disappeared on onyx's panel. Drawn at
 * its value: nothing fills as the thing around it opens.
 */
export function LevelBar({
  lang,
  position,
  className,
}: {
  lang: UiLang;
  position: LevelPosition;
  className?: string;
}) {
  const number = xpNumber(lang);
  const xp = number.format(position.xp);
  const ceiling = number.format(position.ceiling);
  return (
    <div
      className={cn(
        "h-2 overflow-hidden rounded-full bg-line-strong",
        className,
      )}
      role="progressbar"
      aria-label={tri(
        lang,
        `Progresso até o nível ${position.next}`,
        `Progress to level ${position.next}`,
        `Progreso hasta el nivel ${position.next}`,
      )}
      aria-valuemin={position.floor}
      aria-valuemax={position.ceiling}
      aria-valuenow={position.xp}
      aria-valuetext={tri(
        lang,
        `${xp} de ${ceiling} XP`,
        `${xp} of ${ceiling} XP`,
        `${xp} de ${ceiling} XP`,
      )}
    >
      <div
        className="h-full rounded-full bg-brand-bright"
        style={{ width: `${position.progress * 100}%` }}
      />
    </div>
  );
}

/** The bar with its sentence under it, as both level dialogs draw it. */
export function LevelProgress({
  lang,
  standing,
}: {
  lang: UiLang;
  standing: ProfileLevel;
}) {
  const position = levelPosition(standing);
  return (
    <div className="grid gap-2">
      <LevelBar lang={lang} position={position} />
      <p className="m-0 text-12 text-dim tabular-nums">
        {levelRemainingText(lang, position)}
      </p>
    </div>
  );
}
