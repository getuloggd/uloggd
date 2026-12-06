/**
 * Every mission a day can draw, as the interface knows it.
 *
 * The database holds what it must count (`public.missions`, migration
 * 0156: a slug, the family of action that counts and the goal) and records
 * it; this list holds what a person reads: the name, the rule in words and
 * where to go to do it. A unit test holds the two lists to the same slugs,
 * families and goals. A slug the build does not know (added by a newer
 * release) is left out wherever it is drawn. `docs/architecture/missions.md`
 * says how each family is detected.
 */

export type Tri = readonly [pt: string, en: string, es: string];

/** The database's family of action (`public.missions.family`). */
export type MissionFamily =
  | "log_session"
  | "add_game"
  | "rate_game"
  | "add_to_list"
  | "write_review"
  | "share_shot";

/** The page a mission's "Fazer" leads to, under the reader's language. */
export type MissionPlace = "library" | "search" | "lists" | "review" | "shot";

export type MissionDefinition = {
  slug: string;
  family: MissionFamily;
  /** How many distinct targets in a day complete it. */
  goal: number;
  place: MissionPlace;
  name: Tri;
  rule: Tri;
};

export const MISSIONS: readonly MissionDefinition[] = [
  {
    slug: "log-session",
    family: "log_session",
    goal: 1,
    place: "library",
    name: ["Registre uma sessão", "Log a session", "Registra una sesión"],
    rule: [
      "Anote no diário uma sessão de qualquer jogo. Vale a data em que você registra, não a da sessão.",
      "Write a session of any game in your journal. What counts is the day you log it, not the day it says.",
      "Anota en el diario una sesión de cualquier juego. Cuenta el día en que la registras, no el de la sesión.",
    ],
  },
  {
    slug: "add-game",
    family: "add_game",
    goal: 1,
    place: "search",
    name: ["Adicione um jogo", "Add a game", "Agrega un juego"],
    rule: [
      "Coloque um jogo novo na sua biblioteca. Importações não contam.",
      "Put a new game in your library. Imports do not count.",
      "Pon un juego nuevo en tu biblioteca. Las importaciones no cuentan.",
    ],
  },
  {
    slug: "rate-game",
    family: "rate_game",
    goal: 1,
    place: "library",
    name: ["Dê uma nota", "Rate a game", "Califica un juego"],
    rule: [
      "Dê ou mude a nota de um jogo, direto no card ou numa avaliação.",
      "Give or change a game's rating, on its card or in a review.",
      "Da o cambia la nota de un juego, en su tarjeta o en una reseña.",
    ],
  },
  {
    slug: "add-to-list",
    family: "add_to_list",
    goal: 1,
    place: "lists",
    name: ["Adicione a uma lista", "Add to a list", "Agrega a una lista"],
    rule: [
      "Coloque um jogo numa lista ou numa cartela de bingo.",
      "Put a game on a list or a bingo card.",
      "Pon un juego en una lista o en un cartón de bingo.",
    ],
  },
  {
    slug: "write-review",
    family: "write_review",
    goal: 1,
    place: "review",
    name: ["Escreva uma avaliação", "Write a review", "Escribe una reseña"],
    rule: [
      "Publique uma avaliação de pelo menos 80 caracteres sobre um jogo.",
      "Publish a review of at least 80 characters about a game.",
      "Publica una reseña de al menos 80 caracteres sobre un juego.",
    ],
  },
  {
    slug: "share-shot",
    family: "share_shot",
    goal: 1,
    place: "shot",
    name: ["Publique um shot", "Share a shot", "Publica una captura"],
    rule: [
      "Coloque um shot ou um clipe de um jogo na sua Galeria.",
      "Put a shot or a clip of a game in your Galeria.",
      "Pon una captura o un clip de un juego en tu Galeria.",
    ],
  },
];

const BY_SLUG = new Map(MISSIONS.map((mission) => [mission.slug, mission]));

export function findMission(slug: string) {
  return BY_SLUG.get(slug) ?? null;
}

/**
 * Where a mission is done, in the reader's language: a review and a shot
 * start from the search, as the header's Criar menu starts them.
 */
export function missionHref(lang: string, place: MissionPlace) {
  if (place === "review") return `/${lang}/search?create=review`;
  if (place === "shot") return `/${lang}/search?create=screenshot`;
  return `/${lang}/${place}`;
}
