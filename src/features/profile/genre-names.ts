import { tri, type UiLang } from "@/shared/i18n/ui-text";

type Tri = readonly [pt: string, en: string, es: string];

/**
 * IGDB's genres in the reader's language. The catalogue names them in
 * English, from a small fixed set; a profile in Portuguese or Spanish read
 * "Adventure" and "Shooter" beside words of its own. Keyed by the
 * catalogue's name, exactly as it answers it. A genre the catalogue adds
 * later, and this list does not know, keeps the catalogue's name.
 *
 * An abbreviation the genre is known by stays in parentheses at the end,
 * which is what the genre chart shortens a name to around its drawing.
 */
const GENRE_NAMES: Record<string, Tri> = {
  "Point-and-click": ["Point-and-click", "Point-and-click", "Point-and-click"],
  Fighting: ["Luta", "Fighting", "Lucha"],
  Shooter: ["Tiro", "Shooter", "Disparos"],
  Music: ["Música", "Music", "Música"],
  Platform: ["Plataforma", "Platform", "Plataformas"],
  Puzzle: ["Quebra-cabeça", "Puzzle", "Puzles"],
  Racing: ["Corrida", "Racing", "Carreras"],
  "Real Time Strategy (RTS)": [
    "Estratégia em tempo real (RTS)",
    "Real-time strategy (RTS)",
    "Estrategia en tiempo real (RTS)",
  ],
  "Role-playing (RPG)": ["RPG", "Role-playing (RPG)", "Rol (RPG)"],
  Simulator: ["Simulação", "Simulator", "Simulación"],
  Sport: ["Esporte", "Sport", "Deportes"],
  Strategy: ["Estratégia", "Strategy", "Estrategia"],
  "Turn-based strategy (TBS)": [
    "Estratégia por turnos (TBS)",
    "Turn-based strategy (TBS)",
    "Estrategia por turnos (TBS)",
  ],
  Tactical: ["Tático", "Tactical", "Táctico"],
  "Hack and slash/Beat 'em up": [
    "Hack and slash/Beat 'em up",
    "Hack and slash/Beat 'em up",
    "Hack and slash/Beat 'em up",
  ],
  "Quiz/Trivia": ["Quiz/Perguntas", "Quiz/Trivia", "Quiz/Preguntas"],
  Pinball: ["Pinball", "Pinball", "Pinball"],
  Adventure: ["Aventura", "Adventure", "Aventura"],
  Indie: ["Indie", "Indie", "Indie"],
  // The catalogue's genre of that name, not a feature of the site.
  Arcade: ["Arcade", "Arcade", "Arcade"],
  "Visual Novel": ["Visual novel", "Visual novel", "Novela visual"],
  "Card & Board Game": [
    "Cartas e tabuleiro",
    "Card and board game",
    "Cartas y tablero",
  ],
  MOBA: ["MOBA", "MOBA", "MOBA"],
};

/** A catalogue genre's name in the reader's language, or as the catalogue gave it. */
export function genreName(name: string, lang: UiLang) {
  const names = GENRE_NAMES[name.trim()];
  return names ? tri(lang, ...names) : name;
}
