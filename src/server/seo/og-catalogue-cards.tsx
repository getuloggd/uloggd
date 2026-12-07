import "server-only";
import type { LogoGround } from "@/features/catalog/logo-ground";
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
import { coverArt, wallArt } from "./og-art";
import { renderableImage } from "./og-image-source";
import { numberText } from "./og-person-cards";

/**
 * The cards for what the catalogue holds: a game and a company.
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
 * A company: its logo on its plate, as its page draws it; how many it
 * published and developed, which says what kind of company it is; and the
 * covers of its games.
 */
export async function companyCard({
  lang,
  name,
  logo,
  logoGround,
  published,
  developed,
  covers,
}: {
  lang: UiLang;
  name: string;
  logo: string | null;
  logoGround: LogoGround;
  published: number;
  developed: number;
  covers: string[];
}): Promise<ShareDrawing> {
  const t = uiText(lang);
  const ground = logoGround === "dark" ? OG_COLOR.plateDark : OG_COLOR.plate;
  const [art, plate] = await Promise.all([
    wallArt(covers),
    renderableImage(logo, {
      width: 220,
      height: 220,
      fit: "inside",
      ground,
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
            {plate ? (
              <LogoPlate src={plate} size={132} background={ground} />
            ) : null}
            <Title text={name} size={72} lines={2} />
          </Stack>
        }
        foot={rows.length ? <Figures items={rows} /> : null}
      />
    ),
  };
}
