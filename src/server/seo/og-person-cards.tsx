import "server-only";
import type { MineralHolding } from "@/features/wallet/minerals";
import { MINERAL_ART, mineralName } from "@/features/wallet/minerals";
import { playtimeHours } from "@/features/play/playtime";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  Body,
  Eyebrow,
  Figures,
  Label,
  OG_COLOR,
  OG_MEASURE,
  PersonTitle,
  Plate,
  Spread,
  Stack,
  Title,
  VERIFIED_MARK,
  personName,
  type OgFigure,
  type OgPerson,
  type ShareDrawing,
} from "./og-card";
import { mosaicArt, personArt, wallArt, type Art } from "./og-art";
import { publicImage, renderableImage } from "./og-image-source";

/**
 * The cards about a person: their profile, their workspaces (library,
 * reviews, Galeria), their wallet, their connections, their numbers, their
 * year and their shelves of lists and awards. Each is the person as the
 * title, their figures under the hairline, and what they keep as the art.
 *
 * A private profile keeps its card and loses its figures, and the cards of
 * what it keeps (a workspace, its numbers) lose their covers and shots too:
 * hiding that an account exists from somebody who already has its address
 * protects nothing, while the numbers and the shelves are exactly what the
 * setting is about. The person is still drawn as their page shows them to
 * anyone, avatar and banner included. The foot then says so.
 */

/** A person as the cards read one: the profile row's public fields. */
export type OgProfile = OgPerson & {
  avatar_url: string | null;
  banner_url?: string | null;
  pronouns?: string | null;
  bio?: string | null;
  is_private?: boolean;
};

export function numberText(value: number, lang: UiLang) {
  return value.toLocaleString(lang);
}

/** Figures without the zeros: a card never says "0 sessions". */
function figures(items: (OgFigure & { count: number })[]) {
  return items
    .filter((item) => item.count > 0)
    .map(({ value, label }) => ({ value, label }));
}

function privateFoot(lang: UiLang) {
  return (
    <Label
      text={tri(lang, "Perfil privado", "Private profile", "Perfil privado")}
    />
  );
}

/** The avatar at the size `PersonTitle` draws it. */
function smallAvatar(url: string | null | undefined) {
  return renderableImage(url, { width: 96, height: 96 });
}

/**
 * The profile: the name with the mark, the handle and pronouns, the bio, and
 * three figures; the avatar standing on the banner as the art.
 */
export async function profileCard({
  lang,
  profile,
  body,
  counts,
}: {
  lang: UiLang;
  profile: OgProfile;
  /** The bio's words, read and cut by the caller. */
  body: string | null;
  /** Null for a private profile. */
  counts: { games: number; reviews: number; followers: number } | null;
}): Promise<ShareDrawing> {
  const t = uiText(lang);
  const art = await personArt({
    person: profile,
    avatar: profile.avatar_url,
    banner: profile.banner_url,
  });
  const rows = counts
    ? figures([
        {
          count: counts.games,
          value: numberText(counts.games, lang),
          label: t.games,
        },
        {
          count: counts.reviews,
          value: numberText(counts.reviews, lang),
          label: t.reviews,
        },
        {
          count: counts.followers,
          value: numberText(counts.followers, lang),
          label: t.followers,
        },
      ])
    : [];
  const handle = [
    `@${profile.username}`,
    profile.pronouns?.trim() || null,
  ].filter(Boolean);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={16}>
            <Eyebrow text={t.profile} />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 16,
                minWidth: 0,
              }}
            >
              <Title
                text={personName(profile)}
                size={64}
                lines={2}
                style={{ flexShrink: 1, minWidth: 0 }}
              />
              {profile.verified ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={VERIFIED_MARK}
                  alt=""
                  width={38}
                  height={38}
                  style={{ width: 38, height: 38, flexShrink: 0 }}
                />
              ) : null}
            </div>
            <Body
              text={handle.join(" · ")}
              lines={1}
              size={26}
              style={{ color: OG_COLOR.muted }}
            />
            {body ? (
              <Body
                text={body}
                lines={2}
                size={25}
                style={{ color: OG_COLOR.fg, marginTop: 4 }}
              />
            ) : null}
          </Stack>
        }
        foot={
          counts === null ? (
            privateFoot(lang)
          ) : rows.length ? (
            <Figures items={rows} />
          ) : null
        }
      />
    ),
  };
}

export type WorkspaceKind = "library" | "reviews" | "gallery";

const WORKSPACE_WORDS: Record<
  WorkspaceKind,
  { eyebrow: [string, string, string]; label: [string, string, string] }
> = {
  library: {
    eyebrow: ["Biblioteca", "Library", "Biblioteca"],
    label: ["Jogos", "Games", "Juegos"],
  },
  reviews: {
    eyebrow: ["Avaliações", "Reviews", "Reseñas"],
    label: ["Avaliações", "Reviews", "Reseñas"],
  },
  gallery: {
    eyebrow: ["Galeria", "Gallery", "Galería"],
    label: ["Shots e clips", "Shots and clips", "Shots y clips"],
  },
};

export function workspaceEyebrow(kind: WorkspaceKind, lang: UiLang) {
  return tri(lang, ...WORKSPACE_WORDS[kind].eyebrow);
}

/**
 * The card a person's frame draws when the figures and the art are theirs
 * to give: the eyebrow, the person as title, the figures, the art.
 */
async function personFrame({
  lang,
  eyebrow,
  profile,
  body,
  rows,
  art,
}: {
  lang: UiLang;
  eyebrow: string;
  profile: OgProfile;
  /** A line or two under the person (a workspace says the bio). */
  body?: string | null;
  /** Null for a private profile. */
  rows: OgFigure[] | null;
  art: Art | null;
}): Promise<ShareDrawing> {
  const avatar = await smallAvatar(profile.avatar_url);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={26}>
            <Eyebrow text={eyebrow} />
            <PersonTitle person={profile} avatar={avatar} size={56} />
            {body ? <Body text={body} lines={2} size={25} /> : null}
          </Stack>
        }
        foot={
          rows === null ? (
            privateFoot(lang)
          ) : rows.length ? (
            <Figures items={rows} />
          ) : null
        }
      />
    ),
  };
}

/**
 * A workspace: the library's covers, the reviewed games' covers, or the
 * Galeria's latest shots (spoilers and sensitive ones left out by the
 * caller), with how many there are.
 */
export async function workspaceCard({
  lang,
  kind,
  profile,
  body,
  count,
  pictures,
}: {
  lang: UiLang;
  kind: WorkspaceKind;
  profile: OgProfile;
  /** The bio's words, read and cut by the caller. */
  body?: string | null;
  /** Null for a private profile. */
  count: number | null;
  /** Cover addresses (library, reviews) or shot addresses (gallery). */
  pictures: string[];
}): Promise<ShareDrawing> {
  const art =
    count === null || !pictures.length
      ? null
      : kind === "gallery"
        ? await mosaicArt(pictures)
        : await wallArt(pictures);
  return personFrame({
    lang,
    eyebrow: workspaceEyebrow(kind, lang),
    profile,
    body,
    rows:
      count === null
        ? null
        : figures([
            {
              count,
              value: numberText(count, lang),
              label: tri(lang, ...WORKSPACE_WORDS[kind].label),
            },
          ]),
    art,
  });
}

/**
 * The wallet: the minerals held, each with its art and amount, the rarest
 * last as the wallet orders them; and the total. A mineral not held is left
 * out, and a wallet with none says where they come from.
 */
export async function walletCard({
  lang,
  profile,
  holdings,
}: {
  lang: UiLang;
  profile: OgProfile;
  holdings: MineralHolding[];
}): Promise<ShareDrawing> {
  const held = holdings.filter((holding) => holding.amount > 0);
  const total = held.reduce((sum, holding) => sum + holding.amount, 0);
  const pictures = await Promise.all(
    held.map((holding) => publicImage(MINERAL_ART[holding.mineral])),
  );
  const tile = { width: 168, height: 238 };
  const columns = Math.min(3, held.length);
  const rows = Math.ceil(held.length / 3);
  const gap = 14;
  const width =
    columns * tile.width + (columns - 1) * gap + 2 * OG_MEASURE.inset;
  const art: Art | null = held.length
    ? {
        width,
        node: (
          <Plate
            width={width}
            style={{
              flexWrap: "wrap",
              gap,
              padding: OG_MEASURE.inset,
              alignContent: "center",
            }}
          >
            {held.map((holding, index) => (
              <div
                key={holding.mineral}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 10,
                  width: tile.width,
                  height: rows > 1 ? tile.height : tile.height + 40,
                  borderRadius: 12,
                  background: OG_COLOR.raised,
                  border: `1px solid ${OG_COLOR.line}`,
                }}
              >
                {pictures[index] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={pictures[index]!}
                    alt=""
                    width={92}
                    height={92}
                    style={{ width: 92, height: 92, objectFit: "contain" }}
                  />
                ) : null}
                <span
                  style={{
                    fontSize: 40,
                    fontWeight: 800,
                    letterSpacing: -1.4,
                    color: OG_COLOR.fg,
                    lineHeight: 1,
                  }}
                >
                  {numberText(holding.amount, lang)}
                </span>
                <Label text={mineralName(holding.mineral, lang)} />
              </div>
            ))}
          </Plate>
        ),
      }
    : null;
  const avatar = await smallAvatar(profile.avatar_url);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={26}>
            <Eyebrow text={uiText(lang).wallet} />
            <PersonTitle person={profile} avatar={avatar} size={56} />
            {held.length ? null : (
              <Body
                text={tri(
                  lang,
                  "Ainda sem minérios. Eles vêm de registrar jogos, sessões e avaliações.",
                  "No minerals yet. They come from logging games, sessions and reviews.",
                  "Todavía sin minerales. Vienen de registrar juegos, sesiones y reseñas.",
                )}
                lines={2}
              />
            )}
          </Stack>
        }
        foot={
          held.length ? (
            <Figures
              items={[
                {
                  value: numberText(total, lang),
                  label: tri(lang, "Minérios", "Minerals", "Minerales"),
                },
                {
                  value: `${held.length}/${holdings.length}`,
                  label: tri(lang, "Tipos", "Kinds", "Tipos"),
                },
              ]}
            />
          ) : null
        }
      />
    ),
  };
}

/** Who follows a person and whom they follow, with the person as the art. */
export async function connectionsCard({
  lang,
  profile,
  counts,
}: {
  lang: UiLang;
  profile: OgProfile;
  /** Null for a private profile. */
  counts: { followers: number; following: number } | null;
}): Promise<ShareDrawing> {
  const t = uiText(lang);
  const art = await personArt({
    person: profile,
    avatar: profile.avatar_url,
    banner: profile.banner_url,
  });
  const rows = counts
    ? figures([
        {
          count: counts.followers,
          value: numberText(counts.followers, lang),
          label: t.followers,
        },
        {
          count: counts.following,
          value: numberText(counts.following, lang),
          label: t.following,
        },
      ])
    : [];
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={16}>
            <Eyebrow text={t.connections} />
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 16,
                minWidth: 0,
              }}
            >
              <Title
                text={personName(profile)}
                size={64}
                lines={2}
                style={{ flexShrink: 1, minWidth: 0 }}
              />
              {profile.verified ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={VERIFIED_MARK}
                  alt=""
                  width={38}
                  height={38}
                  style={{ width: 38, height: 38, flexShrink: 0 }}
                />
              ) : null}
            </div>
            <Body
              text={`@${profile.username}`}
              lines={1}
              size={26}
              style={{ color: OG_COLOR.muted }}
            />
          </Stack>
        }
        foot={
          counts === null ? (
            privateFoot(lang)
          ) : rows.length ? (
            <Figures items={rows} />
          ) : null
        }
      />
    ),
  };
}

/**
 * A person's numbers (`/u/:username/stats`): hours, sessions and games, and
 * the covers of what they played most.
 */
export async function statsCard({
  lang,
  profile,
  totals,
  covers,
}: {
  lang: UiLang;
  profile: OgProfile;
  /** Null when the numbers are not the reader's to see. */
  totals: { minutes: number; sessions: number; games: number } | null;
  covers: string[];
}): Promise<ShareDrawing> {
  const t = uiText(lang);
  return personFrame({
    lang,
    eyebrow: tri(lang, "Estatísticas", "Stats", "Estadísticas"),
    profile,
    rows: totals
      ? figures([
          {
            count: totals.minutes,
            value: playtimeHours(totals.minutes, lang),
            label: tri(lang, "Jogadas", "Played", "Jugadas"),
          },
          {
            count: totals.sessions,
            value: numberText(totals.sessions, lang),
            label: t.sessions,
          },
          {
            count: totals.games,
            value: numberText(totals.games, lang),
            label: t.games,
          },
        ])
      : null,
    art: totals ? await wallArt(covers) : null,
  });
}

/**
 * The year in games: "2026 em jogos", the person, the year's four totals and
 * the covers of the year's games. A year with nothing logged says so, as its
 * page does, instead of four zeros.
 */
export async function yearCard({
  lang,
  profile,
  year,
  totals,
  covers,
}: {
  lang: UiLang;
  profile: OgProfile;
  year: number;
  totals: { games: number; sessions: number; minutes: number; reviews: number };
  covers: string[];
}): Promise<ShareDrawing> {
  const t = uiText(lang);
  const rows = figures([
    {
      count: totals.games,
      value: numberText(totals.games, lang),
      label: t.games,
    },
    {
      count: totals.sessions,
      value: numberText(totals.sessions, lang),
      label: t.sessions,
    },
    {
      count: totals.minutes,
      value: playtimeHours(totals.minutes, lang),
      label: tri(lang, "Jogadas", "Played", "Jugadas"),
    },
    {
      count: totals.reviews,
      value: numberText(totals.reviews, lang),
      label: t.reviews,
    },
  ]);
  const [art, avatar] = await Promise.all([
    rows.length ? wallArt(covers) : Promise.resolve(null),
    smallAvatar(profile.avatar_url),
  ]);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={22}>
            <Eyebrow
              text={tri(
                lang,
                "Retrospectiva",
                "Year in games",
                "Retrospectiva",
              )}
            />
            <Title
              text={tri(
                lang,
                `${year} em jogos`,
                `${year} in games`,
                `${year} en juegos`,
              )}
              size={84}
              lines={2}
            />
            {rows.length ? null : (
              <Body
                text={tri(
                  lang,
                  `Nada registrado em ${year}`,
                  `Nothing logged in ${year}`,
                  `Nada registrado en ${year}`,
                )}
                lines={1}
              />
            )}
            <PersonTitle person={profile} avatar={avatar} size={30} />
          </Stack>
        }
        foot={rows.length ? <Figures items={rows} /> : null}
      />
    ),
  };
}

export type ShelfKind = "lists" | "awards";

/**
 * A person's shelf of lists or of awards: how many, and the covers on them
 * (the lists' first games, the editions' winners).
 */
export async function shelfCard({
  lang,
  kind,
  profile,
  count,
  covers,
}: {
  lang: UiLang;
  kind: ShelfKind;
  profile: OgProfile;
  count: number;
  covers: string[];
}): Promise<ShareDrawing> {
  const label =
    kind === "lists"
      ? uiText(lang).lists
      : tri(lang, "Premiações", "Awards", "Premios");
  return personFrame({
    lang,
    eyebrow: label,
    profile,
    rows: figures([{ count, value: numberText(count, lang), label }]),
    art: await wallArt(covers),
  });
}
