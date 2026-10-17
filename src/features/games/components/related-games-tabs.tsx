"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { useState } from "react";
import type { Game, GameDetail } from "@/integrations/igdb/igdb";
import { QuickGameCard } from "@/features/library/components/quick-game-card";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { gameSectionRowClass } from "./game-ui";

export type SavedState = {
  status:
    "WISHLIST" | "BACKLOG" | "PLAYING" | "COMPLETED" | "DROPPED" | "ON_HOLD";
  playing: boolean;
  backlog: boolean;
  wishlist: boolean;
  liked: boolean;
  quick_rating: number | null;
  custom_cover_url: string | null;
} | null;

export function RelatedGamesTabs({
  groups,
  saved,
  lang,
  enabled,
}: {
  groups: GameDetail["related"];
  saved: Record<number, SavedState>;
  lang: UiLang;
  enabled: boolean;
}) {
  const [active, setActive] = useState(groups[0]?.kind);
  if (!groups.length || !active) return null;
  const labels = {
    expansions: tri(
      lang,
      "DLCs e expansões",
      "DLCs and expansions",
      "DLC y expansiones",
    ),
    editions: tri(
      lang,
      "Edições e ports",
      "Editions and ports",
      "Ediciones y ports",
    ),
    remakes: tri(
      lang,
      "Remakes e remasters",
      "Remakes and remasters",
      "Remakes y remasters",
    ),
    similar: tri(lang, "Relacionados", "Related", "Relacionados"),
  };
  const group = groups.find((item) => item.kind === active) ?? groups[0];

  return (
    <section className="game-section game-related-section" id="related">
      <header className={gameSectionRowClass}>
        <h2 className={sectionTitleClass}>
          {tri(
            lang,
            "Jogos relacionados",
            "Related games",
            "Juegos relacionados",
          )}
        </h2>
      </header>
      <div
        className={tabBarClass({ className: "-mt-1 mb-4.5 w-full" })}
        role="tablist"
        aria-label={tri(
          lang,
          "Tipos de jogos relacionados",
          "Related game types",
          "Tipos de juegos relacionados",
        )}
      >
        {groups.map((item) => (
          <button
            key={item.kind}
            type="button"
            role="tab"
            aria-selected={active === item.kind}
            aria-controls="related-games-panel"
            onClick={() => setActive(item.kind)}
            className={tabClass()}
            data-ui
          >
            {labels[item.kind]}
            <span className={tabCountClass()}>{item.games.length}</span>
          </button>
        ))}
      </div>
      <div
        className="game-related-shelf"
        id="related-games-panel"
        role="tabpanel"
      >
        {group.games.map((game: Game) => (
          <QuickGameCard
            key={game.id}
            game={game}
            initial={saved[game.id] ?? null}
            lang={lang}
            enabled={enabled}
          />
        ))}
      </div>
    </section>
  );
}
