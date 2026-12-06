/**
 * Every badge a profile can earn, as the interface knows it.
 *
 * The database holds what it must count (`public.badges`, migration 0147:
 * a slug, the family of rule and its threshold) and awards them; this list
 * holds what a person reads and sees: the name, the rule in words, the
 * frame and colours of the art and the picture in its middle. A unit test
 * holds the two lists to the same slugs and thresholds. A slug the build
 * does not know (added by a newer release) is left out wherever it is
 * drawn. `docs/architecture/badges.md` says how each family is counted.
 */

export type Tri = readonly [pt: string, en: string, es: string];

/** The sticker's outline, one per kind of thing a badge is about. */
export const BADGE_FRAMES = [
  "heart",
  "pentagon",
  "flower",
  "diamond",
  "hexagon",
  "shield",
  "seal",
] as const;
export type BadgeFrame = (typeof BADGE_FRAMES)[number];

/** The colour family of the rings. */
export const BADGE_TONES = [
  "rose",
  "sky",
  "lime",
  "amber",
  "violet",
  "teal",
  "coral",
  "gold",
  "magenta",
] as const;
export type BadgeTone = (typeof BADGE_TONES)[number];

/** The small drawing in the middle. */
export const BADGE_PICTURES = [
  "heart",
  "hearts",
  "starCard",
  "heartArrow",
  "people",
  "megaphone",
  "crown",
  "rings",
  "controller",
  "joystick",
  "medal",
  "map",
  "calendar",
  "hourglass",
  "pen",
  "scroll",
  "tiers",
  "bingo",
  "trophy",
  "camera",
  "clapper",
  "bubble",
  "gem",
  "brush",
  "number",
  "rocket",
] as const;
export type BadgePicture = (typeof BADGE_PICTURES)[number];

/**
 * How progress toward a badge is counted and said: a plain count, minutes
 * shown as hours, days as a member, or a one-off with no bar.
 */
export type BadgeUnit = "count" | "minutes" | "days" | "once";

export type BadgeDefinition = {
  slug: string;
  /** The database's family of rule (`public.badges.family`). */
  family: string;
  /** In the family's unit, as the database stores it. */
  threshold: number;
  unit: BadgeUnit;
  frame: BadgeFrame;
  tone: BadgeTone;
  picture: BadgePicture;
  /** Written over the picture: the years of an anniversary. */
  label?: string;
  name: Tri;
  /** How it is earned, in one line. */
  rule: Tri;
};

function anniversary(years: 1 | 2 | 3): BadgeDefinition {
  const plural = years > 1;
  return {
    slug: `member-${years}`,
    family: "tenure",
    threshold: years,
    unit: "days",
    frame: "hexagon",
    tone: "gold",
    picture: "number",
    label: String(years),
    name: [
      `${years} ${plural ? "anos" : "ano"} de uloggd`,
      `${years} ${plural ? "years" : "year"} on uloggd`,
      `${years} ${plural ? "años" : "año"} en uloggd`,
    ],
    rule: [
      `Está no uloggd há ${years} ${plural ? "anos" : "ano"}`,
      `Has been on uloggd for ${years} ${plural ? "years" : "year"}`,
      `Lleva ${years} ${plural ? "años" : "año"} en uloggd`,
    ],
  };
}

export const BADGES: readonly BadgeDefinition[] = [
  {
    slug: "likes-received-10",
    family: "likes_received",
    threshold: 10,
    unit: "count",
    frame: "heart",
    tone: "rose",
    picture: "heart",
    name: ["Primeiras curtidas", "First likes", "Primeros me gusta"],
    rule: [
      "Recebeu 10+ curtidas nas suas avaliações",
      "Received 10+ likes on your reviews",
      "Recibió 10+ me gusta en tus reseñas",
    ],
  },
  {
    slug: "likes-received-100",
    family: "likes_received",
    threshold: 100,
    unit: "count",
    frame: "heart",
    tone: "rose",
    picture: "hearts",
    name: ["Chuva de curtidas", "Shower of likes", "Lluvia de me gusta"],
    rule: [
      "Recebeu 100+ curtidas nas suas avaliações",
      "Received 100+ likes on your reviews",
      "Recibió 100+ me gusta en tus reseñas",
    ],
  },
  {
    slug: "review-liked-10",
    family: "review_likes",
    threshold: 10,
    unit: "count",
    frame: "heart",
    tone: "rose",
    picture: "starCard",
    name: ["Na mosca", "Bullseye", "En el blanco"],
    rule: [
      "Uma avaliação sua recebeu 10+ curtidas",
      "One of your reviews received 10+ likes",
      "Una de tus reseñas recibió 10+ me gusta",
    ],
  },
  {
    slug: "likes-given-50",
    family: "likes_given",
    threshold: 50,
    unit: "count",
    frame: "heart",
    tone: "coral",
    picture: "heartArrow",
    name: ["Coração aberto", "Big heart", "Corazón abierto"],
    rule: [
      "Curtiu 50+ avaliações e listas de outras pessoas",
      "Liked 50+ reviews and lists by other people",
      "Dio me gusta a 50+ reseñas y listas de otras personas",
    ],
  },
  {
    slug: "followers-3",
    family: "followers",
    threshold: 3,
    unit: "count",
    frame: "pentagon",
    tone: "sky",
    picture: "people",
    name: ["Primeiros fãs", "First fans", "Primeros fans"],
    rule: [
      "Ganhou 3+ seguidores",
      "Gained 3+ followers",
      "Consiguió 3+ seguidores",
    ],
  },
  {
    slug: "followers-25",
    family: "followers",
    threshold: 25,
    unit: "count",
    frame: "pentagon",
    tone: "sky",
    picture: "megaphone",
    name: ["Fã-clube", "Fan club", "Club de fans"],
    rule: [
      "Ganhou 25+ seguidores",
      "Gained 25+ followers",
      "Consiguió 25+ seguidores",
    ],
  },
  {
    slug: "followers-100",
    family: "followers",
    threshold: 100,
    unit: "count",
    frame: "pentagon",
    tone: "sky",
    picture: "crown",
    name: ["Multidão", "Crowd", "Multitud"],
    rule: [
      "Ganhou 100+ seguidores",
      "Gained 100+ followers",
      "Consiguió 100+ seguidores",
    ],
  },
  {
    slug: "mutuals-3",
    family: "mutuals",
    threshold: 3,
    unit: "count",
    frame: "pentagon",
    tone: "teal",
    picture: "rings",
    name: ["Player 2", "Player Two", "Jugador 2"],
    rule: [
      "Segue 3+ pessoas que também seguem você",
      "Follows 3+ people who follow you back",
      "Sigue a 3+ personas que también te siguen",
    ],
  },
  {
    slug: "played-10",
    family: "played",
    threshold: 10,
    unit: "count",
    frame: "flower",
    tone: "lime",
    picture: "controller",
    name: ["Aquecimento", "Warm-up", "Calentamiento"],
    rule: [
      "Marcou 10+ jogos como jogados",
      "Marked 10+ games as played",
      "Marcó 10+ juegos como jugados",
    ],
  },
  {
    slug: "played-50",
    family: "played",
    threshold: 50,
    unit: "count",
    frame: "flower",
    tone: "lime",
    picture: "joystick",
    name: ["Estante cheia", "Full shelf", "Estante llena"],
    rule: [
      "Marcou 50+ jogos como jogados",
      "Marked 50+ games as played",
      "Marcó 50+ juegos como jugados",
    ],
  },
  {
    slug: "played-250",
    family: "played",
    threshold: 250,
    unit: "count",
    frame: "flower",
    tone: "lime",
    picture: "medal",
    name: ["Lenda viva", "Living legend", "Leyenda viva"],
    rule: [
      "Marcou 250+ jogos como jogados",
      "Marked 250+ games as played",
      "Marcó 250+ juegos como jugados",
    ],
  },
  {
    slug: "journeys-25",
    family: "journeys",
    threshold: 25,
    unit: "count",
    frame: "flower",
    tone: "teal",
    picture: "map",
    name: ["Longa estrada", "Long road", "Largo camino"],
    rule: [
      "Concluiu 25+ jornadas",
      "Finished 25+ journeys",
      "Completó 25+ recorridos",
    ],
  },
  {
    slug: "streak-7",
    family: "streak",
    threshold: 7,
    unit: "count",
    frame: "diamond",
    tone: "amber",
    picture: "calendar",
    name: ["Semana cheia", "Full week", "Semana completa"],
    rule: [
      "Registrou sessões em 7 dias seguidos",
      "Logged sessions on 7 days in a row",
      "Registró sesiones 7 días seguidos",
    ],
  },
  {
    slug: "hours-100",
    family: "hours",
    threshold: 6000,
    unit: "minutes",
    frame: "diamond",
    tone: "amber",
    picture: "hourglass",
    name: ["Cem horas", "A hundred hours", "Cien horas"],
    rule: [
      "Registrou 100+ horas em sessões",
      "Logged 100+ hours in sessions",
      "Registró 100+ horas en sesiones",
    ],
  },
  {
    slug: "reviews-25",
    family: "reviews",
    threshold: 25,
    unit: "count",
    frame: "shield",
    tone: "violet",
    picture: "pen",
    name: ["Pena afiada", "Sharp quill", "Pluma afilada"],
    rule: [
      "Escreveu 25+ avaliações",
      "Wrote 25+ reviews",
      "Escribió 25+ reseñas",
    ],
  },
  {
    slug: "lists-5",
    family: "lists",
    threshold: 5,
    unit: "count",
    frame: "shield",
    tone: "violet",
    picture: "scroll",
    name: ["Curadoria", "Curator", "Curaduría"],
    rule: ["Criou 5+ listas", "Created 5+ lists", "Creó 5+ listas"],
  },
  {
    slug: "tierlists-3",
    family: "tierlists",
    threshold: 3,
    unit: "count",
    frame: "shield",
    tone: "violet",
    picture: "tiers",
    name: ["Do S ao F", "S to F", "De la S a la F"],
    rule: ["Criou 3+ tierlists", "Created 3+ tier lists", "Creó 3+ tier lists"],
  },
  {
    slug: "bingo-1",
    family: "bingo",
    threshold: 1,
    unit: "once",
    frame: "shield",
    tone: "magenta",
    picture: "bingo",
    name: ["Bingo!", "Bingo!", "¡Bingo!"],
    rule: [
      "Criou uma cartela de bingo",
      "Created a bingo card",
      "Creó un cartón de bingo",
    ],
  },
  {
    slug: "awards-1",
    family: "awards",
    threshold: 1,
    unit: "once",
    frame: "seal",
    tone: "gold",
    picture: "trophy",
    name: ["Noite de gala", "Gala night", "Noche de gala"],
    rule: [
      "Publicou uma premiação",
      "Published an awards edition",
      "Publicó una edición de premios",
    ],
  },
  {
    slug: "shots-25",
    family: "shots",
    threshold: 25,
    unit: "count",
    frame: "seal",
    tone: "teal",
    picture: "camera",
    name: ["Olho clínico", "Keen eye", "Ojo clínico"],
    rule: ["Publicou 25+ shots", "Posted 25+ shots", "Publicó 25+ shots"],
  },
  {
    slug: "clips-5",
    family: "clips",
    threshold: 5,
    unit: "count",
    frame: "seal",
    tone: "teal",
    picture: "clapper",
    name: [
      "Luz, câmera, ação",
      "Lights, camera, action",
      "Luces, cámara, acción",
    ],
    rule: ["Publicou 5+ clips", "Posted 5+ clips", "Publicó 5+ clips"],
  },
  {
    slug: "comments-50",
    family: "comments",
    threshold: 50,
    unit: "count",
    frame: "hexagon",
    tone: "coral",
    picture: "bubble",
    name: ["Papo bom", "Good talk", "Buena charla"],
    rule: [
      "Escreveu 50+ comentários",
      "Wrote 50+ comments",
      "Escribió 50+ comentarios",
    ],
  },
  {
    slug: "minerals-5",
    family: "minerals",
    threshold: 5,
    unit: "count",
    frame: "hexagon",
    tone: "sky",
    picture: "gem",
    name: ["Mão aberta", "Open hand", "Mano abierta"],
    rule: [
      "Enviou minérios para outras pessoas 5+ vezes",
      "Sent minerals to other people 5+ times",
      "Envió minerales a otras personas 5+ veces",
    ],
  },
  {
    slug: "studio-1",
    family: "studio",
    threshold: 1,
    unit: "once",
    frame: "hexagon",
    tone: "magenta",
    picture: "brush",
    name: ["Casa arrumada", "Home makeover", "Casa renovada"],
    rule: [
      "Publicou um perfil personalizado no Profile Studio",
      "Published a custom profile in Profile Studio",
      "Publicó un perfil personalizado en Profile Studio",
    ],
  },
  anniversary(1),
  anniversary(2),
  anniversary(3),
  {
    slug: "early-member",
    family: "early",
    threshold: 1,
    unit: "once",
    frame: "hexagon",
    tone: "violet",
    picture: "rocket",
    name: ["Desde o começo", "From the start", "Desde el principio"],
    rule: [
      "Entrou no uloggd antes de 2027",
      "Joined uloggd before 2027",
      "Se unió a uloggd antes de 2027",
    ],
  },
  // Missões (migration 0158): the mission streak's marks and the challenges
  // completed, each counted once when it is first reached.
  {
    slug: "mission-streak-7",
    family: "mission_streak",
    threshold: 7,
    unit: "count",
    frame: "seal",
    tone: "coral",
    picture: "calendar",
    name: ["Semana de missões", "Mission week", "Semana de misiones"],
    rule: [
      "Cumpriu missões em 7 dias seguidos",
      "Did missions on 7 days in a row",
      "Cumplió misiones 7 días seguidos",
    ],
  },
  {
    slug: "mission-streak-30",
    family: "mission_streak",
    threshold: 30,
    unit: "count",
    frame: "seal",
    tone: "coral",
    picture: "calendar",
    name: ["Mês de missões", "Mission month", "Mes de misiones"],
    rule: [
      "Cumpriu missões em 30 dias seguidos",
      "Did missions on 30 days in a row",
      "Cumplió misiones 30 días seguidos",
    ],
  },
  {
    slug: "mission-streak-100",
    family: "mission_streak",
    threshold: 100,
    unit: "count",
    frame: "seal",
    tone: "coral",
    picture: "calendar",
    name: [
      "Cem dias de missões",
      "A hundred mission days",
      "Cien días de misiones",
    ],
    rule: [
      "Cumpriu missões em 100 dias seguidos",
      "Did missions on 100 days in a row",
      "Cumplió misiones 100 días seguidos",
    ],
  },
  {
    slug: "weekly-challenges-1",
    family: "weekly_challenges",
    threshold: 1,
    unit: "count",
    frame: "shield",
    tone: "teal",
    picture: "trophy",
    name: ["Desafio aceito", "Challenge accepted", "Desafío aceptado"],
    rule: [
      "Completou um desafio da semana",
      "Completed a weekly challenge",
      "Completó un desafío de la semana",
    ],
  },
  {
    slug: "weekly-challenges-10",
    family: "weekly_challenges",
    threshold: 10,
    unit: "count",
    frame: "shield",
    tone: "teal",
    picture: "trophy",
    name: ["Dez semanas", "Ten weeks", "Diez semanas"],
    rule: [
      "Completou 10+ desafios da semana",
      "Completed 10+ weekly challenges",
      "Completó 10+ desafíos de la semana",
    ],
  },
  {
    slug: "monthly-challenges-1",
    family: "monthly_challenges",
    threshold: 1,
    unit: "count",
    frame: "shield",
    tone: "gold",
    picture: "crown",
    name: ["Mês vencido", "Month conquered", "Mes conquistado"],
    rule: [
      "Completou um desafio do mês",
      "Completed a monthly challenge",
      "Completó un desafío del mes",
    ],
  },
  {
    slug: "monthly-challenges-6",
    family: "monthly_challenges",
    threshold: 6,
    unit: "count",
    frame: "shield",
    tone: "gold",
    picture: "crown",
    name: ["Meio ano", "Half a year", "Medio año"],
    rule: [
      "Completou 6+ desafios do mês",
      "Completed 6+ monthly challenges",
      "Completó 6+ desafíos del mes",
    ],
  },
  {
    slug: "monthly-challenges-12",
    family: "monthly_challenges",
    threshold: 12,
    unit: "count",
    frame: "shield",
    tone: "gold",
    picture: "crown",
    name: ["Ano de desafios", "A year of challenges", "Año de desafíos"],
    rule: [
      "Completou 12+ desafios do mês",
      "Completed 12+ monthly challenges",
      "Completó 12+ desafíos del mes",
    ],
  },
];

const BY_SLUG = new Map(BADGES.map((badge) => [badge.slug, badge]));

/** The badge of a slug, or undefined for one this build does not know. */
export function findBadge(slug: string) {
  return BY_SLUG.get(slug);
}

/** The catalogue's order, for sorting what an answer lists. */
export function badgeOrder(slug: string) {
  const index = BADGES.findIndex((badge) => badge.slug === slug);
  return index < 0 ? BADGES.length : index;
}

/** The early-member badge's deadline, as the database counts it. */
export const EARLY_MEMBER_DEADLINE = Date.parse("2027-01-01T00:00:00-03:00");
