import "server-only";
import {
  formatRating,
  ratingOutOfFive,
} from "@/features/reviews/review-rating";
import { playtime, playtimeHours } from "@/features/play/playtime";
import { calendarDate } from "@/shared/utils/dates";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  Body,
  Byline,
  Cover,
  Eyebrow,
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
 * list, a tier list, an awards edition, a shot or a clip. Each names the
 * thing in its title, says what it holds in the head, ends with its author
 * (`Byline`, the mark included) and shows the game, the covers or the
 * picture as the art.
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
            <Eyebrow text={tri(lang, "Avaliação", "Review", "Reseña")} />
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

/** A session: the game, the day, how long, and the note. */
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
  const eyebrow = tri(lang, "Sessão", "Session", "Sesión");
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Eyebrow
              text={
                playedOn
                  ? `${eyebrow} · ${calendarDate(playedOn, lang)}`
                  : eyebrow
              }
            />
            <Title text={gameName} size={64} lines={2} />
            {minutes ? (
              <Body
                text={tri(
                  lang,
                  `${playtime(minutes)} de jogo`,
                  `${playtime(minutes)} played`,
                  `${playtime(minutes)} de juego`,
                )}
                lines={1}
                style={{ color: OG_COLOR.fg, fontWeight: 600 }}
              />
            ) : null}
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
            <Eyebrow text={tri(lang, "Jornada", "Journey", "Recorrido")} />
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
 * wall, numbered when the list is ranked.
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
  const kind = ranked
    ? tri(lang, "Lista numerada", "Ranked list", "Lista numerada")
    : uiText(lang).list;
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Eyebrow
              text={count ? `${kind} · ${plural(count, lang, ...GAMES)}` : kind}
            />
            <Title text={name} size={art ? 62 : 76} lines={art ? 3 : 2} />
            {body ? <Body text={body} lines={3} /> : null}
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
  const kind = tri(lang, "Tierlist", "Tier list", "Tierlist");
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Eyebrow
              text={count ? `${kind} · ${plural(count, lang, ...GAMES)}` : kind}
            />
            <Title text={name} size={58} lines={3} />
            {body ? <Body text={body} lines={3} /> : null}
          </Stack>
        }
        foot={<Byline person={person} avatar={avatar} />}
      />
    ),
  };
}

/** A category of an awards edition and its winner, as the board shows it. */
export type AwardRow = {
  category: string;
  winner: string;
  cover: string | null;
};

/**
 * An awards edition: its name and year, its rules, how many categories it
 * decided, and the first winners as a board (cover, category, game).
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
                    size={18}
                    style={{
                      color: OG_COLOR.gold,
                      fontWeight: 600,
                      letterSpacing: 1.4,
                      textTransform: "uppercase",
                    }}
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
  const facts = [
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
  ].filter(Boolean);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            <Eyebrow
              text={`${tri(lang, "Premiação", "Awards", "Premios")} · ${year}`}
            />
            <Title text={name} size={62} lines={2} />
            {body ? <Body text={body} lines={2} /> : null}
            {facts.length ? (
              <Body
                text={facts.join(" · ")}
                lines={1}
                style={{ color: OG_COLOR.fg, fontWeight: 600 }}
              />
            ) : null}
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
  const t = uiText(lang);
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
            <Eyebrow text={clip ? t.clip : t.shot} />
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
