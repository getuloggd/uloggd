/**
 * Every badge a profile can earn, as the interface knows it.
 *
 * The database holds what it must count (`public.badges`, migrations 0147,
 * 0158 and 0162: a slug, the family of rule and its threshold) and awards
 * them; this list holds what a person reads and sees: the name, the rule in
 * words, the frame and colours of the art, the picture in its middle and,
 * for a rung of a family's ladder, its place on the ladder and the number on
 * its ribbon. A unit test holds the two lists to the same slugs and
 * thresholds. A slug the build does not know (added by a newer release) is
 * left out wherever it is drawn. `docs/architecture/badges.md` says how each
 * family is counted.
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
  "star",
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
  "heartSpark",
  "star",
  "bolt",
  "flame",
  "thumb",
  "gift",
  "group",
  "ticket",
  "planet",
  "chat",
  "home",
  "puzzle",
  "link",
  "globe",
  "flag",
  "cartridge",
  "arcade",
  "gauge",
  "gavel",
  "compass",
  "backpack",
  "mountain",
  "infinity",
  "clock",
  "moon",
  "sun",
  "sunpath",
  "paper",
  "inkwell",
  "book",
  "laurel",
  "bookmark",
  "cards",
  "podium",
  "sTile",
  "bingoBall",
  "envelope",
  "photo",
  "photos",
  "easel",
  "play",
  "film",
  "popcorn",
  "quote",
  "mic",
  "gems",
  "chest",
  "target",
  "checklist",
  "bag",
  "frameRing",
  "plug",
  "box",
  "code",
  "key",
  "idCard",
  "folder",
  "owl",
  "mystery",
] as const;
export type BadgePicture = (typeof BADGE_PICTURES)[number];

/**
 * How far up its family's ladder a badge is, which decides the ornaments
 * around its art: 1 is a first step (none), 2 a star, 3 three stars, 4 a
 * laurel as well, 5 the top of a ladder (rays behind it too).
 */
export type BadgeTier = 1 | 2 | 3 | 4 | 5;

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
  /** Its place on its family's ladder; a badge on no ladder has none. */
  tier?: BadgeTier;
  /** The ribbon under the art: the rung's number ("25", "100h"). */
  banner?: string;
  name: Tri;
  /** How it is earned, in one line. */
  rule: Tri;
  /**
   * A secret badge's hint: until it is earned, the badge is drawn as a
   * mystery, named only as a secret, with this line instead of its rule.
   */
  secret?: Tri;
};

/** A number as each language writes it: 1.000, 1,000, 1.000. */
function amount(value: number): Tri {
  const grouped = (separator: string) =>
    String(value).replace(/\B(?=(\d{3})+(?!\d))/g, separator);
  return [grouped("."), grouped(","), grouped(".")];
}

type Rung = {
  /** In the unit a person reads: hours for the hours, not minutes. */
  at: number;
  tier: BadgeTier;
  picture: BadgePicture;
  name: Tri;
  /** For a rung whose number reads badly in the family's sentence. */
  rule?: Tri;
  unit?: BadgeUnit;
};

type Ladder = {
  /** The slug's start: `followers` makes followers-3, followers-10. */
  prefix: string;
  family: string;
  frame: BadgeFrame;
  tone: BadgeTone;
  unit?: BadgeUnit;
  /** Database units per rung unit: 60 minutes to the hour. */
  scale?: number;
  /** After the number on the ribbon: "h" for hours. */
  suffix?: string;
  rule: (n: Tri) => Tri;
};

/** A family's badges, one per rung, from the first step to the top. */
function ladder(spec: Ladder, rungs: readonly Rung[]): BadgeDefinition[] {
  return rungs.map((rung) => ({
    slug: `${spec.prefix}-${rung.at}`,
    family: spec.family,
    threshold: rung.at * (spec.scale ?? 1),
    unit: rung.unit ?? spec.unit ?? "count",
    frame: spec.frame,
    tone: spec.tone,
    picture: rung.picture,
    tier: rung.tier,
    banner: `${rung.at}${spec.suffix ?? ""}`,
    name: rung.name,
    rule: rung.rule ?? spec.rule(amount(rung.at)),
  }));
}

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
  ...ladder(
    {
      prefix: "likes-received",
      family: "likes_received",
      frame: "heart",
      tone: "rose",
      rule: ([pt, en, es]) => [
        `Recebeu ${pt}+ curtidas nas suas avaliações`,
        `Received ${en}+ likes on your reviews`,
        `Recibió ${es}+ me gusta en tus reseñas`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "heartSpark",
        name: ["Primeiro coração", "First heart", "Primer corazón"],
        rule: [
          "Recebeu a primeira curtida numa avaliação",
          "Got the first like on one of your reviews",
          "Recibió el primer me gusta en una reseña",
        ],
      },
      {
        at: 10,
        tier: 2,
        picture: "heart",
        name: ["Primeiras curtidas", "First likes", "Primeros me gusta"],
      },
      {
        at: 100,
        tier: 3,
        picture: "hearts",
        name: ["Chuva de curtidas", "Shower of likes", "Lluvia de me gusta"],
      },
      {
        at: 500,
        tier: 5,
        picture: "star",
        name: [
          "Xodó da comunidade",
          "Community darling",
          "Favorito de la comunidad",
        ],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "review-liked",
      family: "review_likes",
      frame: "heart",
      tone: "rose",
      rule: ([pt, en, es]) => [
        `Uma avaliação sua recebeu ${pt}+ curtidas`,
        `One of your reviews received ${en}+ likes`,
        `Una de tus reseñas recibió ${es}+ me gusta`,
      ],
    },
    [
      {
        at: 10,
        tier: 2,
        picture: "starCard",
        name: ["Na mosca", "Bullseye", "En el blanco"],
      },
      {
        at: 25,
        tier: 3,
        picture: "bolt",
        name: ["Viralizou", "Gone viral", "Se hizo viral"],
      },
      {
        at: 50,
        tier: 5,
        picture: "flame",
        name: ["Em chamas", "On fire", "En llamas"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "likes-given",
      family: "likes_given",
      frame: "heart",
      tone: "coral",
      rule: ([pt, en, es]) => [
        `Curtiu ${pt}+ avaliações e listas de outras pessoas`,
        `Liked ${en}+ reviews and lists by other people`,
        `Dio me gusta a ${es}+ reseñas y listas de otras personas`,
      ],
    },
    [
      {
        at: 10,
        tier: 1,
        picture: "thumb",
        name: ["Joinha", "Thumbs up", "Pulgar arriba"],
      },
      {
        at: 50,
        tier: 2,
        picture: "heartArrow",
        name: ["Coração aberto", "Big heart", "Corazón abierto"],
      },
      {
        at: 250,
        tier: 4,
        picture: "gift",
        name: ["Fã de carteirinha", "Superfan", "Superfán"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "followers",
      family: "followers",
      frame: "pentagon",
      tone: "sky",
      rule: ([pt, en, es]) => [
        `Ganhou ${pt}+ seguidores`,
        `Gained ${en}+ followers`,
        `Consiguió ${es}+ seguidores`,
      ],
    },
    [
      {
        at: 3,
        tier: 1,
        picture: "people",
        name: ["Primeiros fãs", "First fans", "Primeros fans"],
      },
      {
        at: 10,
        tier: 1,
        picture: "group",
        name: ["Turminha", "Squad", "Pandilla"],
      },
      {
        at: 25,
        tier: 2,
        picture: "megaphone",
        name: ["Fã-clube", "Fan club", "Club de fans"],
      },
      {
        at: 100,
        tier: 3,
        picture: "crown",
        name: ["Multidão", "Crowd", "Multitud"],
      },
      {
        at: 250,
        tier: 3,
        picture: "ticket",
        name: ["Ingressos esgotados", "Sold out", "Entradas agotadas"],
      },
      {
        at: 500,
        tier: 4,
        picture: "star",
        name: ["Estrela em ascensão", "Rising star", "Estrella en ascenso"],
      },
      {
        at: 1000,
        tier: 5,
        picture: "planet",
        name: ["Fenômeno", "Phenomenon", "Fenómeno"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "mutuals",
      family: "mutuals",
      frame: "pentagon",
      tone: "teal",
      rule: ([pt, en, es]) => [
        `Segue ${pt}+ pessoas que também seguem você`,
        `Follows ${en}+ people who follow you back`,
        `Sigue a ${es}+ personas que también te siguen`,
      ],
    },
    [
      {
        at: 3,
        tier: 1,
        picture: "rings",
        name: ["Player 2", "Player Two", "Jugador 2"],
      },
      {
        at: 10,
        tier: 2,
        picture: "chat",
        name: ["Panelinha", "Inner circle", "Círculo íntimo"],
      },
      {
        at: 50,
        tier: 4,
        picture: "home",
        name: ["Grande família", "Big family", "Gran familia"],
      },
    ],
  ),
  // Collaborating on other people's lists (migration 0162): the different
  // owners, so many lists of one friend count once.
  ...ladder(
    {
      prefix: "collabs",
      family: "collabs",
      frame: "hexagon",
      tone: "teal",
      rule: ([pt, en, es]) => [
        `Colaborou em listas de ${pt}+ pessoas diferentes`,
        `Collaborated on lists by ${en}+ different people`,
        `Colaboró en listas de ${es}+ personas distintas`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "puzzle",
        name: ["Trabalho em equipe", "Teamwork", "Trabajo en equipo"],
        rule: [
          "Colaborou na lista de outra pessoa",
          "Collaborated on someone else's list",
          "Colaboró en la lista de otra persona",
        ],
      },
      {
        at: 3,
        tier: 2,
        picture: "link",
        name: ["Mãos à obra", "Many hands", "Manos a la obra"],
      },
      {
        at: 10,
        tier: 4,
        picture: "globe",
        name: ["Rede de contatos", "Networker", "Red de contactos"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "played",
      family: "played",
      frame: "flower",
      tone: "lime",
      rule: ([pt, en, es]) => [
        `Marcou ${pt}+ jogos como jogados`,
        `Marked ${en}+ games as played`,
        `Marcó ${es}+ juegos como jugados`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "flag",
        name: ["Player 1", "Player One", "Jugador 1"],
        rule: [
          "Marcou um jogo como jogado",
          "Marked a game as played",
          "Marcó un juego como jugado",
        ],
      },
      {
        at: 10,
        tier: 1,
        picture: "controller",
        name: ["Aquecimento", "Warm-up", "Calentamiento"],
      },
      {
        at: 25,
        tier: 2,
        picture: "cartridge",
        name: [
          "Pegando o jeito",
          "Getting the hang of it",
          "Agarrando el ritmo",
        ],
      },
      {
        at: 50,
        tier: 2,
        picture: "joystick",
        name: ["Estante cheia", "Full shelf", "Estante llena"],
      },
      {
        at: 100,
        tier: 3,
        picture: "arcade",
        name: ["Centenário", "Centurion", "Centenario"],
      },
      {
        at: 250,
        tier: 4,
        picture: "medal",
        name: ["Lenda viva", "Living legend", "Leyenda viva"],
      },
      {
        at: 500,
        tier: 4,
        picture: "crown",
        name: ["Mestre dos jogos", "Game master", "Maestro del juego"],
      },
      {
        at: 1000,
        tier: 5,
        picture: "trophy",
        name: ["Hall da fama", "Hall of fame", "Salón de la fama"],
      },
    ],
  ),
  // Games rated in the library (migration 0162), read under the library's
  // visibility like the played games.
  ...ladder(
    {
      prefix: "rated",
      family: "ratings",
      frame: "star",
      tone: "gold",
      rule: ([pt, en, es]) => [
        `Deu nota a ${pt}+ jogos`,
        `Rated ${en}+ games`,
        `Puntuó ${es}+ juegos`,
      ],
    },
    [
      {
        at: 10,
        tier: 1,
        picture: "gauge",
        name: ["Primeiras notas", "First scores", "Primeras notas"],
      },
      {
        at: 100,
        tier: 3,
        picture: "gavel",
        name: ["Jurado", "Judge", "Jurado"],
      },
      {
        at: 500,
        tier: 5,
        picture: "megaphone",
        name: ["Voz da crítica", "Voice of the critics", "Voz de la crítica"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "journeys",
      family: "journeys",
      frame: "flower",
      tone: "teal",
      rule: ([pt, en, es]) => [
        `Concluiu ${pt}+ jornadas`,
        `Finished ${en}+ journeys`,
        `Completó ${es}+ recorridos`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "compass",
        name: ["Primeira jornada", "First journey", "Primer recorrido"],
        rule: [
          "Concluiu uma jornada",
          "Finished a journey",
          "Completó un recorrido",
        ],
      },
      {
        at: 5,
        tier: 2,
        picture: "backpack",
        name: ["Mochila nas costas", "Backpacker", "Mochila al hombro"],
      },
      {
        at: 25,
        tier: 3,
        picture: "map",
        name: ["Longa estrada", "Long road", "Largo camino"],
      },
      {
        at: 100,
        tier: 5,
        picture: "mountain",
        name: ["Cume", "Summit", "Cumbre"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "streak",
      family: "streak",
      frame: "diamond",
      tone: "amber",
      rule: ([pt, en, es]) => [
        `Registrou sessões em ${pt} dias seguidos`,
        `Logged sessions on ${en} days in a row`,
        `Registró sesiones ${es} días seguidos`,
      ],
    },
    [
      {
        at: 3,
        tier: 1,
        picture: "flame",
        name: ["Três seguidos", "Hat trick", "Tres seguidos"],
      },
      {
        at: 7,
        tier: 2,
        picture: "calendar",
        name: ["Semana cheia", "Full week", "Semana completa"],
      },
      {
        at: 30,
        tier: 3,
        picture: "bolt",
        name: ["Imparável", "Unstoppable", "Imparable"],
      },
      {
        at: 100,
        tier: 5,
        picture: "infinity",
        name: ["Sem fim", "Endless", "Sin fin"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "hours",
      family: "hours",
      frame: "diamond",
      tone: "amber",
      unit: "minutes",
      scale: 60,
      suffix: "h",
      rule: ([pt, en, es]) => [
        `Registrou ${pt}+ horas em sessões`,
        `Logged ${en}+ hours in sessions`,
        `Registró ${es}+ horas en sesiones`,
      ],
    },
    [
      {
        at: 10,
        tier: 1,
        picture: "clock",
        name: ["Dez horas", "Ten hours", "Diez horas"],
      },
      {
        at: 100,
        tier: 2,
        picture: "hourglass",
        name: ["Cem horas", "A hundred hours", "Cien horas"],
      },
      {
        at: 500,
        tier: 3,
        picture: "moon",
        name: ["Noites em claro", "All-nighters", "Noches en vela"],
      },
      {
        at: 1000,
        tier: 4,
        picture: "rocket",
        name: ["Mil horas", "A thousand hours", "Mil horas"],
      },
      {
        at: 2500,
        tier: 5,
        picture: "trophy",
        name: ["Vida de gamer", "Gamer for life", "Gamer de por vida"],
      },
    ],
  ),
  // Months with a session or a review (migration 0162), by when it was
  // written, so they take real time.
  ...ladder(
    {
      prefix: "active-months",
      family: "active_months",
      frame: "diamond",
      tone: "sky",
      rule: ([pt, en, es]) => [
        `Registrou sessões ou avaliações em ${pt} meses diferentes`,
        `Logged sessions or reviews in ${en} different months`,
        `Registró sesiones o reseñas en ${es} meses distintos`,
      ],
    },
    [
      {
        at: 6,
        tier: 2,
        picture: "sun",
        name: [
          "Meia volta ao Sol",
          "Half a lap around the sun",
          "Media vuelta al sol",
        ],
      },
      {
        at: 12,
        tier: 3,
        picture: "sunpath",
        name: ["Volta ao Sol", "Around the sun", "Vuelta al sol"],
      },
      {
        at: 24,
        tier: 5,
        picture: "medal",
        name: ["Velha guarda", "Old guard", "Vieja guardia"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "reviews",
      family: "reviews",
      frame: "shield",
      tone: "violet",
      rule: ([pt, en, es]) => [
        `Escreveu ${pt}+ avaliações`,
        `Wrote ${en}+ reviews`,
        `Escribió ${es}+ reseñas`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "paper",
        name: ["Primeira avaliação", "First review", "Primera reseña"],
        rule: [
          "Escreveu uma avaliação",
          "Wrote a review",
          "Escribió una reseña",
        ],
      },
      {
        at: 5,
        tier: 2,
        picture: "inkwell",
        name: ["Pegou gosto", "Hooked", "Le agarró el gusto"],
      },
      {
        at: 25,
        tier: 3,
        picture: "pen",
        name: ["Pena afiada", "Sharp quill", "Pluma afilada"],
      },
      {
        at: 100,
        tier: 4,
        picture: "book",
        name: ["Cronista", "Chronicler", "Cronista"],
      },
      {
        at: 250,
        tier: 5,
        picture: "laurel",
        name: ["Crítica consagrada", "Acclaimed critic", "Crítica consagrada"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "lists",
      family: "lists",
      frame: "shield",
      tone: "violet",
      rule: ([pt, en, es]) => [
        `Criou ${pt}+ listas`,
        `Created ${en}+ lists`,
        `Creó ${es}+ listas`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "bookmark",
        name: ["Primeira lista", "First list", "Primera lista"],
        rule: ["Criou uma lista", "Created a list", "Creó una lista"],
      },
      {
        at: 5,
        tier: 2,
        picture: "scroll",
        name: ["Curadoria", "Curator", "Curaduría"],
      },
      {
        at: 25,
        tier: 4,
        picture: "cards",
        name: ["Arquivista", "Archivist", "Archivista"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "tierlists",
      family: "tierlists",
      frame: "shield",
      tone: "violet",
      rule: ([pt, en, es]) => [
        `Criou ${pt}+ tierlists`,
        `Created ${en}+ tier lists`,
        `Creó ${es}+ tier lists`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "podium",
        name: ["Primeiro ranking", "First ranking", "Primer ranking"],
        rule: [
          "Criou uma tierlist",
          "Created a tier list",
          "Creó una tier list",
        ],
      },
      {
        at: 3,
        tier: 2,
        picture: "tiers",
        name: ["Do S ao F", "S to F", "De la S a la F"],
      },
      {
        at: 10,
        tier: 4,
        picture: "sTile",
        name: ["Tier S", "S tier", "Tier S"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "bingo",
      family: "bingo",
      frame: "shield",
      tone: "magenta",
      rule: ([pt, en, es]) => [
        `Criou ${pt}+ cartelas de bingo`,
        `Created ${en}+ bingo cards`,
        `Creó ${es}+ cartones de bingo`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        unit: "once",
        picture: "bingo",
        name: ["Bingo!", "Bingo!", "¡Bingo!"],
        rule: [
          "Criou uma cartela de bingo",
          "Created a bingo card",
          "Creó un cartón de bingo",
        ],
      },
      {
        at: 5,
        tier: 3,
        picture: "bingoBall",
        name: ["Cartela cheia", "Full house", "Cartón lleno"],
      },
    ],
  ),
  // Awards count the different years of the published editions (0162).
  ...ladder(
    {
      prefix: "awards",
      family: "awards",
      frame: "seal",
      tone: "gold",
      rule: ([pt, en, es]) => [
        `Publicou premiações de ${pt} anos diferentes`,
        `Published awards for ${en} different years`,
        `Publicó premios de ${es} años distintos`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        unit: "once",
        picture: "trophy",
        name: ["Noite de gala", "Gala night", "Noche de gala"],
        rule: [
          "Publicou uma premiação",
          "Published an awards edition",
          "Publicó una edición de premios",
        ],
      },
      {
        at: 3,
        tier: 3,
        picture: "envelope",
        name: [
          "E o prêmio vai para...",
          "And the award goes to...",
          "Y el premio es para...",
        ],
      },
      {
        at: 5,
        tier: 5,
        picture: "laurel",
        name: ["Tradição de gala", "Gala tradition", "Tradición de gala"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "shots",
      family: "shots",
      frame: "seal",
      tone: "teal",
      rule: ([pt, en, es]) => [
        `Publicou ${pt}+ shots`,
        `Posted ${en}+ shots`,
        `Publicó ${es}+ shots`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "photo",
        name: ["Primeiro clique", "First snap", "Primera foto"],
        rule: ["Publicou um shot", "Posted a shot", "Publicó un shot"],
      },
      {
        at: 25,
        tier: 2,
        picture: "camera",
        name: ["Olho clínico", "Keen eye", "Ojo clínico"],
      },
      {
        at: 100,
        tier: 3,
        picture: "photos",
        name: ["Álbum de fotos", "Photo album", "Álbum de fotos"],
      },
      {
        at: 500,
        tier: 5,
        picture: "easel",
        name: ["Galeria de arte", "Art gallery", "Galería de arte"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "clips",
      family: "clips",
      frame: "seal",
      tone: "teal",
      rule: ([pt, en, es]) => [
        `Publicou ${pt}+ clips`,
        `Posted ${en}+ clips`,
        `Publicó ${es}+ clips`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "play",
        name: ["Gravando!", "Recording!", "¡Grabando!"],
        rule: ["Publicou um clip", "Posted a clip", "Publicó un clip"],
      },
      {
        at: 5,
        tier: 2,
        picture: "clapper",
        name: [
          "Luz, câmera, ação",
          "Lights, camera, action",
          "Luces, cámara, acción",
        ],
      },
      {
        at: 25,
        tier: 3,
        picture: "film",
        name: ["Sala de edição", "Editing room", "Sala de edición"],
      },
      {
        at: 100,
        tier: 5,
        picture: "popcorn",
        name: ["Sessão pipoca", "Movie night", "Noche de película"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "comments",
      family: "comments",
      frame: "hexagon",
      tone: "coral",
      rule: ([pt, en, es]) => [
        `Escreveu ${pt}+ comentários`,
        `Wrote ${en}+ comments`,
        `Escribió ${es}+ comentarios`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "quote",
        name: ["Primeira palavra", "First word", "Primera palabra"],
        rule: [
          "Escreveu um comentário",
          "Wrote a comment",
          "Escribió un comentario",
        ],
      },
      {
        at: 10,
        tier: 1,
        picture: "chat",
        name: ["Puxando papo", "Small talk", "Charla casual"],
      },
      {
        at: 50,
        tier: 2,
        picture: "bubble",
        name: ["Papo bom", "Good talk", "Buena charla"],
      },
      {
        at: 250,
        tier: 4,
        picture: "mic",
        name: ["Microfone aberto", "Open mic", "Micrófono abierto"],
      },
      {
        at: 1000,
        tier: 5,
        picture: "megaphone",
        name: [
          "Voz da comunidade",
          "Voice of the community",
          "Voz de la comunidad",
        ],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "minerals",
      family: "minerals",
      frame: "hexagon",
      tone: "sky",
      rule: ([pt, en, es]) => [
        `Enviou minérios para outras pessoas ${pt}+ vezes`,
        `Sent minerals to other people ${en}+ times`,
        `Envió minerales a otras personas ${es}+ veces`,
      ],
    },
    [
      {
        at: 5,
        tier: 1,
        picture: "gem",
        name: ["Mão aberta", "Open hand", "Mano abierta"],
      },
      {
        at: 25,
        tier: 3,
        picture: "gems",
        name: ["Mecenas", "Patron", "Mecenas"],
      },
      {
        at: 100,
        tier: 5,
        picture: "chest",
        name: ["Baú do tesouro", "Treasure chest", "Cofre del tesoro"],
      },
    ],
  ),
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
  // Missões (migrations 0158 and 0162): the mission streak's marks, the
  // perfect days and the challenges completed, each counted once when it is
  // first reached.
  ...ladder(
    {
      prefix: "mission-streak",
      family: "mission_streak",
      frame: "seal",
      tone: "coral",
      rule: ([pt, en, es]) => [
        `Cumpriu missões em ${pt} dias seguidos`,
        `Did missions on ${en} days in a row`,
        `Cumplió misiones ${es} días seguidos`,
      ],
    },
    [
      {
        at: 7,
        tier: 1,
        picture: "calendar",
        name: ["Semana de missões", "Mission week", "Semana de misiones"],
      },
      {
        at: 30,
        tier: 3,
        picture: "flag",
        name: ["Mês de missões", "Mission month", "Mes de misiones"],
      },
      {
        at: 100,
        tier: 4,
        picture: "medal",
        name: [
          "Cem dias de missões",
          "A hundred mission days",
          "Cien días de misiones",
        ],
      },
      {
        at: 365,
        tier: 5,
        picture: "crown",
        name: ["Ano de missões", "A year of missions", "Año de misiones"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "perfect-days",
      family: "perfect_days",
      frame: "seal",
      tone: "lime",
      rule: ([pt, en, es]) => [
        `Fez as três missões do dia em ${pt} dias`,
        `Did all three daily missions on ${en} days`,
        `Hizo las tres misiones del día en ${es} días`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "target",
        name: ["Dia perfeito", "Perfect day", "Día perfecto"],
        rule: [
          "Fez as três missões de um dia",
          "Did all three missions of a day",
          "Hizo las tres misiones de un día",
        ],
      },
      {
        at: 25,
        tier: 3,
        picture: "checklist",
        name: ["Rotina de ferro", "Iron routine", "Rutina de hierro"],
      },
      {
        at: 100,
        tier: 5,
        picture: "star",
        name: [
          "Cem dias perfeitos",
          "A hundred perfect days",
          "Cien días perfectos",
        ],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "weekly-challenges",
      family: "weekly_challenges",
      frame: "shield",
      tone: "teal",
      rule: ([pt, en, es]) => [
        `Completou ${pt}+ desafios da semana`,
        `Completed ${en}+ weekly challenges`,
        `Completó ${es}+ desafíos de la semana`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "trophy",
        name: ["Desafio aceito", "Challenge accepted", "Desafío aceptado"],
        rule: [
          "Completou um desafio da semana",
          "Completed a weekly challenge",
          "Completó un desafío de la semana",
        ],
      },
      {
        at: 10,
        tier: 2,
        picture: "calendar",
        name: ["Dez semanas", "Ten weeks", "Diez semanas"],
      },
      {
        at: 25,
        tier: 3,
        picture: "bolt",
        name: [
          "Semana sim, semana também",
          "Week in, week out",
          "Semana tras semana",
        ],
      },
      {
        at: 52,
        tier: 5,
        picture: "medal",
        name: ["Ano completo", "Full year", "Año completo"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "monthly-challenges",
      family: "monthly_challenges",
      frame: "shield",
      tone: "gold",
      rule: ([pt, en, es]) => [
        `Completou ${pt}+ desafios do mês`,
        `Completed ${en}+ monthly challenges`,
        `Completó ${es}+ desafíos del mes`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "crown",
        name: ["Mês vencido", "Month conquered", "Mes conquistado"],
        rule: [
          "Completou um desafio do mês",
          "Completed a monthly challenge",
          "Completó un desafío del mes",
        ],
      },
      {
        at: 6,
        tier: 2,
        picture: "moon",
        name: ["Meio ano", "Half a year", "Medio año"],
      },
      {
        at: 12,
        tier: 4,
        picture: "sun",
        name: ["Ano de desafios", "A year of challenges", "Año de desafíos"],
      },
      {
        at: 24,
        tier: 5,
        picture: "planet",
        name: [
          "Dois anos de desafios",
          "Two years of challenges",
          "Dos años de desafíos",
        ],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "shop-buys",
      family: "shop_buys",
      frame: "diamond",
      tone: "rose",
      rule: ([pt, en, es]) => [
        `Comprou ${pt}+ itens na Loja para si`,
        `Bought ${en}+ shop items for yourself`,
        `Compró ${es}+ artículos de la Tienda para sí`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "bag",
        name: ["Primeira compra", "First purchase", "Primera compra"],
        rule: [
          "Comprou o primeiro item na Loja",
          "Bought your first item in the shop",
          "Compró el primer artículo en la Tienda",
        ],
      },
      {
        at: 10,
        tier: 2,
        picture: "ticket",
        name: ["Freguês", "Regular", "Cliente habitual"],
      },
      {
        at: 50,
        tier: 4,
        picture: "chest",
        name: ["Cliente da casa", "Valued customer", "Cliente de la casa"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "gifts-given",
      family: "shop_gifts",
      frame: "heart",
      tone: "violet",
      rule: ([pt, en, es]) => [
        `Deu ${pt}+ presentes da Loja`,
        `Gave ${en}+ gifts from the shop`,
        `Regaló ${es}+ artículos de la Tienda`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "gift",
        name: ["Lembrança", "A little something", "Un detalle"],
        rule: [
          "Deu o primeiro presente da Loja",
          "Gave your first gift from the shop",
          "Regaló el primer artículo de la Tienda",
        ],
      },
      {
        at: 10,
        tier: 3,
        picture: "envelope",
        name: ["Generoso", "Generous", "Generoso"],
      },
      {
        at: 25,
        tier: 5,
        picture: "heartArrow",
        name: ["Coração aberto", "Open heart", "Corazón abierto"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "frames",
      family: "frames",
      frame: "star",
      tone: "violet",
      rule: ([pt, en, es]) => [
        `Tem ${pt}+ molduras de avatar`,
        `Own ${en}+ avatar frames`,
        `Tiene ${es}+ marcos de avatar`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "frameRing",
        name: ["Emoldurado", "Framed", "Enmarcado"],
        rule: [
          "Ganhou ou comprou a primeira moldura de avatar",
          "Got your first avatar frame",
          "Consiguió el primer marco de avatar",
        ],
      },
      {
        at: 3,
        tier: 3,
        picture: "gems",
        name: ["Vitrine", "Showcase", "Vitrina"],
      },
      {
        at: 6,
        tier: 5,
        picture: "crown",
        name: ["Galeria de molduras", "Frame gallery", "Galería de marcos"],
      },
    ],
  ),
  ...ladder(
    {
      prefix: "connected",
      family: "connections",
      frame: "pentagon",
      tone: "violet",
      rule: ([pt, en, es]) => [
        `Conectou ${pt} plataformas: Steam, Twitch e Xbox`,
        `Connected ${en} platforms: Steam, Twitch and Xbox`,
        `Conectó ${es} plataformas: Steam, Twitch y Xbox`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "plug",
        name: ["Conectado", "Plugged in", "Conectado"],
        rule: [
          "Conectou a Steam, a Twitch ou o Xbox ao perfil",
          "Connected Steam, Twitch or Xbox to your profile",
          "Conectó Steam, Twitch o Xbox al perfil",
        ],
      },
      {
        at: 3,
        tier: 4,
        picture: "link",
        name: ["Tudo ligado", "All linked up", "Todo conectado"],
      },
    ],
  ),
  {
    slug: "imported-1",
    family: "imports",
    threshold: 1,
    unit: "once",
    frame: "flower",
    tone: "sky",
    picture: "box",
    name: ["Mudança feita", "Moved in", "Mudanza hecha"],
    rule: [
      "Trouxe a biblioteca do Backloggd",
      "Brought your library over from Backloggd",
      "Trajo la biblioteca de Backloggd",
    ],
  },
  {
    slug: "developer-1",
    family: "developer",
    threshold: 1,
    unit: "once",
    frame: "pentagon",
    tone: "lime",
    picture: "code",
    name: ["Construtor", "Builder", "Constructor"],
    rule: [
      "Criou um app ou uma chave da API do uloggd",
      "Created an app or a key for the uloggd API",
      "Creó una app o una llave de la API de uloggd",
    ],
  },
  {
    slug: "secure-1",
    family: "security",
    threshold: 1,
    unit: "once",
    frame: "shield",
    tone: "sky",
    picture: "key",
    name: ["Cadeado", "Locked down", "Candado"],
    rule: [
      "Protegeu a conta com verificação em duas etapas ou uma passkey",
      "Protected the account with two-step verification or a passkey",
      "Protegió la cuenta con verificación en dos pasos o una passkey",
    ],
  },
  {
    slug: "profile-complete-1",
    family: "profile_complete",
    threshold: 1,
    unit: "once",
    frame: "flower",
    tone: "rose",
    picture: "idCard",
    name: ["Perfil completo", "Complete profile", "Perfil completo"],
    rule: [
      "Pôs foto, capa, bio e nome de exibição no perfil",
      "Added a picture, a banner, a bio and a display name",
      "Puso foto, portada, bio y nombre visible en el perfil",
    ],
  },
  ...ladder(
    {
      prefix: "folders",
      family: "folders",
      frame: "seal",
      tone: "sky",
      rule: ([pt, en, es]) => [
        `Criou ${pt}+ pastas de listas ou da galeria`,
        `Created ${en}+ folders of lists or of the gallery`,
        `Creó ${es}+ carpetas de listas o de la galería`,
      ],
    },
    [
      {
        at: 1,
        tier: 1,
        picture: "folder",
        name: ["Organizado", "Organized", "Organizado"],
        rule: [
          "Criou a primeira pasta de listas ou da galeria",
          "Created your first folder of lists or of the gallery",
          "Creó la primera carpeta de listas o de la galería",
        ],
      },
      {
        at: 10,
        tier: 3,
        picture: "backpack",
        name: ["Arquivista", "Archivist", "Archivista"],
      },
    ],
  ),
  {
    slug: "secret-night-owl",
    family: "secret_night_owl",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "owl",
    name: ["Coruja", "Night owl", "Búho"],
    rule: [
      "Registrou uma sessão entre 3h e 5h da manhã",
      "Logged a session between 3 and 5 in the morning",
      "Registró una sesión entre las 3 y las 5 de la mañana",
    ],
    secret: [
      "Há quem jogue enquanto a cidade dorme.",
      "Some play while the city sleeps.",
      "Hay quien juega mientras la ciudad duerme.",
    ],
  },
  {
    slug: "secret-marathon",
    family: "secret_marathon",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "hourglass",
    name: ["Maratonista", "Marathoner", "Maratonista"],
    rule: [
      "Registrou uma sessão de 8 horas ou mais",
      "Logged a session of 8 hours or more",
      "Registró una sesión de 8 horas o más",
    ],
    secret: [
      "Só mais uma partida. E mais uma.",
      "Just one more match. And another.",
      "Solo una partida más. Y otra.",
    ],
  },
  {
    slug: "secret-comeback",
    family: "secret_comeback",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "compass",
    name: ["De volta", "Back again", "De vuelta"],
    rule: [
      "Registrou uma sessão 6 meses ou mais depois da anterior",
      "Logged a session 6 months or more after the one before",
      "Registró una sesión 6 meses o más después de la anterior",
    ],
    secret: [
      "Todo save tem um retorno.",
      "Every save has a comeback.",
      "Todo guardado tiene un regreso.",
    ],
  },
  {
    slug: "secret-ruby",
    family: "secret_ruby",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "gem",
    name: ["Sorte grande", "Lucky strike", "Golpe de suerte"],
    rule: [
      "Tirou um rubi, o minério mais raro",
      "Drew a ruby, the rarest mineral",
      "Sacó un rubí, el mineral más raro",
    ],
    secret: [
      "O minério mais raro costuma se esconder.",
      "The rarest mineral likes to hide.",
      "El mineral más raro suele esconderse.",
    ],
  },
  {
    slug: "secret-essay",
    family: "secret_essay",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "inkwell",
    name: ["Ensaísta", "Essayist", "Ensayista"],
    rule: [
      "Escreveu uma avaliação com 5.000 caracteres ou mais",
      "Wrote a review of 5,000 characters or more",
      "Escribió una reseña de 5.000 caracteres o más",
    ],
    secret: [
      "Algumas opiniões não cabem num parágrafo.",
      "Some opinions do not fit in a paragraph.",
      "Algunas opiniones no caben en un párrafo.",
    ],
  },
  {
    slug: "secret-midnight",
    family: "secret_midnight",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "clock",
    name: ["Badalada", "Midnight chime", "Campanada"],
    rule: [
      "Publicou uma avaliação entre meia-noite e 1h",
      "Posted a review between midnight and 1 a.m.",
      "Publicó una reseña entre la medianoche y la 1",
    ],
    secret: [
      "O relógio bateu doze e você ainda tinha algo a dizer.",
      "The clock struck twelve and you still had something to say.",
      "El reloj dio las doce y aún tenías algo que decir.",
    ],
  },
  {
    slug: "secret-gifted",
    family: "secret_gifted",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "gift",
    name: ["Lembrado", "Remembered", "Recordado"],
    rule: [
      "Recebeu um presente da Loja",
      "Received a gift from the shop",
      "Recibió un regalo de la Tienda",
    ],
    secret: [
      "Às vezes é melhor receber.",
      "Sometimes it is better to receive.",
      "A veces es mejor recibir.",
    ],
  },
  {
    slug: "secret-lost",
    family: "secret_lost",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "map",
    name: ["Perdido", "Lost", "Perdido"],
    rule: [
      "Encontrou uma página que não existe",
      "Found a page that does not exist",
      "Encontró una página que no existe",
    ],
    secret: [
      "Nem todo caminho leva a algum lugar.",
      "Not every path leads somewhere.",
      "No todo camino lleva a alguna parte.",
    ],
  },
  {
    slug: "secret-konami",
    family: "secret_konami",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "controller",
    name: ["Trinta vidas", "Thirty lives", "Treinta vidas"],
    rule: [
      "Digitou o código Konami no uloggd",
      "Entered the Konami code on uloggd",
      "Escribió el código Konami en uloggd",
    ],
    secret: [
      "Cima, cima... o resto você sabe.",
      "Up, up... you know the rest.",
      "Arriba, arriba... el resto lo sabes.",
    ],
  },
  {
    slug: "secret-brand",
    family: "secret_brand",
    threshold: 1,
    unit: "once",
    frame: "star",
    tone: "magenta",
    picture: "brush",
    name: ["Bastidores", "Behind the scenes", "Detrás de escena"],
    rule: [
      "Visitou a página da marca do uloggd",
      "Visited uloggd's brand page",
      "Visitó la página de la marca de uloggd",
    ],
    secret: [
      "Toda marca tem uma página de bastidores.",
      "Every brand has a behind-the-scenes page.",
      "Toda marca tiene una página detrás de escena.",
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
