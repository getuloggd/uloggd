/**
 * The search relevance corpus: what a person typing each query expects to see
 * first. Run by `npm run catalog:benchmark` against a full catalogue, where a
 * miss fails the run. Assertions are on positions and relations, not on
 * snapshots, so a new port or remaster entering the catalogue does not break
 * a fixture whose point still holds.
 *
 * - expectedTop: the first result matches.
 * - expectedTopN: each pattern appears somewhere in the first n.
 * - mustNotBeat: the first result matching `winner` ranks above every result
 *   matching `loser` (and the winner must be present in the first twelve).
 * - top: every one of the first n matches (a series query).
 * - canonicalTop: the first n are complete games (main, remake, remaster,
 *   expanded), not bundles, mods, packs or DLC.
 * - clean: no obscure (tier 1) or noise (tier 0) partial match in the top 10.
 * - not: a pattern that must stay out of the first n.
 */
export type SearchFixture = {
  query: string;
  expectedTop?: RegExp;
  expectedTopN?: { n: number; pattern: RegExp }[];
  mustNotBeat?: { winner: RegExp; loser: RegExp }[];
  top?: { n: number; pattern: RegExp };
  canonicalTop?: number;
  clean?: boolean;
  not?: { n: number; pattern: RegExp };
  notes?: string;
};

/** Mega Man X games other than X5, for "X5 beats its siblings". */
const OTHER_MEGA_MAN_X = /^Mega Man X(\d?|[2-46-9])$/;
const SPLIT_X5 = [
  "megaman x5",
  "mega man x5",
  "megamanx5",
  "mega man x 5",
  "Mega-Man X5",
];

export const SEARCH_CORPUS: SearchFixture[] = [
  // The case that started this pass: a specific sequel, typed with the
  // series name split, joined or hyphenated.
  ...SPLIT_X5.map((query): SearchFixture => ({
    query,
    expectedTop: /^Mega Man X5$/,
    mustNotBeat: [{ winner: /^Mega Man X5$/, loser: OTHER_MEGA_MAN_X }],
    notes:
      "A sequence identifier (X5) must dominate catalogue relevance: X and X4 are better known but the wrong game.",
  })),
  {
    query: "mega man",
    expectedTop: /^Mega Man$/,
    top: { n: 5, pattern: /^Mega Man/ },
    notes: "The series name returns the series.",
  },
  {
    query: "megaman",
    expectedTop: /^Mega Man$/,
    top: { n: 5, pattern: /^Mega Man/ },
    notes: "Joined spelling of a split name.",
  },
  {
    query: "finalfantasy",
    top: { n: 5, pattern: /^Final Fantasy/ },
    canonicalTop: 3,
    notes: "Joined spelling of a split name.",
  },
  {
    query: "final fantasy 7",
    expectedTop: /^Final Fantasy VII$/,
    mustNotBeat: [
      { winner: /^Final Fantasy VII$/, loser: /^Final Fantasy (X|VI|VIII)$/ },
    ],
    notes: "Arabic 7 is the roman VII.",
  },
  {
    query: "ff7",
    expectedTop: /^Final Fantasy VII$/,
    notes: "Catalogue alias.",
  },
  {
    query: "gta 5",
    expectedTop: /^Grand Theft Auto V$/,
    notes: "Catalogue alias.",
  },
  {
    query: "gta5",
    expectedTop: /^Grand Theft Auto V$/,
    notes: "Catalogue alias, joined.",
  },
  {
    query: "gta v",
    expectedTop: /^Grand Theft Auto V$/,
    mustNotBeat: [
      {
        winner: /^Grand Theft Auto V$/,
        loser: /^Grand Theft Auto: Vice City$/,
      },
    ],
    notes: "V is the fifth game here, not the start of Vice City.",
  },
  {
    query: "resident evil 4",
    expectedTop: /^Resident Evil 4$/,
    mustNotBeat: [
      {
        winner: /^Resident Evil 4$/,
        loser: /^Resident Evil( [235-9]| Village)?$/,
      },
    ],
  },
  {
    query: "residentevil4",
    expectedTop: /^Resident Evil 4$/,
    notes: "Joined spelling with the number attached.",
  },
  {
    query: "re4",
    expectedTop: /^Resident Evil 4$/,
    notes: "Catalogue alias.",
  },
  {
    query: "dark souls 3",
    expectedTop: /^Dark Souls III$/,
    mustNotBeat: [{ winner: /^Dark Souls III$/, loser: /^Dark Souls( II)?$/ }],
    notes: "3 is III.",
  },
  {
    query: "darksouls3",
    expectedTop: /^Dark Souls III$/,
    mustNotBeat: [{ winner: /^Dark Souls III$/, loser: /^Dark Souls( II)?$/ }],
    notes: "Joined, with an arabic number for a roman one.",
  },
  {
    query: "dark souls iii",
    expectedTop: /^Dark Souls III$/,
  },
  {
    query: "witchr",
    expectedTop: /^The Witcher/,
    expectedTopN: [{ n: 3, pattern: /^The Witcher$/ }],
    not: { n: 3, pattern: /^WitchRider$/ },
    notes:
      "A typo of a known series: the series first, the first game near the top.",
  },
  {
    query: "witchr 3",
    expectedTop: /^The Witcher 3: Wild Hunt$/,
    mustNotBeat: [
      {
        winner: /^The Witcher 3: Wild Hunt$/,
        loser:
          /^(Bubble Witch 3 Saga|Witch & Hero III|Adorable Witch 3|The Witcher( 2: Assassins of Kings)?)$/,
      },
    ],
    notes:
      "A typo plus a number: the number picks the sequel, the typo still finds the series.",
  },
  {
    query: "witcher 3",
    expectedTop: /^The Witcher 3: Wild Hunt$/,
  },
  {
    query: "zelda breath",
    expectedTop: /^The Legend of Zelda: Breath of the Wild$/,
    not: { n: 5, pattern: /^Breath of the NES$/ },
  },
  {
    query: "botw",
    expectedTop: /^The Legend of Zelda: Breath of the Wild$/,
    notes: "Catalogue alias.",
  },
  {
    query: "zeldaa",
    top: { n: 3, pattern: /Zelda/ },
    notes: "A doubled letter still finds the series.",
  },
  {
    query: "chrono trig",
    expectedTop: /^Chrono Trigger$/,
  },
  {
    query: "pokemon emerald",
    expectedTop: /^Pok[eé]mon Emerald( Version)?$/,
  },
  {
    query: "super mario world",
    expectedTop: /^Super Mario World$/,
  },
  // Kept from the first corpus: series words, accents, prefixes and noise.
  {
    query: "mario",
    top: { n: 5, pattern: /Mario/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "zelda",
    top: { n: 5, pattern: /The Legend of Zelda/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "pokemon",
    top: { n: 5, pattern: /^Pok[eé]mon/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "pokémon",
    top: { n: 5, pattern: /^Pok[eé]mon/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "portal",
    expectedTop: /^Portal$/,
    expectedTopN: [{ n: 3, pattern: /^Portal 2$/ }],
    canonicalTop: 2,
  },
  {
    query: "halo",
    top: { n: 5, pattern: /^Halo/ },
    canonicalTop: 3,
    clean: true,
  },
  {
    query: "minecraft",
    expectedTop: /^Minecraft/,
    top: { n: 3, pattern: /^Minecraft/ },
  },
  {
    query: "resident",
    top: { n: 5, pattern: /^Resident Evil/ },
    canonicalTop: 5,
    clean: true,
  },
  {
    query: "gta san",
    expectedTop: /^Grand Theft Auto: San Andreas$/,
  },
  {
    query: "final fantasi",
    top: { n: 5, pattern: /^Final Fantasy/ },
    canonicalTop: 3,
  },
  { query: "the", canonicalTop: 3, clean: true },
  { query: "game", canonicalTop: 3, clean: true },
];
