import {
  ageRatingBoard,
  ageRatingIdentity,
  ageRatingLabel,
  type AgeRatingBoard,
} from "@/features/age/age-ratings";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What each age rating means, in plain words, for the game page: a line at
 * a glance in the rail ("A partir de 12 anos") and a sentence or two in the
 * ratings dialog. Written from each board's own description of its scale,
 * shortened; a board whose rating is binding by law says so, since that is
 * what separates ACB's M from its MA15+ or CERO's D from its Z.
 *
 * Every rating `age-ratings.ts` has a badge for has its words here, in the
 * three languages (`age-rating-meanings.test.mts` holds both). The text a
 * board wrote about one game (its descriptors and synopsis) is IGDB's, not
 * this: it is shown as the board wrote it, never translated.
 */

/** pt-BR, English and Spanish, in `tri`'s order. */
type Words = readonly [pt: string, en: string, es: string];

type Meaning = {
  /** At a glance: the line under the rating in the rail. */
  summary: Words;
  /** In a sentence or two: the ratings dialog. */
  detail: Words;
};

const fromAge = (age: number): Words => [
  `A partir de ${age} anos`,
  `Ages ${age} and up`,
  `A partir de ${age} años`,
];

const ALL_AGES: Words = [
  "Livre para todos",
  "All ages",
  "Para todas las edades",
];

/** CERO's B, C and D: a recommendation, not a ban. */
const ceroAdvice = (age: number, name: string): Meaning => ({
  summary: fromAge(age),
  detail: [
    `A partir de ${age} anos (${name}). É uma recomendação da CERO: a venda a quem tem menos não é proibida.`,
    `Ages ${age} and up (${name}). A recommendation from CERO: selling to younger players is not prohibited.`,
    `A partir de ${age} años (${name}). Es una recomendación de la CERO: la venta a menores de esa edad no está prohibida.`,
  ],
});

/** USK's 6, 12 and 16, binding under Germany's youth protection law. */
const uskApproval = (age: number): Meaning => ({
  summary: fromAge(age),
  detail: [
    `Liberado a partir de ${age} anos (Freigegeben ab ${age} Jahren). Na Alemanha, a classificação da USK tem força de lei.`,
    `Approved for ages ${age} and up (Freigegeben ab ${age} Jahren). In Germany, USK ratings are binding by law.`,
    `Autorizado a partir de ${age} años (Freigegeben ab ${age} Jahren). En Alemania, la clasificación de la USK tiene fuerza de ley.`,
  ],
});

/** GRAC's 12 and 15. */
const gracAge = (age: number, name: string): Meaning => ({
  summary: fromAge(age),
  detail: [
    `A partir de ${age} anos (${name}). Classificação do órgão sul-coreano para jogos.`,
    `Ages ${age} and up (${name}). The rating of South Korea's games board.`,
    `A partir de ${age} años (${name}). Clasificación del organismo surcoreano de juegos.`,
  ],
});

export const AGE_RATING_MEANINGS: Record<
  AgeRatingBoard,
  Record<string, Meaning>
> = {
  esrb: {
    ec: {
      summary: ["Primeira infância", "Early childhood", "Primera infancia"],
      detail: [
        "Early Childhood: conteúdo pensado para crianças pequenas, sem nada que os pais considerem impróprio. A ESRB deixou de usar esta classificação em 2018 e passou a usar E no lugar dela.",
        "Early Childhood: content intended for young children, with nothing parents would find inappropriate. The ESRB retired this rating in 2018 and uses E in its place.",
        "Early Childhood: contenido pensado para niños pequeños, sin nada que los padres consideren inapropiado. La ESRB dejó de usar esta clasificación en 2018 y usa E en su lugar.",
      ],
    },
    e: {
      summary: ALL_AGES,
      detail: [
        "Everyone: adequado para todas as idades. Pode ter um pouco de violência de desenho animado, de fantasia ou leve, e linguagem leve de vez em quando.",
        "Everyone: generally suitable for all ages. May contain minimal cartoon, fantasy or mild violence and infrequent use of mild language.",
        "Everyone: adecuado para todas las edades. Puede tener un poco de violencia de dibujos animados, de fantasía o leve, y lenguaje suave de vez en cuando.",
      ],
    },
    e10: {
      summary: fromAge(10),
      detail: [
        "Everyone 10+: adequado a partir de 10 anos. Pode ter mais violência de desenho animado, de fantasia ou leve, linguagem leve e poucos temas sugestivos.",
        "Everyone 10+: generally suitable for ages 10 and up. May contain more cartoon, fantasy or mild violence, mild language and minimal suggestive themes.",
        "Everyone 10+: adecuado a partir de 10 años. Puede tener más violencia de dibujos animados, de fantasía o leve, lenguaje suave y pocos temas sugerentes.",
      ],
    },
    t: {
      summary: fromAge(13),
      detail: [
        "Teen: adequado a partir de 13 anos. Pode ter violência, temas sugestivos, humor grosseiro, pouco sangue, apostas simuladas e palavrões fortes de vez em quando.",
        "Teen: generally suitable for ages 13 and up. May contain violence, suggestive themes, crude humour, minimal blood, simulated gambling and infrequent strong language.",
        "Teen: adecuado a partir de 13 años. Puede tener violencia, temas sugerentes, humor grosero, poca sangre, apuestas simuladas y lenguaje fuerte de vez en cuando.",
      ],
    },
    m: {
      summary: fromAge(17),
      detail: [
        "Mature 17+: adequado a partir de 17 anos. Pode ter violência intensa, sangue e mutilação, conteúdo sexual e palavrões fortes.",
        "Mature 17+: generally suitable for ages 17 and up. May contain intense violence, blood and gore, sexual content and strong language.",
        "Mature 17+: adecuado a partir de 17 años. Puede tener violencia intensa, sangre y mutilación, contenido sexual y lenguaje fuerte.",
      ],
    },
    ao: {
      summary: ["Somente adultos", "Adults only", "Solo adultos"],
      detail: [
        "Adults Only 18+: só para adultos, a partir de 18 anos. Pode ter cenas longas de violência intensa, sexo explícito ou apostas com dinheiro de verdade.",
        "Adults Only 18+: only for adults ages 18 and up. May include prolonged scenes of intense violence, graphic sexual content or gambling with real currency.",
        "Adults Only 18+: solo para adultos, a partir de 18 años. Puede tener escenas largas de violencia intensa, sexo explícito o apuestas con dinero real.",
      ],
    },
    rp: {
      summary: [
        "Classificação pendente",
        "Rating pending",
        "Clasificación pendiente",
      ],
      detail: [
        "Rating Pending: o jogo foi enviado à ESRB e ainda não recebeu a classificação final. Aparece na divulgação de jogos que ainda não saíram.",
        "Rating Pending: the game has been submitted to the ESRB and has no final rating yet. It appears in the advertising of games not yet released.",
        "Rating Pending: el juego fue enviado a la ESRB y todavía no tiene su clasificación final. Aparece en la publicidad de juegos que aún no salieron.",
      ],
    },
  },
  pegi: {
    "3": {
      summary: ALL_AGES,
      detail: [
        "Adequado para todas as idades. Pode ter violência muito leve, em tom cômico ou infantil, e nada de palavrões nem do que assuste crianças pequenas.",
        "Suitable for all age groups. Very mild violence in a comical or childlike setting is acceptable, with no bad language and nothing likely to frighten young children.",
        "Adecuado para todas las edades. Puede tener violencia muy leve, en tono cómico o infantil, y nada de palabrotas ni de lo que asuste a niños pequeños.",
      ],
    },
    "7": {
      summary: fromAge(7),
      detail: [
        "Adequado a partir de 7 anos. Pode ter cenas ou sons que assustem crianças pequenas e violência muito leve, implícita ou sem detalhes.",
        "Suitable from age 7. May contain scenes or sounds that could frighten younger children and very mild violence, implied or not detailed.",
        "Adecuado a partir de 7 años. Puede tener escenas o sonidos que asusten a niños pequeños y violencia muy leve, implícita o sin detalles.",
      ],
    },
    "12": {
      summary: fromAge(12),
      detail: [
        "Adequado a partir de 12 anos. Pode ter violência um pouco mais explícita contra personagens de fantasia, violência irreal contra personagens humanos, insinuação sexual, palavrões leves ou apostas simuladas.",
        "Suitable from age 12. May contain slightly more graphic violence towards fantasy characters, non-realistic violence towards human-like characters, sexual innuendo, mild bad language or simulated gambling.",
        "Adecuado a partir de 12 años. Puede tener violencia algo más explícita contra personajes de fantasía, violencia irreal contra personajes humanos, insinuaciones sexuales, palabrotas leves o apuestas simuladas.",
      ],
    },
    "16": {
      summary: fromAge(16),
      detail: [
        "Adequado a partir de 16 anos. Violência ou sexo aparecem como seriam na vida real, os palavrões podem ser mais fortes e pode haver uso de tabaco, álcool ou drogas.",
        "Suitable from age 16. Violence or sexual activity looks as it would in real life, bad language can be stronger, and tobacco, alcohol or drug use may be shown.",
        "Adecuado a partir de 16 años. La violencia o el sexo se ven como serían en la vida real, las palabrotas pueden ser más fuertes y puede aparecer consumo de tabaco, alcohol o drogas.",
      ],
    },
    "18": {
      summary: fromAge(18),
      detail: [
        "Para adultos. Pode ter violência extrema, mortes sem motivo aparente, violência contra personagens indefesos, sexo explícito ou uso de drogas mostrado como algo bom.",
        "For adults. May contain gross violence, apparently motiveless killing, violence towards defenceless characters, explicit sexual activity or glamorised drug use.",
        "Para adultos. Puede tener violencia extrema, muertes sin motivo aparente, violencia contra personajes indefensos, sexo explícito o consumo de drogas mostrado como algo bueno.",
      ],
    },
  },
  cero: {
    a: {
      summary: ALL_AGES,
      detail: [
        "Todas as idades (全年齢対象). A CERO não encontrou nada que peça um limite de idade.",
        "All ages (全年齢対象). CERO found nothing that calls for an age limit.",
        "Todas las edades (全年齢対象). La CERO no encontró nada que pida un límite de edad.",
      ],
    },
    b: ceroAdvice(12, "12歳以上対象"),
    c: ceroAdvice(15, "15歳以上対象"),
    d: ceroAdvice(17, "17歳以上対象"),
    z: {
      summary: fromAge(18),
      detail: [
        "Só a partir de 18 anos (18歳以上のみ対象). É a única classificação da CERO que proíbe a venda a menores de 18.",
        "Ages 18 and up only (18歳以上のみ対象). The only CERO rating that bars sale to anyone under 18.",
        "Solo a partir de 18 años (18歳以上のみ対象). Es la única clasificación de la CERO que prohíbe la venta a menores de 18.",
      ],
    },
  },
  usk: {
    "0": {
      summary: ALL_AGES,
      detail: [
        "Liberado sem limite de idade (Freigegeben ohne Altersbeschränkung). Na Alemanha, a classificação da USK tem força de lei.",
        "Approved without age restriction (Freigegeben ohne Altersbeschränkung). In Germany, USK ratings are binding by law.",
        "Autorizado sin límite de edad (Freigegeben ohne Altersbeschränkung). En Alemania, la clasificación de la USK tiene fuerza de ley.",
      ],
    },
    "6": uskApproval(6),
    "12": uskApproval(12),
    "16": uskApproval(16),
    "18": {
      summary: ["Somente adultos", "Adults only", "Solo adultos"],
      detail: [
        "Não liberado para jovens (Keine Jugendfreigabe). Na Alemanha, não pode ser vendido a menores de 18 anos.",
        "Not approved for young people (Keine Jugendfreigabe). In Germany it may not be sold to anyone under 18.",
        "No autorizado para jóvenes (Keine Jugendfreigabe). En Alemania no se puede vender a menores de 18 años.",
      ],
    },
  },
  grac: {
    all: {
      summary: ALL_AGES,
      detail: [
        "Todas as idades (전체이용가). Classificação do órgão sul-coreano para jogos.",
        "All ages (전체이용가). The rating of South Korea's games board.",
        "Todas las edades (전체이용가). Clasificación del organismo surcoreano de juegos.",
      ],
    },
    "12": gracAge(12, "12세이용가"),
    "15": gracAge(15, "15세이용가"),
    "19": {
      summary: fromAge(19),
      detail: [
        "Proibido para jovens (청소년이용불가). Na Coreia do Sul, não pode ser jogado por menores de 19 anos.",
        "Not for young people (청소년이용불가). In South Korea, no one under 19 may play it.",
        "Prohibido para jóvenes (청소년이용불가). En Corea del Sur, no lo pueden jugar menores de 19 años.",
      ],
    },
    testing: {
      summary: ["Versão de teste", "Test version", "Versión de prueba"],
      detail: [
        "Versão de teste (시험용): dada a versões de teste, como betas abertas, antes da classificação definitiva.",
        "Test version (시험용): given to test builds, such as open betas, before the final rating.",
        "Versión de prueba (시험용): se da a versiones de prueba, como betas abiertas, antes de la clasificación definitiva.",
      ],
    },
  },
  class_ind: {
    l: {
      summary: ALL_AGES,
      detail: [
        "Livre para todos os públicos. O Ministério da Justiça não encontrou conteúdo impróprio para crianças.",
        "General audiences. Brazil's Ministry of Justice found no content unsuitable for children.",
        "Apto para todo público. El Ministerio de Justicia de Brasil no encontró contenido inadecuado para niños.",
      ],
    },
    "10": {
      summary: fromAge(10),
      detail: [
        "Não recomendado para menores de 10 anos. Pode ter violência leve, cenas de medo e tensão ou linguagem depreciativa.",
        "Not recommended for under 10s. May contain mild violence, fear and tension or derogatory language.",
        "No recomendado para menores de 10 años. Puede tener violencia leve, escenas de miedo y tensión o lenguaje despectivo.",
      ],
    },
    "12": {
      summary: fromAge(12),
      detail: [
        "Não recomendado para menores de 12 anos. Pode ter violência com sangue, insinuação sexual, palavrões ou uso de drogas lícitas.",
        "Not recommended for under 12s. May contain violence with blood, sexual innuendo, bad language or use of legal drugs.",
        "No recomendado para menores de 12 años. Puede tener violencia con sangre, insinuaciones sexuales, palabrotas o consumo de drogas legales.",
      ],
    },
    "14": {
      summary: fromAge(14),
      detail: [
        "Não recomendado para menores de 14 anos. Pode ter morte intencional, nudez, sexo sem detalhes ou insinuação do uso de drogas ilícitas.",
        "Not recommended for under 14s. May contain intentional killing, nudity, non-explicit sex or implied use of illegal drugs.",
        "No recomendado para menores de 14 años. Puede tener muerte intencional, desnudez, sexo sin detalles o insinuación del consumo de drogas ilegales.",
      ],
    },
    "16": {
      summary: fromAge(16),
      detail: [
        "Não recomendado para menores de 16 anos. Pode ter tortura, mutilação, violência gratuita, sexo intenso ou uso de drogas ilícitas.",
        "Not recommended for under 16s. May contain torture, mutilation, gratuitous violence, intense sex or use of illegal drugs.",
        "No recomendado para menores de 16 años. Puede tener tortura, mutilación, violencia gratuita, sexo intenso o consumo de drogas ilegales.",
      ],
    },
    "18": {
      summary: fromAge(18),
      detail: [
        "Não recomendado para menores de 18 anos. Pode ter violência de forte impacto ou exaltada, sexo explícito ou apologia ao uso de drogas ilícitas.",
        "Not recommended for under 18s. May contain high-impact or glorified violence, explicit sex or the promotion of illegal drug use.",
        "No recomendado para menores de 18 años. Puede tener violencia de fuerte impacto o exaltada, sexo explícito o apología del consumo de drogas ilegales.",
      ],
    },
  },
  acb: {
    g: {
      summary: ALL_AGES,
      detail: [
        "General: para o público em geral. O impacto do conteúdo é muito leve.",
        "General: for general audiences. The content's impact is very mild.",
        "General: para todo público. El impacto del contenido es muy leve.",
      ],
    },
    pg: {
      summary: [
        "Orientação dos pais",
        "Parental guidance",
        "Guía de los padres",
      ],
      detail: [
        "Parental Guidance: orientação dos pais recomendada para menores de 15 anos. O impacto do conteúdo é leve.",
        "Parental Guidance: parental guidance recommended for people under 15. The content's impact is mild.",
        "Parental Guidance: se recomienda la guía de los padres para menores de 15 años. El impacto del contenido es leve.",
      ],
    },
    m: {
      summary: [
        "Recomendado a partir de 15 anos",
        "Recommended for 15 and up",
        "Recomendado a partir de 15 años",
      ],
      detail: [
        "Mature: recomendado a partir de 15 anos, sem restrição legal. O impacto do conteúdo é moderado.",
        "Mature: recommended for ages 15 and up, with no legal restriction. The content's impact is moderate.",
        "Mature: recomendado a partir de 15 años, sin restricción legal. El impacto del contenido es moderado.",
      ],
    },
    ma_15: {
      summary: fromAge(15),
      detail: [
        "Mature Accompanied: restrito por lei a partir de 15 anos; quem tem menos só com pai ou responsável. O impacto do conteúdo é forte.",
        "Mature Accompanied: legally restricted to ages 15 and up; under 15s need a parent or guardian. The content's impact is strong.",
        "Mature Accompanied: restringido por ley a partir de 15 años; los menores de 15 solo con un padre o tutor. El impacto del contenido es fuerte.",
      ],
    },
    r_18: {
      summary: fromAge(18),
      detail: [
        "Restricted: restrito por lei a adultos, a partir de 18 anos. O impacto do conteúdo é alto.",
        "Restricted: legally restricted to adults 18 and over. The content's impact is high.",
        "Restricted: restringido por ley a adultos, a partir de 18 años. El impacto del contenido es alto.",
      ],
    },
    rc: {
      summary: [
        "Classificação recusada",
        "Refused classification",
        "Clasificación denegada",
      ],
      detail: [
        "Refused Classification: o jogo não pode ser vendido, alugado nem exibido na Austrália.",
        "Refused Classification: the game cannot be sold, hired or shown in Australia.",
        "Refused Classification: el juego no se puede vender, alquilar ni exhibir en Australia.",
      ],
    },
  },
};

/** Where each board rates, by name. */
export const AGE_RATING_REGIONS: Record<AgeRatingBoard, Words> = {
  esrb: [
    "Estados Unidos e Canadá",
    "United States and Canada",
    "Estados Unidos y Canadá",
  ],
  pegi: ["Europa", "Europe", "Europa"],
  cero: ["Japão", "Japan", "Japón"],
  usk: ["Alemanha", "Germany", "Alemania"],
  grac: ["Coreia do Sul", "South Korea", "Corea del Sur"],
  class_ind: ["Brasil", "Brazil", "Brasil"],
  acb: ["Austrália", "Australia", "Australia"],
};

const say = (lang: UiLang, words: Words) => tri(lang, ...words);

/** A rating as the game page has it (`GameAgeRating`). */
type RatedInput = {
  organization: string;
  region: string;
  rating: string;
  imageUrl: string | null;
  descriptors: string[];
  synopsis: string | null;
};

/** A rating as the rail and the ratings dialog draw it, in one language. */
export type AgeRatingView = {
  /** Unique among a game's ratings. */
  key: string;
  /** The board's short name ("PEGI", "ClassInd"). */
  board: string;
  /** The rating as its badge writes it ("12", "E10+", "L"). */
  code: string;
  /** The two together: "PEGI 12", "ClassInd L". */
  label: string;
  /** The board's full name. */
  organization: string;
  /** Where it rates, as a code ("EU") and by name ("Europa"). */
  region: string;
  regionName: string | null;
  /** At a glance, or null for a rating uloggd has no words for. */
  summary: string | null;
  /** What it means, in a sentence or two. */
  detail: string;
  imageUrl: string | null;
  /** The board's own site. */
  url: string | null;
  descriptors: string[];
  synopsis: string | null;
};

export function ageRatingView(rating: RatedInput, lang: UiLang): AgeRatingView {
  const identity = ageRatingIdentity(rating.organization, rating.rating);
  const board = identity ? ageRatingBoard(identity.board) : null;
  const step = identity?.step ?? null;
  const meaning =
    identity && step ? AGE_RATING_MEANINGS[identity.board][step] : undefined;
  const short = board?.short ?? rating.organization;
  const code =
    identity && step ? ageRatingLabel(identity.board, step) : rating.rating;
  return {
    key: `${rating.organization}:${rating.rating}`,
    board: short,
    code,
    label: `${short} ${code}`,
    organization: rating.organization,
    region: rating.region,
    regionName: identity ? say(lang, AGE_RATING_REGIONS[identity.board]) : null,
    summary: meaning ? say(lang, meaning.summary) : null,
    detail: meaning
      ? say(lang, meaning.detail)
      : tri(
          lang,
          "O uloggd ainda não tem uma explicação para esta classificação. O site do órgão explica o que ela significa.",
          "uloggd has no explanation for this rating yet. The board's site explains what it means.",
          "uloggd todavía no tiene una explicación para esta clasificación. El sitio del organismo explica qué significa.",
        ),
    imageUrl: rating.imageUrl,
    url: board?.url ?? null,
    descriptors: rating.descriptors,
    synopsis: rating.synopsis,
  };
}

/**
 * The boards a reader of each language most likely knows, first. The rail
 * lists the first three (`RAIL_RATINGS`) and the rest wait behind "Ver as
 * N", so this decides which ratings show without a click. Ranked on the
 * short name: the catalogue stores the full one ("Entertainment Software
 * Rating Board"), which never contains "ESRB", and the page once matched
 * on that and left every board but ClassInd in IGDB's order.
 */
const PREFERRED_BOARDS: Record<UiLang, readonly string[]> = {
  "pt-BR": ["ClassInd", "ESRB", "PEGI"],
  en: ["ESRB", "PEGI", "ClassInd"],
  es: ["PEGI", "ESRB", "ClassInd"],
};

/** A game's ratings in the order the rail and the dialog show them. */
export function orderAgeRatings(
  ratings: readonly AgeRatingView[],
  lang: UiLang,
): AgeRatingView[] {
  const preferred = PREFERRED_BOARDS[lang];
  const rank = (board: string) => {
    const index = preferred.indexOf(board);
    return index === -1 ? preferred.length : index;
  };
  // A stable sort: boards outside the list keep IGDB's order.
  return [...ratings].sort((a, b) => rank(a.board) - rank(b.board));
}
