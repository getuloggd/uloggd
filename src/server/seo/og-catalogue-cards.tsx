import "server-only";
import { ratingOutOfFive } from "@/features/reviews/review-rating";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  Body,
  Figures,
  Label,
  LogoPlate,
  OG_COLOR,
  Spread,
  Stack,
  Stars,
  Title,
  type ShareDrawing,
} from "./og-card";
import { bleedArt, coverArt, mosaicArt, wallArt } from "./og-art";
import { renderableImage } from "./og-image-source";
import { numberText } from "./og-person-cards";

/**
 * The cards for what the catalogue holds, and for the Arcade: a game, a
 * company, an Arcade game and the Arcade's directory.
 */

/**
 * A game: the cover standing on its hero, the year and who made it on the
 * credits line, and the community's score with how many gave it. A game
 * nobody here has rated leaves the score out: an empty average reads as a
 * bad one.
 */
export async function gameCard({
  lang,
  name,
  year,
  credit,
  cover,
  hero,
  community,
}: {
  lang: UiLang;
  name: string;
  year: number | null;
  /** The developer, and the first platform, as the page names them. */
  credit: string[];
  cover: string | null;
  hero: string | null;
  community: { rating: number; count: number } | null;
}): Promise<ShareDrawing> {
  const art = await coverArt({ cover, name, hero });
  const rated = community && community.count > 0 ? community : null;
  const credits = [year ? String(year) : null, ...credit].filter(Boolean);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            {/* Where the kind's line stood (2026-10-26): a long name keeps
                a third line ("The Legend of Zelda: Tears of the Kingdom"),
                at the size that leaves room for the credits, now led by the
                year, to take two ("PC (Microsoft Windows)" is a common
                first platform), above the score. */}
            <Title text={name} size={72} lines={3} />
            {credits.length ? (
              <Body text={credits.join(" · ")} lines={2} size={28} />
            ) : null}
          </Stack>
        }
        foot={
          rated ? (
            <Stack gap={14}>
              <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
                <Stars outOfFive={ratingOutOfFive(rated.rating)} size={34} />
                <span
                  style={{
                    fontSize: 30,
                    fontWeight: 800,
                    letterSpacing: -0.9,
                    color: OG_COLOR.fg,
                    lineHeight: 1,
                  }}
                >
                  {`${Math.round(rated.rating)}/100`}
                </span>
              </div>
              <Label
                text={`${tri(lang, "Nota da comunidade", "Community score", "Nota de la comunidad")} · ${numberText(rated.count, lang)} ${
                  rated.count === 1
                    ? tri(lang, "avaliação", "rating", "valoración")
                    : tri(lang, "avaliações", "ratings", "valoraciones")
                }`}
              />
            </Stack>
          ) : null
        }
      />
    ),
  };
}

/**
 * A company: its logo on the white plate, as its page draws it; how many it
 * published and developed, which says what kind of company it is; and the
 * covers of its games.
 */
export async function companyCard({
  lang,
  name,
  logo,
  published,
  developed,
  covers,
}: {
  lang: UiLang;
  name: string;
  logo: string | null;
  published: number;
  developed: number;
  covers: string[];
}): Promise<ShareDrawing> {
  const t = uiText(lang);
  const [art, plate] = await Promise.all([
    wallArt(covers),
    renderableImage(logo, {
      width: 220,
      height: 220,
      fit: "inside",
      ground: OG_COLOR.plate,
    }),
  ]);
  const rows = [
    { count: published, label: t.published },
    { count: developed, label: t.developed },
  ]
    .filter((row) => row.count > 0)
    .map((row) => ({ value: numberText(row.count, lang), label: row.label }));
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={20}>
            {plate ? <LogoPlate src={plate} size={132} /> : null}
            <Title text={name} size={72} lines={2} />
          </Stack>
        }
        foot={rows.length ? <Figures items={rows} /> : null}
      />
    ),
  };
}

/**
 * An Arcade game: its cover edge to edge, its icon, its name and tagline,
 * and who made it.
 */
export async function arcadeGameCard({
  lang,
  name,
  tagline,
  developer,
  cover,
  icon,
}: {
  lang: UiLang;
  name: string;
  tagline: string | null;
  developer: string | null;
  /** The cover, or the directory's tile when it has none. */
  cover: string | null;
  icon: string | null;
}): Promise<ShareDrawing> {
  const [art, mark] = await Promise.all([
    bleedArt(cover),
    renderableImage(icon, { width: 192, height: 192, position: "centre" }),
  ]);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={18}>
            {mark ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={mark}
                alt=""
                width={80}
                height={80}
                style={{
                  width: 80,
                  height: 80,
                  borderRadius: 18,
                  objectFit: "cover",
                  border: `1px solid ${OG_COLOR.line}`,
                  marginBottom: 8,
                }}
              />
            ) : null}
            <Title text={name} size={art ? 54 : 76} lines={2} />
            {tagline ? <Body text={tagline} lines={2} /> : null}
          </Stack>
        }
        foot={
          developer ? (
            <Body
              text={tri(
                lang,
                `por ${developer}`,
                `by ${developer}`,
                `por ${developer}`,
              )}
              lines={1}
              size={25}
              style={{ color: OG_COLOR.fg, fontWeight: 600 }}
            />
          ) : null
        }
      />
    ),
  };
}

/**
 * The Arcade's directory: what it is, and the first listed games' tiles
 * when there are any.
 */
export async function arcadeDirectoryCard({
  lang,
  tiles,
}: {
  lang: UiLang;
  tiles: string[];
}): Promise<ShareDrawing> {
  const art = await mosaicArt(tiles);
  return {
    element: (
      <Spread
        art={art}
        head={
          <Stack gap={22}>
            <Title text="Arcade" size={96} lines={1} />
            <Body
              text={tri(
                lang,
                "Jogos de navegador feitos pela comunidade e revisados pelo uloggd.",
                "Browser games made by the community and reviewed by uloggd.",
                "Juegos de navegador hechos por la comunidad y revisados por uloggd.",
              )}
              lines={3}
              size={30}
            />
          </Stack>
        }
      />
    ),
  };
}
