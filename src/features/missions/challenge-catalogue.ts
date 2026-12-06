import type { Tri } from "@/features/missions/mission-catalogue";
import { genreName } from "@/features/profile/genre-names";

/**
 * What a weekly or monthly challenge counts, as the interface says it.
 *
 * The database holds the calendar (`public.mission_challenges`, migration
 * 0158: the period, the kind and the goal) and counts the progress; the words
 * are made here from the kind, the goal and the period, so a new week needs
 * no new text. A kind this build does not know is left out wherever it would
 * be drawn. A unit test holds the kinds to the database's list.
 */

export const CHALLENGE_KINDS = [
  "COMPLETE_GAMES",
  "COMPLETE_DAYS",
  "SESSIONS",
  "REVIEWS",
  "CURATED",
  "GENRE",
] as const;
export type ChallengeKind = (typeof CHALLENGE_KINDS)[number];

export type ChallengePeriod = "WEEK" | "MONTH";

export function isChallengeKind(kind: string): kind is ChallengeKind {
  return (CHALLENGE_KINDS as readonly string[]).includes(kind);
}

const WITHIN: Record<ChallengePeriod, Tri> = {
  WEEK: ["nesta semana", "this week", "esta semana"],
  MONTH: ["neste mês", "this month", "este mes"],
};

/** "1 jogo", "3 jogos": the noun after a count, in each language. */
function count(n: number, one: Tri, many: Tri): Tri {
  const words = n === 1 ? one : many;
  return [`${n} ${words[0]}`, `${n} ${words[1]}`, `${n} ${words[2]}`];
}

/**
 * The challenge's name and rule, or null for a kind this build does not
 * know.
 */
export function challengeText(
  kind: string,
  goal: number,
  period: ChallengePeriod,
  /** A GENRE challenge's genre, as the catalogue names it. */
  genre: string | null = null,
): { name: Tri; rule: Tri } | null {
  if (!isChallengeKind(kind)) return null;
  const within = WITHIN[period];
  if (kind === "GENRE") {
    if (!genre) return null;
    const named: Tri = [
      genreName(genre, "pt-BR"),
      genreName(genre, "en"),
      genreName(genre, "es"),
    ];
    const games = count(
      goal,
      ["jogo", "game", "juego"],
      ["jogos", "games", "juegos"],
    );
    return {
      name: [
        `Zere ${games[0]} de ${named[0]}`,
        `Finish ${games[1]}: ${named[1]}`,
        `Termina ${games[2]} de ${named[2]}`,
      ],
      rule: [
        `Marque como zerado ${within[0]} ${games[0]} do gênero ${named[0]}, como o catálogo o classifica. Pode levar até uma hora para contar.`,
        `Mark ${games[1]} of the ${named[1]} genre as finished ${within[1]}, as the catalogue classifies it. It can take up to an hour to count.`,
        `Marca como terminado ${within[2]} ${games[2]} del género ${named[2]}, según lo clasifica el catálogo. Puede tardar hasta una hora en contar.`,
      ],
    };
  }
  if (kind === "COMPLETE_GAMES") {
    const games = count(
      goal,
      ["jogo", "game", "juego"],
      ["jogos", "games", "juegos"],
    );
    return {
      name: [`Zere ${games[0]}`, `Finish ${games[1]}`, `Termina ${games[2]}`],
      rule: [
        `Marque ${games[0]} como zerado ${within[0]}. Cada jogo conta uma vez só.`,
        `Mark ${games[1]} as finished ${within[1]}. Each game counts once.`,
        `Marca ${games[2]} como terminado ${within[2]}. Cada juego cuenta una sola vez.`,
      ],
    };
  }
  const days = count(goal, ["dia", "day", "día"], ["dias", "days", "días"]);
  if (kind === "COMPLETE_DAYS")
    return {
      name: [
        `${days[0]} ${goal === 1 ? "completo" : "completos"}`,
        `${days[1]} complete`,
        `${days[2]} ${goal === 1 ? "completo" : "completos"}`,
      ],
      rule: [
        `Cumpra as três missões do dia em ${days[0]} ${within[0]}.`,
        `Do all three of the day's missions on ${days[1]} ${within[1]}.`,
        `Cumple las tres misiones del día en ${days[2]} ${within[2]}.`,
      ],
    };
  if (kind === "SESSIONS")
    return {
      name: [`Jogue em ${days[0]}`, `Play on ${days[1]}`, `Juega ${days[2]}`],
      rule: [
        `Registre sessões no diário em ${days[0]} diferentes ${within[0]}.`,
        `Log journal sessions on ${days[1]} ${within[1]}.`,
        `Registra sesiones en el diario en ${days[2]} distintos ${within[2]}.`,
      ],
    };
  const reviews = count(
    goal,
    ["avaliação", "review", "reseña"],
    ["avaliações", "reviews", "reseñas"],
  );
  if (kind === "REVIEWS")
    return {
      name: [
        `Escreva ${reviews[0]}`,
        `Write ${reviews[1]}`,
        `Escribe ${reviews[2]}`,
      ],
      rule: [
        `De jogos diferentes, com pelo menos 80 caracteres, ${within[0]}.`,
        `Of different games, at least 80 characters each, ${within[1]}.`,
        `De juegos distintos, con al menos 80 caracteres, ${within[2]}.`,
      ],
    };
  const games = count(
    goal,
    ["jogo", "game", "juego"],
    ["jogos", "games", "juegos"],
  );
  return {
    name: [
      `Jogue ${games[0]} da seleção`,
      `Play ${games[1]} from the selection`,
      `Juega ${games[2]} de la selección`,
    ],
    rule: [
      `Registre sessões de ${games[0]} da seleção ${within[0]}.`,
      `Log sessions of ${games[1]} from the selection ${within[1]}.`,
      `Registra sesiones de ${games[2]} de la selección ${within[2]}.`,
    ],
  };
}

/** What a reward is for, in the reader's three languages. */
export function rewardSourceText(
  source: "challenge" | "streak",
  mark: number | null,
  period: ChallengePeriod | null,
): Tri {
  if (source === "streak")
    return [
      `Sequência de ${mark} dias`,
      `${mark}-day streak`,
      `Racha de ${mark} días`,
    ];
  return period === "MONTH"
    ? ["Desafio do mês", "Monthly challenge", "Desafío del mes"]
    : ["Desafio da semana", "Weekly challenge", "Desafío de la semana"];
}
