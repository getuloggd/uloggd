import "server-only";
import type { ReactNode } from "react";
import {
  Avatar,
  Bleed,
  Cover,
  Grid,
  OG_COLOR,
  OG_MEASURE,
  Plate,
  type OgPerson,
} from "./og-card";
import {
  coverSize,
  igdbImageSize,
  pictureGrid,
  renderableImage,
} from "./og-image-source";

/**
 * The art column of a card, built from addresses: each picture is fetched
 * at the size it is drawn (`og-image-source.ts`), and each builder answers
 * `{ width, node }` for the spread, or null when there is nothing to draw,
 * in which case the card is the frame without art and its text widens.
 */
export type Art = { width: number; node: ReactNode };

const H = OG_MEASURE.height;
const INSET = OG_MEASURE.inset;

/** The one large cover: 3:4, as tall as the plate allows. */
const COVER_HEIGHT = H - 2 * INSET;
const COVER_WIDTH = Math.round((COVER_HEIGHT * 3) / 4);

/** A hero or a banner, cut to the plate. */
function backdrop(url: string | null | undefined, width: number) {
  return renderableImage(igdbImageSize(url, "t_720p"), {
    width,
    height: H,
    position: "centre",
    ground: OG_COLOR.panel,
  });
}

/**
 * A game's cover standing on its hero (a game, a journey), or on the panel
 * (a review, a session). Drawn even without a cover: the name takes its
 * place.
 */
export async function coverArt({
  cover,
  name,
  hero,
  width = 500,
}: {
  cover: string | null | undefined;
  name: string;
  hero?: string | null;
  width?: number;
}): Promise<Art> {
  const [picture, ground] = await Promise.all([
    renderableImage(igdbImageSize(cover, coverSize(COVER_WIDTH)), {
      width: COVER_WIDTH,
      height: COVER_HEIGHT,
      position: "centre",
      ground: OG_COLOR.panel,
    }),
    hero ? backdrop(hero, width) : Promise.resolve(null),
  ]);
  return {
    width,
    node: (
      <Plate width={width} backdrop={ground}>
        <Cover
          src={picture}
          name={name}
          width={COVER_WIDTH}
          height={COVER_HEIGHT}
        />
      </Plate>
    ),
  };
}

/**
 * A person standing on their banner, cut out by a ring of the card's ground
 * (a profile, their connections). Drawn even without either: the letter on
 * its disc, on the panel.
 */
export async function personArt({
  person,
  avatar,
  banner,
  width = 470,
}: {
  person: OgPerson;
  avatar: string | null | undefined;
  banner?: string | null;
  width?: number;
}): Promise<Art> {
  const size = 272;
  const [picture, ground] = await Promise.all([
    renderableImage(avatar, { width: size, height: size }),
    banner ? backdrop(banner, width) : Promise.resolve(null),
  ]);
  return {
    width,
    node: (
      <Plate width={width} backdrop={ground}>
        <Avatar src={picture} person={person} size={size} ring={6} />
      </Plate>
    ),
  };
}

/**
 * Covers as a wall, two down: three across for a list, two beside a
 * person's figures (a library, their shelves), where the text needs the
 * room. Ranked lists number them as their page does, by the place each
 * cover has in `covers`: the caller keeps a null where an item has no cover,
 * and a cover that is missing or fails to arrive leaves its number out
 * rather than handing it to the next game.
 */
export async function wallArt(
  covers: (string | null | undefined)[],
  {
    numbered = false,
    columns = 2,
  }: { numbered?: boolean; columns?: number } = {},
): Promise<Art | null> {
  const gap = 16;
  const height = Math.floor((H - 2 * INSET - gap) / 2);
  const tile = { width: Math.round((height * 3) / 4), height };
  const grid = await pictureGrid(covers, {
    columns,
    tile,
    gap,
    radius: 10,
    ground: OG_COLOR.panel,
    max: columns * 2,
  });
  if (!grid) return null;
  const width = grid.width + 2 * INSET;
  return {
    width,
    node: (
      <Plate width={width}>
        <Grid grid={grid}>
          {numbered
            ? grid.tiles.map((place) => (
                <div
                  key={place.source}
                  style={{
                    display: "flex",
                    position: "absolute",
                    left: place.left + 10,
                    top: place.top + 10,
                    minWidth: 40,
                    height: 40,
                    padding: "0 10px",
                    borderRadius: 999,
                    background: "rgba(11,10,13,0.78)",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 21,
                    fontWeight: 800,
                    color: OG_COLOR.fg,
                  }}
                >
                  {String(place.source + 1)}
                </div>
              ))
            : null}
        </Grid>
      </Plate>
    ),
  };
}

/**
 * Pictures that are 16:9 (shots, an Arcade game's tiles), two at most,
 * one above the other at the plate's height: two by two they were either
 * thumbnails or wider than the card. One picture is the art edge to edge.
 */
export async function mosaicArt(
  pictures: (string | null | undefined)[],
): Promise<Art | null> {
  const gap = 14;
  const height = Math.floor((H - 2 * INSET - gap) / 2);
  const tile = { width: Math.round((height * 16) / 9), height };
  const grid = await pictureGrid(pictures, {
    columns: 1,
    tile,
    gap,
    radius: 10,
    ground: OG_COLOR.panel,
    max: 2,
    covers: false,
  });
  if (!grid) return null;
  const width = grid.width + 2 * INSET;
  return {
    width,
    node: (
      <Plate width={width}>
        <Grid grid={grid} />
      </Plate>
    ),
  };
}

/** One picture as the art, edge to edge (a shot, a clip, an Arcade game). */
export async function bleedArt(
  picture: string | null | undefined,
  { width = 760, children }: { width?: number; children?: ReactNode } = {},
): Promise<Art | null> {
  const drawn = await renderableImage(picture, {
    width,
    height: H,
    position: "centre",
    ground: OG_COLOR.black,
  });
  if (!drawn) return null;
  return {
    width,
    node: (
      <Bleed src={drawn} width={width}>
        {children}
      </Bleed>
    ),
  };
}
