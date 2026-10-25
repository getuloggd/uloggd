import "server-only";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  Body,
  Brand,
  Eyebrow,
  Grid,
  OG_COLOR,
  Plate,
  Spread,
  Stack,
  siteLine,
  type ShareDrawing,
} from "./og-card";
import { pictureGrid } from "./og-image-source";

/**
 * The site's own card, for the home and every page without one of its own:
 * the lockup large, what the site is for, and a wall of the covers the home
 * shows (its most logged games), drawn as one picture so twelve covers cost
 * the renderer one. Without the covers (the catalogue unreachable) it is the
 * lockup and the words alone.
 */
export async function homeCard({
  lang,
  covers,
}: {
  lang: UiLang;
  covers: string[];
}): Promise<ShareDrawing> {
  const gap = 12;
  const tile = { width: 132, height: 176 };
  const grid = covers.length
    ? await pictureGrid(covers, {
        columns: 4,
        tile,
        gap,
        radius: 8,
        ground: OG_COLOR.panel,
        max: 12,
      })
    : null;
  const width = grid ? grid.width + 2 * 40 : 0;
  return {
    element: (
      <Spread
        brand={false}
        art={
          grid
            ? {
                width,
                node: (
                  <Plate width={width}>
                    <Grid grid={grid} />
                  </Plate>
                ),
              }
            : null
        }
        head={
          <Stack gap={30}>
            <Brand size={76} />
            <Stack gap={14}>
              <Eyebrow text={siteLine(lang)} />
              <Body
                text={tri(
                  lang,
                  "Registre o que você joga, escreva sobre isso e acompanhe quem joga com você.",
                  "Log what you play, write about it, and follow the people who play alongside you.",
                  "Registra lo que juegas, escribe sobre ello y sigue a quienes juegan contigo.",
                )}
                lines={4}
                size={30}
                style={{ color: OG_COLOR.fg }}
              />
            </Stack>
          </Stack>
        }
      />
    ),
  };
}
