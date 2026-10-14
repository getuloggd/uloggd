import type { ArcadeTag } from "@/features/arcade/contracts";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The store's tags in words, [pt-BR, en, es]. The list is fixed
 * (`ARCADE_TAGS`, the database's `private.arcade_tags()`), so every tag has
 * its name in all three languages here, and a tag added to the list without
 * one is a type error. A plain module that imports the list only as a type:
 * the directory's cards also render on the client, and the contracts' value
 * import would bring zod into the directory's bundle with them.
 */
const TAG_LABELS: Record<ArcadeTag, [string, string, string]> = {
  action: ["Ação", "Action", "Acción"],
  adventure: ["Aventura", "Adventure", "Aventura"],
  arcade: ["Arcade", "Arcade", "Arcade"],
  board: ["Tabuleiro", "Board game", "Juego de mesa"],
  card: ["Cartas", "Card game", "Cartas"],
  casual: ["Casual", "Casual", "Casual"],
  educational: ["Educativo", "Educational", "Educativo"],
  fighting: ["Luta", "Fighting", "Lucha"],
  horror: ["Terror", "Horror", "Terror"],
  idle: ["Idle", "Idle", "Idle"],
  music: ["Música", "Music", "Música"],
  platformer: ["Plataforma", "Platformer", "Plataformas"],
  puzzle: ["Quebra-cabeça", "Puzzle", "Puzles"],
  racing: ["Corrida", "Racing", "Carreras"],
  retro: ["Retrô", "Retro", "Retro"],
  rhythm: ["Ritmo", "Rhythm", "Ritmo"],
  roguelike: ["Roguelike", "Roguelike", "Roguelike"],
  rpg: ["RPG", "RPG", "RPG"],
  sandbox: ["Sandbox", "Sandbox", "Sandbox"],
  shooter: ["Tiro", "Shooter", "Disparos"],
  simulation: ["Simulação", "Simulation", "Simulación"],
  sports: ["Esportes", "Sports", "Deportes"],
  strategy: ["Estratégia", "Strategy", "Estrategia"],
  "tower-defense": ["Tower defense", "Tower defense", "Tower defense"],
  trivia: ["Quiz", "Trivia", "Preguntas y respuestas"],
  "visual-novel": ["Romance visual", "Visual novel", "Novela visual"],
  word: ["Palavras", "Word game", "Palabras"],
};

export function isArcadeTag(value: string): value is ArcadeTag {
  return Object.hasOwn(TAG_LABELS, value);
}

/**
 * A tag's name in the reader's language. A tag this build does not know (a
 * newer list on the server during a deploy) reads as itself rather than as
 * nothing.
 */
export function arcadeTagLabel(tag: string, lang: UiLang) {
  if (!isArcadeTag(tag)) return tag;
  const [pt, en, es] = TAG_LABELS[tag];
  return tri(lang, pt, en, es);
}
