// Spawned by og-cards-render.test.mts with --conditions=react-server, since
// the card modules are server-only. Draws every kind of card from pictures
// given as data: addresses, with `fetch` refusing anything else, and prints
// one JSON line of what came out. With OG_CARDS_OUT set to a folder, each
// card is also written there as <kind>.jpg, to be looked at.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import {
  isValidElement,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderCardJpeg } from "../../../../src/server/seo/og-render.ts";
import { ogFonts } from "../../../../src/server/seo/og-fonts.ts";
import { drawableCard } from "../../../../src/server/seo/og-text.ts";
import {
  OG_COLOR,
  ogCard,
  plainCard,
} from "../../../../src/server/seo/og-card.tsx";
import { sitePageWords } from "../../../../src/server/seo/site-pages.ts";
import {
  connectionsCard,
  profileCard,
  shelfCard,
  statsCard,
  walletCard,
  workspaceCard,
  yearCard,
} from "../../../../src/server/seo/og-person-cards.tsx";
import {
  awardCard,
  bingoCard,
  entryCard,
  journeyCard,
  listCard,
  pyramidCard,
  reviewCard,
  shotCard,
  tierlistCard,
} from "../../../../src/server/seo/og-content-cards.tsx";
import {
  arcadeDirectoryCard,
  arcadeGameCard,
  companyCard,
  gameCard,
} from "../../../../src/server/seo/og-catalogue-cards.tsx";
import { homeCard } from "../../../../src/server/seo/og-site-cards.tsx";
import { pictureGrid } from "../../../../src/server/seo/og-image-source.ts";

const asked: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("data:")) return realFetch(input, init);
  asked.push(url);
  throw new Error("a card reached the network");
}) as typeof fetch;

async function picture(
  width: number,
  height: number,
  format: "jpeg" | "webp" | "png",
  background = "#5865f2",
) {
  const image = sharp({
    create: { width, height, channels: format === "png" ? 4 : 3, background },
  });
  const bytes =
    format === "jpeg"
      ? await image.jpeg().toBuffer()
      : format === "webp"
        ? await image.webp().toBuffer()
        : await image.png().toBuffer();
  return `data:image/${format};base64,${bytes.toString("base64")}`;
}

const cover = await picture(264, 374, "jpeg", "#d3b55b");
const avatar = await picture(300, 200, "webp", "#7983f5");
const banner = await picture(1500, 500, "webp", "#17151b");
const shot = await picture(1280, 720, "webp", "#2d96ff");
const logo = await picture(400, 120, "png", "#00000000");
const covers = Array.from({ length: 24 }, () => cover);

const long = (words: number) =>
  Array.from({ length: words }, (_, index) => `palavra${index}`).join(" ");
const person = {
  username: "a".repeat(30),
  display_name: "Maria Eduarda dos Santos Albuquerque de Souza Pereira",
  verified: true,
  avatar_url: avatar,
};
const lang = "pt-BR" as const;

const cards: Record<string, () => Promise<{ element: ReactElement }>> = {
  plain: async () => ({ element: ogCard(plainCard(lang)) }),
  home: () => homeCard({ lang, covers }),
  about: async () => {
    const words = sitePageWords("about", lang);
    return {
      element: ogCard({ title: words.title, body: words.description }),
    };
  },
  profile: () =>
    profileCard({
      lang,
      profile: { ...person, banner_url: banner },
      body: long(60),
      counts: { games: 1234, reviews: 0, followers: 56 },
    }),
  "profile-private": () =>
    profileCard({
      lang,
      profile: { ...person, avatar_url: null },
      body: null,
      counts: null,
    }),
  library: () =>
    workspaceCard({
      lang,
      kind: "library",
      profile: person,
      count: 312,
      pictures: covers,
    }),
  gallery: () =>
    workspaceCard({
      lang,
      kind: "gallery",
      profile: person,
      count: 9,
      pictures: [shot, shot, shot],
    }),
  wallet: () =>
    walletCard({
      lang,
      profile: person,
      holdings: [
        { mineral: "COPPER", amount: 12, weight: 1, rank: 1 },
        { mineral: "RUBY", amount: 1, weight: 1, rank: 6 },
        { mineral: "GOLD", amount: 0, weight: 1, rank: 3 },
      ],
    }),
  connections: () =>
    connectionsCard({
      lang,
      profile: person,
      counts: { followers: 10, following: 0 },
    }),
  stats: () =>
    statsCard({
      lang,
      profile: person,
      totals: { minutes: 9000, sessions: 120, games: 40 },
      covers,
    }),
  year: () =>
    yearCard({
      lang,
      profile: person,
      year: 2026,
      totals: { games: 0, sessions: 0, minutes: 0, reviews: 0 },
      covers: [],
    }),
  shelf: () =>
    shelfCard({ lang, kind: "awards", profile: person, count: 3, covers }),
  review: () =>
    reviewCard({
      lang,
      gameName: long(20),
      cover: null,
      person,
      createdAt: "2026-10-15T12:00:00Z",
      rating: 90,
      mode: "stars_5",
      recommended: null,
      title: long(20),
      excerpt: null,
      covered: "spoiler",
    }),
  entry: () =>
    entryCard({
      lang,
      gameName: "Celeste",
      cover,
      person,
      playedOn: "2026-10-15",
      minutes: 135,
      note: long(80),
      covered: null,
    }),
  journey: () =>
    journeyCard({
      lang,
      title: long(20),
      gameName: "Celeste",
      cover,
      hero: banner,
      person,
      sessions: 3,
      minutes: 600,
    }),
  list: () =>
    listCard({
      lang,
      name: long(20),
      body: long(60),
      ranked: true,
      count: 24,
      covers,
      person,
    }),
  tierlist: () =>
    tierlistCard({
      lang,
      name: "Meus favoritos 🏆",
      body: null,
      count: 6,
      rows: [
        { label: "S", color: "#ff7f7f", covers: covers.slice(0, 6) },
        { label: "A", color: "#ffbf7f", covers: [] },
      ],
      person,
    }),
  // Five rows holding 1 to 5: the top two full, the third with one of its
  // three, the fourth empty, and the last given more than its five (only
  // five are drawn), under labels of one letter and of thirty characters.
  pyramid: () =>
    pyramidCard({
      lang,
      name: long(20),
      body: long(30),
      count: 9,
      rows: [
        { label: "S", color: "#ff7f7f", covers: [cover] },
        { label: "A", color: "#ffbf7f", covers: [cover, cover] },
        { label: "c".repeat(30), color: "not a colour", covers: [cover] },
        { label: "C", color: "#ffff7f", covers: [] },
        { label: "D", color: "#bfff7f", covers: covers.slice(0, 7) },
      ],
      person,
    }),
  "pyramid-empty": () =>
    pyramidCard({
      lang,
      name: "Pirâmide",
      body: null,
      count: 0,
      rows: ["S", "A", "B", "C", "D"].map((label) => ({
        label,
        color: "#ff7f7f",
        covers: [],
      })),
      person: { ...person, avatar_url: null },
    }),
  // A full card but for the third row, which holds one game beside FREE, and
  // a cover handed for the centre, which is never drawn.
  bingo: () =>
    bingoCard({
      lang,
      name: long(20),
      body: long(30),
      count: 21,
      cells: Array.from({ length: 25 }, (_, cell) =>
        cell < 10 || cell > 14 || cell === 11 || cell === 12 ? cover : null,
      ),
      person,
    }),
  "bingo-empty": () =>
    bingoCard({
      lang: "es",
      name: "Bingo",
      body: null,
      count: 0,
      cells: Array.from({ length: 25 }, () => null),
      person: { ...person, avatar_url: null },
    }),
  award: () =>
    awardCard({
      lang,
      name: "Game of the Year",
      year: 2026,
      body: long(40),
      categories: 12,
      winners: 10,
      rows: [
        { category: long(8), winner: long(8), cover },
        { category: "Trilha", winner: "Celeste", cover: null },
      ],
      person,
    }),
  shot: () =>
    shotCard({
      lang,
      clip: true,
      gameName: "Bayonetta 3",
      picture: shot,
      cover,
      person,
      description: long(30),
      covered: null,
    }),
  "shot-sensitive": () =>
    shotCard({
      lang,
      clip: false,
      gameName: "Bayonetta 3",
      picture: null,
      cover: null,
      person,
      description: null,
      covered: "sensitive",
    }),
  game: () =>
    gameCard({
      lang,
      name: "The Legend of Zelda: Tears of the Kingdom",
      year: 2023,
      credit: ["Nintendo EPD", "Nintendo Switch"],
      cover,
      hero: banner,
      community: { rating: 87, count: 1 },
    }),
  company: () =>
    companyCard({
      lang,
      name: "505 Games",
      logo,
      published: 120,
      developed: 0,
      covers,
    }),
  arcade: () =>
    arcadeGameCard({
      lang,
      name: "Space Rocks",
      tagline: long(30),
      developer: "Estúdio Exemplo Ltda.",
      cover: shot,
      icon: avatar,
    }),
  "arcade-directory": () => arcadeDirectoryCard({ lang, tiles: [] }),
};

/** What a card sets its quiet text in, read by `quiet`. */
type Quiet = {
  /** Every text transform, with the colour it is drawn in. */
  transformed: string[];
  /** Every positive letter spacing, with the colour it is drawn in. */
  tracked: string[];
  /** The words drawn in the muted grey: the captions and the quiet facts. */
  muted: string[];
  /** Every word drawn, whatever its colour. */
  words: string[];
};

/**
 * How a card sets its text, read from the tree the renderer draws (its
 * components called, as `drawableCard` does).
 */
function quiet(
  node: ReactNode,
  colour: string | undefined,
  seen: Quiet,
): Quiet {
  if (typeof node === "string" || typeof node === "number") {
    if (colour === OG_COLOR.muted) seen.muted.push(String(node));
    seen.words.push(String(node));
  } else if (Array.isArray(node)) {
    for (const child of node) quiet(child, colour, seen);
  } else if (
    isValidElement<{ style?: CSSProperties; children?: ReactNode }>(node)
  ) {
    const style = node.props.style ?? {};
    const own = typeof style.color === "string" ? style.color : colour;
    const where = own ?? "inherit";
    if (style.textTransform && style.textTransform !== "none")
      seen.transformed.push(`${style.textTransform} in ${where}`);
    if (Number.parseFloat(String(style.letterSpacing ?? 0)) > 0)
      seen.tracked.push(`${style.letterSpacing} in ${where}`);
    quiet(node.props.children, own, seen);
  }
  return seen;
}

const out = process.env.OG_CARDS_OUT;
if (out) mkdirSync(out, { recursive: true });
const { covers: drawable } = ogFonts();
const seen: Record<
  string,
  {
    jpeg: boolean;
    bytes: number;
    width?: number;
    height?: number;
    alpha?: boolean;
  } & Quiet
> = {};
for (const [name, draw] of Object.entries(cards)) {
  const { element } = await draw();
  const bytes = await renderCardJpeg(element);
  const meta = await sharp(bytes).metadata();
  if (out) writeFileSync(path.join(out, `${name}.jpg`), bytes);
  seen[name] = {
    jpeg: bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff,
    bytes: bytes.length,
    width: meta.width,
    height: meta.height,
    alpha: meta.hasAlpha,
    ...quiet(drawableCard(element, drawable), undefined, {
      transformed: [],
      tracked: [],
      muted: [],
      words: [],
    }),
  };
}

// A ranked list's covers in its order, #2 without a cover and #4's unreadable:
// the tiles that are placed say which place each came from, so the card
// numbers them 1, 3, 5 and not 1, 2, 3.
const ranked = await pictureGrid(
  [cover, null, cover, "data:image/jpeg;base64,AAAA", cover],
  {
    columns: 3,
    tile: { width: 60, height: 80 },
    gap: 4,
    radius: 6,
    ground: "#17151b",
  },
);

console.log(
  JSON.stringify({
    cards: seen,
    asked,
    rankedSources: ranked?.tiles.map((tile) => tile.source) ?? null,
  }),
);
