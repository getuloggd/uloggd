import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A list's statistics, worked out from the games on it.
 *
 * Pure and free of the server, because the counting is where the judgements
 * live, and they are tested here rather than read off a page:
 *
 * - the score is uloggd's own community average (what the game page shows as
 *   "Nota da comunidade"), never IGDB's, which the catalogue does not keep
 *   (docs/architecture/catalog-and-community.md). A game nobody here has
 *   rated has no score: it is counted and said, never drawn at zero;
 * - a tier's median, not its mean, marks where the tier sits, so one game the
 *   crowd hated does not drag a tier of favourites to the left;
 * - a game counts once per name in a field, so a game that is an RPG and an
 *   adventure is one of each, and the bars of a field add up to more than the
 *   list. Past eight names the rest fold into "Outros", which counts the
 *   games that have any of them, when that is two names or more;
 * - a breakdown with fewer than two names, or where no name is shared by two
 *   games, says nothing a reader could not see on the board, and is left out.
 */

/** One thing a game is: a genre, a platform, a studio, a series. */
export type StatFacet = { name: string; href: string | null };

export type ListStatsGame = {
  igdbId: number;
  slug: string;
  name: string;
  coverUrl: string;
  fallbackUrl: string;
  /** The tier it sits in on a tierlist; null on any other list. */
  tierId: string | null;
  releaseYear: number | null;
  releaseTimestamp: number | null;
  genres: StatFacet[];
  themes: StatFacet[];
  platforms: StatFacet[];
  developers: StatFacet[];
  series: StatFacet | null;
  /** The community's average, 0 to 100, or null when nobody rated it. */
  score: number | null;
  /** How many people that average is of. */
  scoreCount: number;
};

export type ListStatsTier = { id: string; label: string; color: string };

export type GameRef = { igdbId: number; slug: string; name: string };

export type PlotDot = GameRef & {
  coverUrl: string;
  fallbackUrl: string;
  score: number;
  scoreCount: number;
  /**
   * Which line of the row it sits on: 0 the middle, then one above, one
   * below, two above... (`laneOffset`). Dots closer than the row's
   * separation take the next line, so equal scores stack instead of hiding.
   */
  lane: number;
};

export type PlotRow = ListStatsTier & {
  /** Every game in the tier, with a score or without. */
  games: number;
  /** The scored games, lowest score first. */
  dots: PlotDot[];
  unscored: GameRef[];
  median: number | null;
  /** How many lines its dots take, which is how tall the row is. */
  lanes: number;
};

export type BreakdownKey =
  "genres" | "decades" | "platforms" | "developers" | "series" | "themes";

export type BreakdownRow = {
  /** The name, or the decade's first year for `decades`; empty on "Outros". */
  name: string;
  /** Games with this name. */
  count: number;
  href: string | null;
  /** Only on "Outros": how many names were folded into it. */
  folded?: number;
};

export type Breakdown = {
  key: BreakdownKey;
  rows: BreakdownRow[];
  /** Games with at least one name here. */
  counted: number;
  /** Games with none: unknown to the catalogue, or nothing listed. */
  missing: number;
};

export type ListStats = {
  /** Distinct games counted. */
  games: number;
  scored: number;
  averageScore: number | null;
  /** The score axis: from and to, in tens, at least forty apart. */
  domain: [number, number];
  ticks: number[];
  /**
   * The tiers that hold a game, in the list's order, on a tierlist with at
   * least `PLOT_MIN_SCORED` scored games; null otherwise.
   */
  plot: PlotRow[] | null;
  /**
   * Of every two scored games in different tiers, the share where the one
   * in the higher tier has the higher score (a tie counts half).
   */
  agreement: { share: number; pairs: number } | null;
  /** The scored game whose tier is furthest from where its score puts it. */
  contrarian: {
    game: GameRef;
    score: number;
    tier: ListStatsTier;
    /** Placed higher than the crowd rates it (positive) or lower. */
    direction: 1 | -1;
  } | null;
  /** The best-rated game, on a list without tiers (the plot shows it there). */
  best: { game: GameRef; score: number } | null;
  oldest: { game: GameRef; year: number } | null;
  newest: { game: GameRef; year: number } | null;
  breakdowns: Breakdown[];
};

/** Names drawn before the rest fold into "Outros". */
export const BREAKDOWN_TOP = 8;
/** Lines a row's dots may take before they overlap, ringed. */
export const PLOT_MAX_LANES = 9;
/** Scored games a dot plot needs before it says anything. */
export const PLOT_MIN_SCORED = 3;

const hasScore = (
  game: ListStatsGame,
): game is ListStatsGame & { score: number } =>
  game.score !== null && Number.isFinite(game.score) && game.scoreCount > 0;

const refOf = (game: ListStatsGame): GameRef => ({
  igdbId: game.igdbId,
  slug: game.slug,
  name: game.name,
});

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The axis: the scores' range widened to tens, and to at least forty points
 * (downwards first, so the good end stays put), inside 0 to 100. Narrower
 * than the whole scale because most scores sit between 60 and 90, and a
 * 0-100 axis would crowd every dot into its right third.
 */
export function scoreDomain(scores: number[]): {
  domain: [number, number];
  ticks: number[];
} {
  let low = 0;
  let high = 100;
  if (scores.length) {
    low = Math.max(0, Math.floor(Math.min(...scores) / 10) * 10);
    high = Math.min(100, Math.ceil(Math.max(...scores) / 10) * 10);
    while (high - low < 40) {
      if (low > 0) low -= 10;
      else if (high < 100) high += 10;
      else break;
    }
  }
  const ticks: number[] = [];
  for (let tick = low; tick <= high; tick += 10) ticks.push(tick);
  return { domain: [low, high], ticks };
}

/**
 * Lines for a row's dots, given their scores lowest first: each takes the
 * first line whose last dot is at least `separation` behind it. Past
 * `maxLanes` a dot shares the line that has been free longest, and its ring
 * keeps it apart from the one it overlaps.
 */
export function assignLanes(
  scores: number[],
  separation: number,
  maxLanes = PLOT_MAX_LANES,
): number[] {
  const last: number[] = [];
  return scores.map((score) => {
    let lane = last.findIndex((previous) => score - previous >= separation);
    if (lane === -1)
      lane =
        last.length < maxLanes ? last.length : last.indexOf(Math.min(...last));
    last[lane] = score;
    return lane;
  });
}

/** A lane as steps from the row's middle: 0, -1, 1, -2, 2... */
export function laneOffset(lane: number) {
  return lane === 0 ? 0 : (lane % 2 ? -1 : 1) * Math.ceil(lane / 2);
}

/**
 * How often the tiers' order agrees with the community: over every pair of
 * scored games in different tiers, the share where the one in the higher
 * tier (the lower index) has the higher score, a tie counting half.
 */
export function tierAgreement(
  scored: { tier: number; score: number }[],
): { share: number; pairs: number } | null {
  let pairs = 0;
  let agree = 0;
  for (let a = 0; a < scored.length; a += 1)
    for (let b = a + 1; b < scored.length; b += 1) {
      const one = scored[a];
      const other = scored[b];
      if (one.tier === other.tier) continue;
      pairs += 1;
      const [higher, lower] =
        one.tier < other.tier ? [one, other] : [other, one];
      if (higher.score > lower.score) agree += 1;
      else if (higher.score === lower.score) agree += 0.5;
    }
  return pairs ? { share: agree / pairs, pairs } : null;
}

/** Points a contrarian pick must stand from the games on the other side. */
export const CONTRARIAN_MIN_POINTS = 10;

/**
 * The game whose place on the board is furthest from its place by score.
 *
 * Both places are mid-ranks among the scored games, scaled to 0 (bottom) to
 * 1 (top), so a game alone at the top tier with the lowest score is 1 apart,
 * and games sharing a tier or a score share a place. The first of equals in
 * the list wins, a game placed above the crowd before one placed below it.
 *
 * Ranks alone made a pick of a point's difference: a game at 79 in S over
 * an A at 80 and 81, or a B at 80 among games that were nearly all 80. So
 * a game only counts when its score is at least `CONTRARIAN_MIN_POINTS`
 * from the median of the games on the other side of it (below its tier
 * when it is placed above the crowd, above its tier when below), and a
 * board whose games all have one score has no pick at all.
 */
export function contrarianPick<T extends { tier: number; score: number }>(
  scored: T[],
): { item: T; gap: number } | null {
  const n = scored.length;
  if (n < 2) return null;
  if (scored.every((item) => item.score === scored[0].score)) return null;
  let best: { item: T; gap: number } | null = null;
  for (const item of scored) {
    let belowTier = 0;
    let sameTier = 0;
    let belowScore = 0;
    let sameScore = 0;
    for (const other of scored) {
      if (other.tier > item.tier) belowTier += 1;
      else if (other.tier === item.tier) sameTier += 1;
      if (other.score < item.score) belowScore += 1;
      else if (other.score === item.score) sameScore += 1;
    }
    const tierPlace = (belowTier + (sameTier - 1) / 2) / (n - 1);
    const scorePlace = (belowScore + (sameScore - 1) / 2) / (n - 1);
    const gap = tierPlace - scorePlace;
    if (gap === 0) continue;
    const otherSide = median(
      scored
        .filter((other) =>
          gap > 0 ? other.tier > item.tier : other.tier < item.tier,
        )
        .map((other) => other.score),
    );
    if (
      otherSide === null ||
      (gap > 0 ? otherSide - item.score : item.score - otherSide) <
        CONTRARIAN_MIN_POINTS
    )
      continue;
    if (
      !best ||
      Math.abs(gap) > Math.abs(best.gap) + 1e-9 ||
      (Math.abs(Math.abs(gap) - Math.abs(best.gap)) <= 1e-9 &&
        gap > 0 &&
        best.gap < 0)
    )
      best = { item, gap };
  }
  return best;
}

type Valued = (game: ListStatsGame) => StatFacet[];

/**
 * One breakdown: games counted by the names they have, most first (decades
 * in their own order, oldest first), past eight names the rest folded into
 * one row that counts the games with any of them. Null when it would say
 * nothing.
 */
export function tallyBreakdown(
  key: BreakdownKey,
  games: ListStatsGame[],
  valuesOf: Valued,
  { chronological = false }: { chronological?: boolean } = {},
): Breakdown | null {
  const tally = new Map<string, BreakdownRow>();
  const namesPerGame: string[][] = [];
  let counted = 0;
  let missing = 0;
  for (const game of games) {
    const names = new Map<string, StatFacet>();
    for (const facet of valuesOf(game)) {
      const name = facet.name.trim();
      if (name && !names.has(name)) names.set(name, facet);
    }
    namesPerGame.push([...names.keys()]);
    if (!names.size) {
      missing += 1;
      continue;
    }
    counted += 1;
    for (const [name, facet] of names) {
      const row = tally.get(name) ?? { name, count: 0, href: null };
      row.count += 1;
      row.href ??= facet.href;
      tally.set(name, row);
    }
  }
  const rows = [...tally.values()].sort(
    chronological
      ? (a, b) => Number(a.name) - Number(b.name)
      : (a, b) => b.count - a.count || a.name.localeCompare(b.name),
  );
  if (rows.length < 2 || Math.max(...rows.map((row) => row.count)) < 2)
    return null;
  // "Outros" stands for two names or more: a ninth name alone is as short to
  // draw as the row that would hide it.
  if (chronological || rows.length <= BREAKDOWN_TOP + 1)
    return { key, rows, counted, missing };
  const kept = rows.slice(0, BREAKDOWN_TOP);
  const keptNames = new Set(kept.map((row) => row.name));
  return {
    key,
    rows: [
      ...kept,
      {
        name: "",
        count: namesPerGame.filter((names) =>
          names.some((name) => !keptNames.has(name)),
        ).length,
        href: null,
        folded: rows.length - BREAKDOWN_TOP,
      },
    ],
    counted,
    missing,
  };
}

/**
 * The count a breakdown's bars are drawn against: its longest named row.
 * "Outros" adds up several names, so it was often the longest and shrank
 * every named bar; it is left out of the peak, and its own bar stops at the
 * full width (`barPercent`).
 */
export function breakdownPeak(rows: BreakdownRow[]) {
  return Math.max(
    1,
    ...rows.filter((row) => row.folded === undefined).map((row) => row.count),
  );
}

/** A bar's width in percent of the peak: 3 at least, 100 at most. */
export function barPercent(count: number, peak: number) {
  return Math.min(100, Math.max(3, Math.round((count / peak) * 100)));
}

const releaseKey = (game: ListStatsGame) =>
  game.releaseTimestamp ?? Date.UTC(game.releaseYear ?? 0, 0, 1) / 1000;

/**
 * Everything the statistics section draws, from the list's games in the
 * list's order (and its tiers, on a tierlist).
 */
export function computeListStats({
  games: listed,
  tiers,
}: {
  games: ListStatsGame[];
  tiers: ListStatsTier[] | null;
}): ListStats {
  // A game counts once, where it first appears.
  const seen = new Set<number>();
  const games = listed.filter((game) =>
    seen.has(game.igdbId) ? false : (seen.add(game.igdbId), true),
  );
  const scored = games.filter(hasScore);
  const { domain, ticks } = scoreDomain(scored.map((game) => game.score));
  const averageScore = scored.length
    ? scored.reduce((sum, game) => sum + game.score, 0) / scored.length
    : null;

  let plot: PlotRow[] | null = null;
  let agreement: ListStats["agreement"] = null;
  let contrarian: ListStats["contrarian"] = null;
  if (tiers) {
    const tierIndex = new Map(tiers.map((tier, index) => [tier.id, index]));
    const placed = scored.flatMap((game) => {
      const tier =
        game.tierId === null ? undefined : tierIndex.get(game.tierId);
      return tier === undefined ? [] : [{ game, tier, score: game.score }];
    });
    const scoredTiers = new Set(placed.map((one) => one.tier)).size;
    if (placed.length >= PLOT_MIN_SCORED) {
      // Equal scores always stack; on a wide axis, so do scores a point or
      // two apart, which would sit closer than a dot is wide on a phone.
      const separation = Math.max(1, (domain[1] - domain[0]) / 60);
      plot = tiers.flatMap((tier) => {
        const members = games.filter((game) => game.tierId === tier.id);
        if (!members.length) return [];
        const withScore = members
          .filter(hasScore)
          .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name));
        const lanes = assignLanes(
          withScore.map((game) => game.score),
          separation,
        );
        return [
          {
            ...tier,
            games: members.length,
            dots: withScore.map((game, index) => ({
              ...refOf(game),
              coverUrl: game.coverUrl,
              fallbackUrl: game.fallbackUrl,
              score: game.score,
              scoreCount: game.scoreCount,
              lane: lanes[index],
            })),
            unscored: members.filter((game) => !hasScore(game)).map(refOf),
            median: median(withScore.map((game) => game.score)),
            lanes: Math.max(1, ...lanes.map((lane) => lane + 1)),
          },
        ];
      });
    }
    if (scoredTiers >= 2) {
      const reading = tierAgreement(placed);
      // A handful of pairs is a coin toss, not an agreement.
      if (reading && reading.pairs >= 6) agreement = reading;
      if (placed.length >= 6) {
        const pick = contrarianPick(placed);
        if (pick && Math.abs(pick.gap) >= 0.4)
          contrarian = {
            game: refOf(pick.item.game),
            score: pick.item.score,
            tier: tiers[pick.item.tier],
            direction: pick.gap > 0 ? 1 : -1,
          };
      }
    }
  }

  let best: ListStats["best"] = null;
  if (!tiers && scored.length >= 2) {
    const top = scored.reduce((winner, game) =>
      game.score > winner.score ||
      (game.score === winner.score && game.scoreCount > winner.scoreCount)
        ? game
        : winner,
    );
    best = { game: refOf(top), score: top.score };
  }

  const dated = games.filter((game) => game.releaseYear !== null);
  let oldest: ListStats["oldest"] = null;
  let newest: ListStats["newest"] = null;
  if (dated.length >= 2) {
    const first = dated.reduce((pick, game) =>
      releaseKey(game) < releaseKey(pick) ? game : pick,
    );
    const last = dated.reduce((pick, game) =>
      releaseKey(game) > releaseKey(pick) ? game : pick,
    );
    if (first.releaseYear !== last.releaseYear) {
      oldest = { game: refOf(first), year: first.releaseYear! };
      newest = { game: refOf(last), year: last.releaseYear! };
    }
  }

  const breakdowns = [
    tallyBreakdown("genres", games, (game) => game.genres),
    tallyBreakdown(
      "decades",
      games,
      (game) =>
        game.releaseYear === null
          ? []
          : [
              {
                name: String(Math.floor(game.releaseYear / 10) * 10),
                href: null,
              },
            ],
      { chronological: true },
    ),
    tallyBreakdown("platforms", games, (game) => game.platforms),
    tallyBreakdown("developers", games, (game) => game.developers),
    tallyBreakdown("series", games, (game) =>
      game.series ? [game.series] : [],
    ),
    tallyBreakdown("themes", games, (game) => game.themes),
  ].filter((breakdown): breakdown is Breakdown => breakdown !== null);

  return {
    games: games.length,
    scored: scored.length,
    averageScore,
    domain,
    ticks,
    plot,
    agreement,
    contrarian,
    best,
    oldest,
    newest,
    breakdowns,
  };
}

/** Games a list needs before its statistics are more than its board. */
export const STATS_MIN_GAMES = 3;

/**
 * The figures the placeholder draws, from what the page knows before the
 * scores are read: how many games each tier holds (null without tiers).
 * It counts as if every game had a score and the release years differed,
 * the common case: a tierlist waits with the average, the agreement where
 * the tiers make enough pairs, and the two ends of the release dates, and
 * a collection with four (the best score in place of the agreement). The
 * contrarian pick is left out: it needs ten points against the other side,
 * which a board that agrees with the crowd, or one few here have rated,
 * does not give, and a figure the placeholder drew and the section then
 * withheld took a row away when the section arrived.
 */
export function expectedStatTiles(tierSizes: number[] | null): number {
  if (!tierSizes) return 4;
  const games = tierSizes.reduce((sum, size) => sum + size, 0);
  const tiers = tierSizes.filter((size) => size > 0).length;
  const crossPairs =
    (games * (games - 1)) / 2 -
    tierSizes.reduce((sum, size) => sum + (size * (size - 1)) / 2, 0);
  return 3 + Number(tiers >= 2 && crossPairs >= 6);
}

/** Whether there is anything at all to draw. */
export function statsWorthDrawing(stats: ListStats) {
  return (
    stats.games >= STATS_MIN_GAMES &&
    Boolean(
      stats.averageScore !== null ||
      stats.oldest ||
      stats.plot ||
      stats.breakdowns.length,
    )
  );
}

/** A score as the page writes it: whole, or with one decimal (a median). */
export function formatScore(value: number, lang: UiLang) {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(
    value,
  );
}

/** "Anos 90", "1990s", "Años 90"; "Anos 2010" from 2000 on, as people say it. */
export function decadeLabel(decade: number, lang: UiLang) {
  if (lang === "en") return `${decade}s`;
  const short = decade < 2000 ? String(decade).slice(2) : String(decade);
  return lang === "pt-BR" ? `Anos ${short}` : `Años ${short}`;
}
