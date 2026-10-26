import type { LucideIcon } from "lucide-react";
import { gameRailHeaderClass, gameRailTitleClass } from "./game-ui";

/**
 * The header of a panel in the game page's rail (Faixa etária, Tempo para
 * zerar): one drawing, so every panel puts its icon in the same place, centred
 * on the title.
 *
 * The title stands alone. Each had a small label over it ("Classificação",
 * "Duração") that only said the title again in other words (2026-10-26).
 */
export function GameRailHeader({
  icon: Icon,
  title,
  id,
}: {
  icon: LucideIcon;
  title: string;
  /** The title's id, which names the panel. */
  id: string;
}) {
  return (
    <header className={gameRailHeaderClass}>
      <Icon size={16} aria-hidden />
      <h2 id={id} className={gameRailTitleClass}>
        {title}
      </h2>
    </header>
  );
}
