import { Sparkles } from "lucide-react";
import { IconTile } from "@/components/shared/page-sections";
import {
  LevelBar,
  levelRemainingText,
} from "@/features/profile/components/level-progress";
import {
  levelPosition,
  type ProfileLevel,
} from "@/features/profile/profile-level";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Where the next level, and so the next draw, stands.
 *
 * The level dialogs' bar and sentence (`level-progress.tsx`), read from the
 * same exact total. It said "0 / 8 XP" here, from the floored total, while
 * the dialog that opened on reaching the level said "0,1 / 8".
 *
 * The title no longer names the level: the sentence beside it does ("7,9 XP
 * para o nível 3"), and saying it twice in one row read as a stutter.
 */
export function NextDraw({
  lang,
  standing,
}: {
  lang: UiLang;
  standing: ProfileLevel;
}) {
  const position = levelPosition(standing);
  return (
    <section
      className="flex items-center gap-4 rounded-12 border border-line bg-panel p-4 sm:p-5"
      aria-label={tri(lang, "Próximo sorteio", "Next draw", "Próximo sorteo")}
    >
      <IconTile icon={Sparkles} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <strong className="text-14 font-semibold text-fg">
            {tri(lang, "Próximo sorteio", "Next draw", "Próximo sorteo")}
          </strong>
          <span className="text-12 text-muted tabular-nums">
            {levelRemainingText(lang, position)}
          </span>
        </div>
        <LevelBar lang={lang} position={position} />
      </div>
    </section>
  );
}
