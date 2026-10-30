import "server-only";
import {
  formatRating,
  ratingOutOfFive,
} from "@/features/reviews/review-rating";
import { playtime, playtimeHours } from "@/features/play/playtime";
import { BINGO_FREE_CELL, PYRAMID_ROWS } from "@/features/lists/lists-types";
import { calendarDate } from "@/shared/utils/dates";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  Body,
  Brand,
  Byline,
  Cover,
  OG_COLOR,
  OG_MEASURE,
  PlayMark,
  Plate,
  RecommendMark,
  Spread,
  Stack,
  Stars,
  Title,
  type OgPerson,
  type ShareDrawing,
} from "./og-card";
import { bleedArt, coverArt, wallArt, type Art } from "./og-art";
import {
  coverSize,
  coverStrip,
  igdbImageSize,
  renderableImage,
} from "./og-image-source";
import { numberText } from "./og-person-cards";

/**
 * The cards for something a person made: a review, a session, a journey, a
 * list, a tier list (in rows or a pyramid), a bingo card, an awards edition,
 * a shot or a clip. Each names the thing in its title, says what it holds in
 * the head, ends with its author (`Byline`, the mark included) and shows the
 * game, the covers or the picture as the art.
 *
 * The spoiler and sensitive rules are the caller's to apply, by what it
 * passes: a covered text arrives as null with `covered` saying why, and a
 * covered picture is never passed at all, so it is never fetched.
 */

/** Why a text or a picture is held back. */
export type Covered = "spoiler" | "sensitive" | null;

export type OgAuthor = OgPerson & { avatar_url: string | null };

function author(person: OgAuthor) {
  return renderableImage(person.avatar_url, { width: 88, height: 88 });
}

/** The sentence a held-back text is replaced by. */
function coveredLine(covered: Covered, lang: UiLang) {
  return covered === "sensitive"
    ? tri(
        lang,
        "Conteúdo sensível. Abra no uloggd para ver.",
        "Sensitive content. Open on uloggd to see it.",
        "Contenido sensible. Ábrelo en uloggd para verlo.",
      )
    : tri(lang, "Contém spoilers.", "Contains spoilers.", "Contiene spoilers.");
}

function plural(
  count: number,
  lang: UiLang,
  one: [string, string, string],
  many: [string, string, string],
) {
  return `${numberText(count, lang)} ${tri(lang, ...(count === 1 ? one : many))}`;
}

const GAMES: [[string, string, string], [string, string, string]] = [
  ["jogo", "game", "juego"],
  ["jogos", "games", "juegos"],
];

/**
 * A head's facts on one line in the title's colour, a zero or a missing one
 * left out: a session's day and time, a list's count, an edition's year and
 * what it decided.
 */
function Facts({ items }: { items: (string | null)[] }) {
  const shown = items.filter(Boolean);
  if (!shown.length) return null;
  return (
    <Body
      text={shown.join(" · ")}
      lines={1}
      style={{ color: OG_COLOR.fg, fontWeight: 600 }}
    />
  );
}

/**
 * A verdict as the review gives it: stars and the score in the review's own
 * scale ("4,5/5", "85/100", "4/5" for a level, whole stars), or the yes or
 * no of a recommendation.
 */
function Verdict({
  rating,
  mode,
  recommended,
  lang,
}: {
  rating: number | null;
  mode: string | null;
  recommended: boolean | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const words = (text: string) => (
    <span
      style={{
        fontSize: 28,
        fontWeight: 700,
        color: OG_COLOR.fg,
        letterSpacing: -0.5,
        lineHeight: 1,
      }}
    >
      {text}
    </span>
  );
  if (mode === "recommend") {
    if (recommended === null) return null;
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <RecommendMark recommended={recommended} size={34} />
        {words(recommended ? t.recommended : t.notRecommended)}
      </div>
    );
  }
  if (rating === null) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
      <Stars
        outOfFive={ratingOutOfFive(rating)}
        size={32}
        halves={mode !== "level_5"}
      />
      {words(formatRating(rating, mode, lang))}
    </div>
  );
}

/** The review: the game, the verdict, the review's title and words. */
export async function reviewCard({
  lang,
  gameName,
  cover,
  person,
  createdAt,
  rating,
  mode,
  recommended,
  title,
  excerpt,
  covered,
}: {
  lang: UiLang;
  gameName: string;
  cover: string | null;
  person: OgAuthor;
  createdAt: string;
  rating: number | null;
  mode: string | null;
  recommended: boolean | null;
  title: string | null;
  /** The review's words, read and cut by the caller; null when covered. */
  excerpt: string | null;
  covered: Covered;
}): Promise<ShareDrawing> {
  const [art, avatar] = await Promise.all([
    coverArt({ cover, name: gameName, width: 480 }),
    author(person),
  ]);
  const text = covered ? coveredLine(covered, lang) : excerpt;
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Title text={gameName} size={54} lines={2} />
            <Verdict
              rating={rating}
              mode={mode}
              recommended={recommended}
              lang={lang}
            />
            {title ? (
              <Title
                text={title}
                size={29}
                lines={1}
                style={{ fontWeight: 700, letterSpacing: -0.6, marginTop: 6 }}
              />
            ) : null}
            {text ? (
              <Body
                text={text}
                lines={title ? 2 : 3}
                style={{
                  marginTop: title ? -8 : 4,
                  ...(covered ? { color: OG_COLOR.muted } : {}),
                }}
              />
            ) : null}
          </Stack>
        }
        foot={
          <Byline
            person={person}
            avatar={avatar}
            detail={calendarDate(createdAt, lang)}
          />
        }
      />
    ),
  };
}

/** A session: the game, the day and how long on one line, and the note. */
export async function entryCard({
  lang,
  gameName,
  cover,
  person,
  playedOn,
  minutes,
  note,
  covered,
}: {
  lang: UiLang;
  gameName: string;
  cover: string | null;
  person: OgAuthor;
  playedOn: string | null;
  minutes: number | null;
  /** The note's words, read and cut by the caller; null when covered. */
  note: string | null;
  covered: Covered;
}): Promise<ShareDrawing> {
  const [art, avatar] = await Promise.all([
    coverArt({ cover, name: gameName, width: 480 }),
    author(person),
  ]);
  const text = covered ? coveredLine(covered, lang) : note;
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Title text={gameName} size={64} lines={2} />
            <Facts
              items={[
                playedOn ? calendarDate(playedOn, lang) : null,
                minutes
                  ? tri(
                      lang,
                      `${playtime(minutes)} de jogo`,
                      `${playtime(minutes)} played`,
                      `${playtime(minutes)} de juego`,
                    )
                  : null,
              ]}
            />
            {text ? (
              <Body
                text={text}
                lines={3}
                style={covered ? { color: OG_COLOR.muted } : undefined}
              />
            ) : null}
          </Stack>
        }
        foot={<Byline person={person} avatar={avatar} />}
      />
    ),
  };
}

/** A journey: its title, the game, its sessions and hours. */
export async function journeyCard({
  lang,
  title,
  gameName,
  cover,
  hero,
  person,
  sessions,
  minutes,
}: {
  lang: UiLang;
  title: string;
  gameName: string;
  cover: string | null;
  hero: string | null;
  person: OgAuthor;
  sessions: number;
  minutes: number;
}): Promise<ShareDrawing> {
  const [art, avatar] = await Promise.all([
    coverArt({ cover, name: gameName, hero }),
    author(person),
  ]);
  const facts = [
    sessions
      ? plural(
          sessions,
          lang,
          ["sessão", "session", "sesión"],
          ["sessões", "sessions", "sesiones"],
        )
      : null,
    minutes
      ? tri(
          lang,
          `${playtimeHours(minutes, lang)} jogadas`,
          `${playtimeHours(minutes, lang)} played`,
          `${playtimeHours(minutes, lang)} jugadas`,
        )
      : null,
  ].filter(Boolean);
  const named = title.trim() && title.trim() !== gameName;
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Title text={named ? title : gameName} size={64} lines={2} />
            {named ? (
              <Body
                text={gameName}
                lines={1}
                style={{ color: OG_COLOR.fg, fontWeight: 600 }}
              />
            ) : null}
            {facts.length ? <Body text={facts.join(" · ")} lines={1} /> : null}
          </Stack>
        }
        foot={<Byline person={person} avatar={avatar} />}
      />
    ),
  };
}

/**
 * A list: its name and words, how many games, and its first covers as a
 * wall, numbered when the list is ranked (which is how its page says so).
 */
export async function listCard({
  lang,
  name,
  body,
  ranked,
  count,
  covers,
  person,
}: {
  lang: UiLang;
  name: string;
  /** The description's words, read and cut by the caller. */
  body: string | null;
  ranked: boolean;
  count: number;
  /** The first items' covers in order, null where one has none. */
  covers: (string | null)[];
  person: OgAuthor;
}): Promise<ShareDrawing> {
  const [art, avatar] = await Promise.all([
    wallArt(covers, { numbered: ranked, columns: 3 }),
    author(person),
  ]);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Title text={name} size={art ? 62 : 76} lines={art ? 3 : 2} />
            {body ? <Body text={body} lines={3} /> : null}
            <Facts items={[count ? plural(count, lang, ...GAMES) : null]} />
          </Stack>
        }
        foot={<Byline person={person} avatar={avatar} />}
      />
    ),
  };
}

/** One row of a tier list's board, with the addresses of its covers. */
export type TierRow = { label: string; color: string; covers: string[] };

function tierColor(color: string) {
  return /^#[0-9a-f]{6}$/i.test(color) ? color : OG_COLOR.blurple;
}

/**
 * A tier list: the board itself as the art, up to four rows of six covers,
 * each row's covers one picture (`coverStrip`).
 */
export async function tierlistCard({
  lang,
  name,
  body,
  count,
  rows,
  person,
}: {
  lang: UiLang;
  name: string;
  /** The description's words, read and cut by the caller. */
  body: string | null;
  count: number;
  rows: TierRow[];
  person: OgAuthor;
}): Promise<ShareDrawing> {
  const tile = { width: 70, height: 93, gap: 8, radius: 6 };
  const shown = rows.slice(0, 4);
  const [strips, avatar] = await Promise.all([
    Promise.all(
      shown.map((row) =>
        row.covers.length
          ? coverStrip(row.covers.slice(0, 6), tile, 1)
          : Promise.resolve(null),
      ),
    ),
    author(person),
  ]);
  const label = 92;
  const rowWidth = label + 6 * tile.width + 5 * tile.gap + 24;
  const width = rowWidth + 2 * OG_MEASURE.inset;
  const art: Art = {
    width,
    node: (
      <Plate
        width={width}
        style={{ flexDirection: "column", gap: 10, padding: OG_MEASURE.inset }}
      >
        {shown.length ? (
          shown.map((row, index) => (
            <div
              key={`${row.label}-${index}`}
              style={{
                display: "flex",
                width: rowWidth,
                height: tile.height + 20,
                borderRadius: 10,
                overflow: "hidden",
                background: OG_COLOR.raised,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  display: "flex",
                  width: label,
                  flexShrink: 0,
                  alignItems: "center",
                  justifyContent: "center",
                  padding: 8,
                  background: tierColor(row.color),
                }}
              >
                <Title
                  text={row.label}
                  size={[...row.label].length > 4 ? 18 : 30}
                  lines={2}
                  style={{
                    color: OG_COLOR.black,
                    textAlign: "center",
                    letterSpacing: -0.5,
                  }}
                />
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  paddingLeft: 12,
                }}
              >
                {strips[index] ? (
                  // The covers' corners and borders are in the picture.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={strips[index]!.image}
                    alt=""
                    width={strips[index]!.width}
                    height={tile.height}
                    style={{
                      width: strips[index]!.width,
                      height: tile.height,
                    }}
                  />
                ) : null}
              </div>
            </div>
          ))
        ) : (
          <Body
            text={tri(
              lang,
              "Tierlist ainda vazia",
              "Tier list is still empty",
              "Tierlist todavía vacía",
            )}
            lines={1}
            style={{ color: OG_COLOR.muted }}
          />
        )}
      </Plate>
    ),
  };
  return boardCard({ lang, name, body, count, art, person, avatar });
}

/**
 * A board's head and foot, whatever its shape (rows, a pyramid, a bingo
 * card): its name, its words and how many games it holds, then its author.
 */
function boardCard({
  lang,
  name,
  body,
  count,
  art,
  person,
  avatar,
}: {
  lang: UiLang;
  name: string;
  body: string | null;
  count: number;
  art: Art;
  person: OgAuthor;
  avatar: string | null;
}): ShareDrawing {
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Title text={name} size={58} lines={3} />
            {body ? <Body text={body} lines={3} /> : null}
            <Facts items={[count ? plural(count, lang, ...GAMES) : null]} />
          </Stack>
        }
        foot={<Byline person={person} avatar={avatar} />}
      />
    ),
  };
}

/**
 * A place on a board that holds no game: the same quiet tile `coverStrip`
 * leaves where a cover did not arrive, so an open place drawn in the markup
 * and one inside a row's picture read alike.
 */
function QuietTile({
  tile,
}: {
  tile: { width: number; height: number; radius: number };
}) {
  return (
    <div
      style={{
        display: "flex",
        width: tile.width,
        height: tile.height,
        flexShrink: 0,
        borderRadius: tile.radius,
        background: "rgba(255,255,255,0.06)",
        border: "2px solid rgba(255,255,255,0.12)",
      }}
    />
  );
}

/**
 * A row's covers as one picture (`coverStrip`), then a quiet tile for each
 * place left open. Without the picture (the worker's image slot was busy,
 * which marks the card to be drawn again in a minute) every place is quiet.
 */
function Places({
  strip,
  filled,
  places,
  tile,
}: {
  strip: { image: string; width: number } | null;
  filled: number;
  places: number;
  tile: { width: number; height: number; gap: number; radius: number };
}) {
  const open = strip ? places - filled : places;
  return (
    <div style={{ display: "flex", gap: tile.gap, flexShrink: 0 }}>
      {strip ? (
        // The covers' corners and borders are in the picture.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={strip.image}
          alt=""
          width={strip.width}
          height={tile.height}
          style={{ width: strip.width, height: tile.height }}
        />
      ) : null}
      {Array.from({ length: Math.max(0, open) }, (_, index) => (
        <QuietTile key={index} tile={tile} />
      ))}
    </div>
  );
}

/**
 * A pyramid: its five rows centred one over the other, the k-th holding k
 * places, each with its tier's colour and label, and its covers as one
 * picture (`coverStrip`). A place nobody filled is a quiet tile, so the
 * pyramid keeps its outline however full it is; an empty pyramid is that
 * outline, and costs no picture at all.
 */
export async function pyramidCard({
  lang,
  name,
  body,
  count,
  rows,
  person,
}: {
  lang: UiLang;
  name: string;
  /** The description's words, read and cut by the caller. */
  body: string | null;
  count: number;
  /** The five rows from the top, each with its games' covers in order. */
  rows: TierRow[];
  person: OgAuthor;
}): Promise<ShareDrawing> {
  const tile = { width: 63, height: 84, gap: 8, radius: 6 };
  const shown = rows.slice(0, PYRAMID_ROWS);
  // The k-th row from the top holds k games, as save_tierlist counts them.
  const covers = shown.map((row, index) => row.covers.slice(0, index + 1));
  const [strips, avatar] = await Promise.all([
    Promise.all(
      covers.map((row) =>
        row.length ? coverStrip(row, tile, 1) : Promise.resolve(null),
      ),
    ),
    author(person),
  ]);
  const label = 64;
  const rowWidth = (places: number) =>
    label + places * tile.width + (places - 1) * tile.gap + 24;
  const width = rowWidth(PYRAMID_ROWS) + 2 * OG_MEASURE.inset;
  const art: Art = {
    width,
    node: (
      <Plate
        width={width}
        style={{ flexDirection: "column", gap: 8, padding: OG_MEASURE.inset }}
      >
        {shown.map((row, index) => (
          <div
            key={`${row.label}-${index}`}
            style={{
              display: "flex",
              width: rowWidth(index + 1),
              height: tile.height + 16,
              borderRadius: 10,
              overflow: "hidden",
              background: OG_COLOR.raised,
              flexShrink: 0,
            }}
          >
            <div
              style={{
                display: "flex",
                width: label,
                flexShrink: 0,
                alignItems: "center",
                justifyContent: "center",
                padding: 6,
                background: tierColor(row.color),
              }}
            >
              <Title
                text={row.label}
                size={[...row.label].length > 2 ? 15 : 28}
                lines={[...row.label].length > 2 ? 3 : 1}
                style={{
                  color: OG_COLOR.black,
                  textAlign: "center",
                  letterSpacing: -0.4,
                }}
              />
            </div>
            <div
              style={{ display: "flex", alignItems: "center", paddingLeft: 12 }}
            >
              <Places
                strip={strips[index]}
                filled={covers[index].length}
                places={index + 1}
                tile={tile}
              />
            </div>
          </div>
        ))}
      </Plate>
    ),
  };
  return boardCard({ lang, name, body, count, art, person, avatar });
}

/** A bingo card is five cells by five (`BINGO_CELLS`), read row by row. */
const BINGO_SIDE = 5;

/**
 * A bingo card: its 25 cells as the card lays them out, each row's covers
 * one picture (`coverStrip`, which keeps an empty cell's place as a quiet
 * tile), and the FREE centre over its place with the site's lockup and the
 * word for it. Nobody's marks: the card is the same picture for everyone,
 * and each reader's marks are their own.
 */
export async function bingoCard({
  lang,
  name,
  body,
  count,
  cells,
  person,
}: {
  lang: UiLang;
  name: string;
  /** The description's words, read and cut by the caller. */
  body: string | null;
  count: number;
  /**
   * The 25 cells in order, each its game's cover or null when it holds none
   * (or its cover is missing); the centre (`BINGO_FREE_CELL`) is never read.
   */
  cells: (string | null)[];
  person: OgAuthor;
}): Promise<ShareDrawing> {
  const tile = { width: 72, height: 96, gap: 8, radius: 6 };
  const rows = Array.from({ length: BINGO_SIDE }, (_, row) =>
    Array.from({ length: BINGO_SIDE }, (_, column) => {
      const cell = row * BINGO_SIDE + column;
      return cell === BINGO_FREE_CELL ? null : (cells[cell] ?? null);
    }),
  );
  const [strips, avatar] = await Promise.all([
    Promise.all(
      rows.map((row) =>
        row.some(Boolean) ? coverStrip(row, tile, 1) : Promise.resolve(null),
      ),
    ),
    author(person),
  ]);
  const pad = 12;
  const side = BINGO_SIDE * tile.width + (BINGO_SIDE - 1) * tile.gap;
  const width = side + 2 * pad + 2 * OG_MEASURE.inset;
  const free = Math.floor(BINGO_FREE_CELL / BINGO_SIDE);
  const art: Art = {
    width,
    node: (
      <Plate width={width} style={{ padding: OG_MEASURE.inset }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: tile.gap,
            padding: pad,
            borderRadius: 14,
            background: OG_COLOR.raised,
            border: `1px solid ${OG_COLOR.line}`,
            flexShrink: 0,
          }}
        >
          {rows.map((row, index) => (
            <div
              key={index}
              style={{
                display: "flex",
                position: "relative",
                width: side,
                height: tile.height,
                flexShrink: 0,
              }}
            >
              <Places
                strip={strips[index]}
                filled={BINGO_SIDE}
                places={BINGO_SIDE}
                tile={tile}
              />
              {index === free ? (
                <div
                  style={{
                    display: "flex",
                    position: "absolute",
                    top: 0,
                    left:
                      (BINGO_FREE_CELL % BINGO_SIDE) * (tile.width + tile.gap),
                    width: tile.width,
                    height: tile.height,
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    borderRadius: tile.radius,
                    background: OG_COLOR.blurple,
                  }}
                >
                  <Brand size={11} />
                  <Title
                    text={tri(lang, "Livre", "Free", "Libre")}
                    size={17}
                    lines={1}
                    style={{ letterSpacing: -0.3 }}
                  />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </Plate>
    ),
  };
  return boardCard({ lang, name, body, count, art, person, avatar });
}

/** A category of an awards edition and its winner, as the board shows it. */
export type AwardRow = {
  category: string;
  winner: string;
  cover: string | null;
};

/**
 * An awards edition: its name, its rules, its year with how many categories
 * it has and how many it decided, and the first winners as a board (cover,
 * category, game).
 */
export async function awardCard({
  lang,
  name,
  year,
  body,
  categories,
  winners,
  rows,
  person,
}: {
  lang: UiLang;
  name: string;
  year: number;
  /** The rules' words, read and cut by the caller. */
  body: string | null;
  categories: number;
  winners: number;
  rows: AwardRow[];
  person: OgAuthor;
}): Promise<ShareDrawing> {
  const shown = rows.slice(0, 4);
  const tile = { width: 72, height: 96 };
  const [covers, avatar] = await Promise.all([
    Promise.all(
      shown.map((row) =>
        renderableImage(igdbImageSize(row.cover, coverSize(tile.width)), {
          ...tile,
          position: "centre",
          ground: OG_COLOR.raised,
        }),
      ),
    ),
    author(person),
  ]);
  const width = 540;
  const art: Art | null = shown.length
    ? {
        width,
        node: (
          <Plate
            width={width}
            style={{
              flexDirection: "column",
              alignItems: "stretch",
              gap: 14,
              padding: OG_MEASURE.inset,
            }}
          >
            {shown.map((row, index) => (
              <div
                key={index}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 18,
                  padding: 12,
                  borderRadius: 12,
                  background: OG_COLOR.raised,
                  border: `1px solid ${OG_COLOR.line}`,
                  minWidth: 0,
                }}
              >
                <Cover
                  src={covers[index]}
                  name={row.winner}
                  width={tile.width}
                  height={tile.height}
                  radius={6}
                />
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    minWidth: 0,
                    flexShrink: 1,
                  }}
                >
                  <Body
                    text={row.category}
                    lines={1}
                    size={19}
                    style={{ color: OG_COLOR.dim, fontWeight: 600 }}
                  />
                  <Title
                    text={row.winner}
                    size={26}
                    lines={1}
                    style={{ letterSpacing: -0.6 }}
                  />
                </div>
              </div>
            ))}
          </Plate>
        ),
      }
    : null;
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Title text={name} size={62} lines={2} />
            {body ? <Body text={body} lines={2} /> : null}
            {/* The year leads the facts, as on the edition's page, unless
                the name already says it ("Meus vencedores de 2026"). */}
            <Facts
              items={[
                name.includes(String(year)) ? null : String(year),
                categories
                  ? plural(
                      categories,
                      lang,
                      ["categoria", "category", "categoría"],
                      ["categorias", "categories", "categorías"],
                    )
                  : null,
                winners
                  ? plural(
                      winners,
                      lang,
                      ["vencedor", "winner", "ganador"],
                      ["vencedores", "winners", "ganadores"],
                    )
                  : null,
              ]}
            />
          </Stack>
        }
        foot={<Byline person={person} avatar={avatar} />}
      />
    ),
  };
}

/**
 * A shot or a clip: the picture itself, edge to edge, with the play mark on a
 * clip's poster, and its game's cover small above the words.
 *
 * Covered by a spoiler, the game's cover takes the picture's place; marked
 * sensitive, neither is drawn, and the card is the words alone. The caller
 * passes no picture for either, so neither is fetched.
 */
export async function shotCard({
  lang,
  clip,
  gameName,
  picture,
  cover,
  person,
  description,
  covered,
}: {
  lang: UiLang;
  clip: boolean;
  gameName: string;
  /** The capture (a clip's poster); null when covered. */
  picture: string | null;
  /** The game's cover; null when the item is sensitive. */
  cover: string | null;
  person: OgAuthor;
  description: string | null;
  covered: Covered;
}): Promise<ShareDrawing> {
  const small = { width: 75, height: 100 };
  const [bleed, thumb, avatar] = await Promise.all([
    picture
      ? bleedArt(picture, { children: clip ? <PlayMark /> : null })
      : Promise.resolve(null),
    cover && picture
      ? renderableImage(igdbImageSize(cover, coverSize(small.width)), {
          ...small,
          position: "centre",
          ground: OG_COLOR.canvas,
        })
      : Promise.resolve(null),
    author(person),
  ]);
  // A picture that did not arrive, or one held back by a spoiler: the
  // game's cover stands in. A sensitive item has no cover to stand in.
  const art =
    bleed ??
    (cover ? await coverArt({ cover, name: gameName, width: 480 }) : null);
  const text = covered ? coveredLine(covered, lang) : description;
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            {thumb ? (
              <Cover
                src={thumb}
                name={gameName}
                width={small.width}
                height={small.height}
                radius={6}
              />
            ) : null}
            <Title text={gameName} size={bleed ? 50 : 60} lines={3} />
            {text ? (
              <Body
                text={text}
                lines={2}
                style={covered ? { color: OG_COLOR.muted } : undefined}
              />
            ) : null}
          </Stack>
        }
        foot={<Byline person={person} avatar={avatar} />}
      />
    ),
  };
}
