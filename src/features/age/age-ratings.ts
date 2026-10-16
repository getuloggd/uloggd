type RatingOrganization = {
  slug: "esrb" | "pegi" | "cero" | "usk" | "grac" | "class_ind" | "acb";
  name: string;
  region: string;
};

const MINIMUM_AGES: Record<
  RatingOrganization["slug"],
  Record<string, number>
> = {
  esrb: { e: 0, ec: 0, e10: 10, t: 13, m: 17, ao: 18, rp: 18 },
  pegi: { "3": 3, "7": 7, "12": 12, "16": 16, "18": 18 },
  cero: { a: 0, b: 12, c: 15, d: 17, z: 18 },
  usk: { "0": 0, "6": 6, "12": 12, "16": 16, "18": 18 },
  grac: { all: 0, "12": 12, "15": 15, "19": 19, testing: 19 },
  class_ind: { l: 0, "10": 10, "12": 12, "14": 14, "16": 16, "18": 18 },
  acb: { g: 0, pg: 8, m: 15, ma_15: 15, r_18: 18, rc: 18 },
};

const ORGANIZATIONS: Record<RatingOrganization["slug"], RatingOrganization> = {
  esrb: {
    slug: "esrb",
    name: "Entertainment Software Rating Board",
    region: "US/CA",
  },
  pegi: {
    slug: "pegi",
    name: "Pan European Game Information",
    region: "EU",
  },
  cero: {
    slug: "cero",
    name: "Computer Entertainment Rating Organization",
    region: "JP",
  },
  usk: {
    slug: "usk",
    name: "Unterhaltungssoftware Selbstkontrolle",
    region: "DE",
  },
  grac: {
    slug: "grac",
    name: "Game Rating and Administration Committee",
    region: "KR",
  },
  class_ind: {
    slug: "class_ind",
    name: "Classificação Indicativa",
    region: "BR",
  },
  acb: {
    slug: "acb",
    name: "Australian Classification Board",
    region: "AU",
  },
};

const AVAILABLE_RATINGS: Record<RatingOrganization["slug"], Set<string>> = {
  esrb: new Set(["e", "rp", "ec", "e10", "t", "m", "ao"]),
  pegi: new Set(["3", "7", "12", "16", "18"]),
  cero: new Set(["a", "b", "c", "d", "z"]),
  usk: new Set(["0", "6", "12", "16", "18"]),
  grac: new Set(["19", "all", "12", "15", "testing"]),
  class_ind: new Set(["l", "10", "12", "14", "16", "18"]),
  acb: new Set(["g", "pg", "m", "ma_15", "r_18", "rc"]),
};

function normalize(value: string) {
  return value
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function organizationSlug(value: string): RatingOrganization["slug"] | null {
  const name = normalize(value);
  if (name.includes("class_ind") || name.includes("classificacao_indicativa"))
    return "class_ind";
  if (name.includes("esrb") || name.includes("entertainment_software_rating"))
    return "esrb";
  if (name.includes("pegi") || name.includes("pan_european_game"))
    return "pegi";
  if (name.includes("cero") || name.includes("computer_entertainment_rating"))
    return "cero";
  if (name.includes("usk") || name.includes("unterhaltungssoftware"))
    return "usk";
  if (name.includes("grac") || name.includes("game_rating_and_administration"))
    return "grac";
  if (name === "acb" || name.includes("australian_classification"))
    return "acb";
  return null;
}

function ratingSlug(organization: RatingOrganization["slug"], value: string) {
  let rating = normalize(value)
    .replace(/^pegi_/, "")
    .replace(/^cero_/, "")
    .replace(/^usk_/, "")
    .replace(/^grac_/, "")
    .replace(/^class_ind_/, "")
    .replace(/^acb_/, "")
    .replace(/^esrb_/, "");

  const numberWords: Record<string, string> = {
    zero: "0",
    three: "3",
    six: "6",
    seven: "7",
    ten: "10",
    twelve: "12",
    fourteen: "14",
    fifteen: "15",
    sixteen: "16",
    eighteen: "18",
    nineteen: "19",
  };
  rating = numberWords[rating] ?? rating;

  if (organization === "esrb") {
    if (rating === "everyone") rating = "e";
    if (rating === "everyone_10" || rating === "e_10") rating = "e10";
    if (rating === "teen") rating = "t";
    if (rating === "mature") rating = "m";
    if (rating === "adults_only") rating = "ao";
    if (rating === "rating_pending") rating = "rp";
    if (rating === "early_childhood") rating = "ec";
  }
  if (organization === "grac" && (rating === "18" || rating === "eighteen"))
    rating = "19";
  if (organization === "grac" && rating === "all_ages") rating = "all";
  if (organization === "class_ind" && (rating === "livre" || rating === "all"))
    rating = "l";
  if (organization === "acb" && rating === "ma15") rating = "ma_15";
  if (organization === "acb" && rating === "r18") rating = "r_18";

  return AVAILABLE_RATINGS[organization].has(rating) ? rating : null;
}

/**
 * Each board's ratings from the mildest up, for "up to" filters. Ordered by
 * position rather than by minimum age, so ACB's advisory M stays below its
 * restricted MA15+ although both say 15. Rating pending (ESRB), testing
 * (GRAC) and refused classification (ACB) are not ratings and have no place.
 */
export const AGE_RATING_SCALES: Record<
  RatingOrganization["slug"],
  readonly string[]
> = {
  esrb: ["ec", "e", "e10", "t", "m", "ao"],
  pegi: ["3", "7", "12", "16", "18"],
  cero: ["a", "b", "c", "d", "z"],
  usk: ["0", "6", "12", "16", "18"],
  grac: ["all", "12", "15", "19"],
  class_ind: ["l", "10", "12", "14", "16", "18"],
  acb: ["g", "pg", "m", "ma_15", "r_18"],
};

export type AgeRatingBoard = RatingOrganization["slug"];
export const AGE_RATING_BOARDS = Object.keys(
  AGE_RATING_SCALES,
) as AgeRatingBoard[];

/**
 * A rating as the catalogue stores it (`catalog.games.age_ratings`):
 * `ORG:RATING` from the slugs above, upper case, such as `CLASS_IND:L`,
 * `PEGI:12` or `ACB:MA_15`. Null for anything that is not a rating on a
 * board's scale, so a pending or refused classification never matches an
 * "up to" filter.
 */
export function ageRatingCode(organizationName: string, ratingName: string) {
  const organization = organizationSlug(organizationName);
  if (!organization) return null;
  const rating = ratingSlug(organization, ratingName);
  if (!rating || !AGE_RATING_SCALES[organization].includes(rating)) return null;
  return `${organization.toUpperCase()}:${rating.toUpperCase()}`;
}

/** The stored codes a board's "up to `rating`" filter accepts, or none. */
export function ageRatingCodesUpTo(board: string, rating: string) {
  // An own key only, so `__proto__` or `constructor` is no board rather
  // than an inherited value without `indexOf`.
  if (!Object.hasOwn(AGE_RATING_SCALES, board)) return [];
  const scale = AGE_RATING_SCALES[board as AgeRatingBoard];
  const position = scale.indexOf(rating);
  if (position < 0) return [];
  return scale
    .slice(0, position + 1)
    .map((step) => `${board.toUpperCase()}:${step.toUpperCase()}`);
}

/** A board's label, region and badge for a step of its scale. */
export function ageRatingStep(board: AgeRatingBoard, rating: string) {
  return {
    organization: ORGANIZATIONS[board].name,
    region: ORGANIZATIONS[board].region,
    minimumAge: MINIMUM_AGES[board][rating] ?? null,
    imageUrl: `/age-ratings/${board}/${board}_${rating}.png`,
  };
}

export function resolveAgeRating(organizationName: string, ratingName: string) {
  const slug = organizationSlug(organizationName);
  if (!slug) return null;
  const organization = ORGANIZATIONS[slug];
  const rating = ratingSlug(slug, ratingName);

  return {
    organization: organization.name,
    region: organization.region,
    rating: ratingName,
    minimumAge: rating ? MINIMUM_AGES[slug][rating] : null,
    imageUrl: rating ? `/age-ratings/${slug}/${slug}_${rating}.png` : null,
  };
}
