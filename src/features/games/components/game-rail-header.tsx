import type { LucideIcon } from "lucide-react";
import {
  gameRailEyebrowClass,
  gameRailHeaderClass,
  gameRailTitleClass,
} from "./game-ui";

/**
 * The header of a panel in the game page's rail (Classificação, Duração):
 * one drawing, so every panel puts its icon in the same place, centred on
 * the label and the title together.
 */
export function GameRailHeader({
  icon: Icon,
  eyebrow,
  title,
  id,
}: {
  icon: LucideIcon;
  /** The small label in capitals over the title, written in normal case. */
  eyebrow: string;
  title: string;
  /** The title's id, which names the panel. */
  id: string;
}) {
  return (
    <header className={gameRailHeaderClass}>
      <Icon size={16} aria-hidden />
      <div className="min-w-0">
        <span className={gameRailEyebrowClass}>{eyebrow}</span>
        <h2 id={id} className={gameRailTitleClass}>
          {title}
        </h2>
      </div>
    </header>
  );
}
