import Link from "next/link";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * IGDB's `game_type`, named the way the page says it. Main games (0) carry no
 * category: the row is there to say a page is not the game itself.
 */
const GAME_TYPES: Record<number, [string, string, string]> = {
  1: ["DLC", "DLC", "DLC"],
  2: ["Expansão", "Expansion", "Expansión"],
  3: ["Pacote", "Bundle", "Paquete"],
  4: [
    "Expansão independente",
    "Standalone expansion",
    "Expansión independiente",
  ],
  5: ["Mod", "Mod", "Mod"],
  6: ["Episódio", "Episode", "Episodio"],
  7: ["Temporada", "Season", "Temporada"],
  8: ["Remake", "Remake", "Remake"],
  9: ["Remaster", "Remaster", "Remaster"],
  10: ["Edição expandida", "Expanded edition", "Edición expandida"],
  11: ["Port", "Port", "Port"],
  12: ["Fork", "Fork", "Fork"],
  13: ["Pack", "Pack", "Pack"],
  14: ["Atualização", "Update", "Actualización"],
};

/** What a game type is called, or null for a main game or an unknown id. */
export function gameTypeLabel(type: number | null | undefined, lang: UiLang) {
  const names = type == null ? undefined : GAME_TYPES[type];
  return names ? tri(lang, ...names) : null;
}

/**
 * The first rows of the game's details when the page is not a main game: the
 * game it belongs to, and what it is (an edition, a DLC, a port), leading to
 * the catalogue filtered by the same type. Rows of the details list rather
 * than a line under the title, so the stage above keeps its shape.
 */
export function GameLineageRows({
  type,
  parent,
  lang,
}: {
  type: number | null;
  parent: { name: string; slug: string } | null;
  lang: UiLang;
}) {
  const label = gameTypeLabel(type, lang);
  return (
    <>
      {parent && (
        <div>
          <dt>{tri(lang, "Jogo base", "Base game", "Juego base")}</dt>
          <dd>
            <Link href={`/${lang}/game/${parent.slug}`}>{parent.name}</Link>
          </dd>
        </div>
      )}
      {label && (
        <div>
          <dt>{tri(lang, "Categoria", "Category", "Categoría")}</dt>
          <dd>
            <Link href={`/${lang}/search?types=${type}`}>{label}</Link>
          </dd>
        </div>
      )}
    </>
  );
}
