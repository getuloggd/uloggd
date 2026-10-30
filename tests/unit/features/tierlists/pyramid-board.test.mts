import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TierlistBoard,
  TierlistSkeleton,
} from "@/features/tierlists/components/tierlist-board.tsx";
import {
  pyramidBoardClass,
  pyramidPlaceClass,
  pyramidRowClass,
} from "@/features/tierlists/tier-board-classes.ts";
import { ListPreviewPyramid } from "@/features/lists/components/list-preview-pyramid.tsx";
import type {
  TierlistItem,
  TierlistTier,
} from "@/features/tierlists/tierlists.ts";

/**
 * A pyramid as the page draws it (`TierlistBoard` with its shape), its
 * placeholder (`TierlistSkeleton`) and its card's miniature
 * (`ListPreviewPyramid`): five rows of one to five places, the empty ones
 * drawn, in one family of classes so nothing moves when the board arrives.
 * Covers are local addresses: `next/image` refuses remote hosts outside a
 * running Next build.
 */

const COLORS = ["#e35d6a", "#f0883e", "#e3b341", "#57ab5a", "#539bf5"];
const tiers: TierlistTier[] = ["S", "A", "B", "C", "D"].map((label, index) => ({
  id: `t${index}`,
  label,
  color: COLORS[index],
  position: index,
  capacity: index + 1,
}));

function item(tier: number, position: number, igdbId: number): TierlistItem {
  return {
    igdbId,
    slug: `g${igdbId}`,
    name: `Game ${igdbId}`,
    coverUrl: `/e2e-${igdbId}.jpg`,
    fallbackUrl: "/logo.jpg",
    releaseTimestamp: null,
    tierId: `t${tier}`,
    position,
  };
}

/** Each row's markup, top first, cut at the rows' `data-capacity`. */
function rowsOf(html: string) {
  return html.split(/(?=<div[^>]*data-capacity=")/).slice(1);
}

const count = (html: string, pattern: RegExp) =>
  (html.match(pattern) ?? []).length;

test("a pyramid's board is five centred rows of one to five places, the empty ones outlined", () => {
  const html = renderToStaticMarkup(
    createElement(TierlistBoard, {
      tiers,
      items: [item(0, 0, 1), item(1, 0, 2), item(1, 1, 3), item(3, 0, 4)],
      lang: "pt-BR" as const,
      shape: "PYRAMID" as const,
    }),
  );
  assert.match(html, /data-pyramid/);
  assert.ok(html.includes(pyramidBoardClass.split(" ")[0]), "@container");
  const rows = rowsOf(html);
  assert.equal(rows.length, 5);
  const filled = [1, 2, 0, 1, 0];
  rows.forEach((row, index) => {
    const capacity = index + 1;
    assert.match(row, new RegExp(`data-capacity="${capacity}"`));
    assert.equal(
      count(row, /<img /g),
      filled[index],
      `covers in row ${capacity}`,
    );
    assert.equal(
      count(row, /border-dashed/g),
      capacity - filled[index],
      `empty places in row ${capacity}`,
    );
    // The count against the places, read out whole.
    assert.ok(row.includes(`>${filled[index]}/${capacity}<`), row);
    assert.match(
      row,
      new RegExp(
        `${filled[index]} de ${capacity} ${capacity === 1 ? "jogo" : "jogos"}`,
      ),
    );
  });
  // A board without a shape, or of rows, is the board of rows.
  const plain = renderToStaticMarkup(
    createElement(TierlistBoard, {
      tiers,
      items: [],
      lang: "pt-BR" as const,
    }),
  );
  assert.doesNotMatch(plain, /data-pyramid|data-capacity/);
});

test("the pyramid's placeholder draws the board's rows and places, in the board's classes", () => {
  const html = renderToStaticMarkup(
    createElement(TierlistSkeleton, { shape: "PYRAMID" as const }),
  );
  assert.match(html, /data-pyramid/);
  assert.match(html, /aria-busy="true"/);
  // Five colour blocks and 1 + 2 + 3 + 4 + 5 places.
  assert.equal(count(html, /skeleton-block/g), 5 + 15);
  const board = renderToStaticMarkup(
    createElement(TierlistBoard, {
      tiers,
      items: [],
      lang: "pt-BR" as const,
      shape: "PYRAMID" as const,
    }),
  );
  // The same row and place sizes as the board it stands in for.
  for (const html_ of [html, board]) {
    assert.ok(html_.includes(pyramidBoardClass), "board class");
    assert.equal(count(html_, new RegExp(escape(pyramidRowClass), "g")), 5);
    assert.ok(html_.includes(pyramidPlaceClass), "place class");
  }
  // Without a shape it is the board of rows' placeholder, as before.
  const rows = renderToStaticMarkup(createElement(TierlistSkeleton, {}));
  assert.doesNotMatch(rows, /data-pyramid/);
  assert.equal(count(rows, /skeleton-block/g), 5 + 6 + 5 + 4 + 3 + 2);
});

test("a card's pyramid fills its frame: the bottom row spans it, every row its places", () => {
  const html = renderToStaticMarkup(
    createElement(ListPreviewPyramid, {
      className: "frame",
      empty: "vazia",
      rows: ["S", "A", "B", "C", "D"].map((label, index) => ({
        label,
        color: COLORS[index],
        // More than a row holds is cut to its places.
        covers:
          index === 1
            ? [{ url: "/a.jpg" }, { url: "/b.jpg" }, { url: "/c.jpg" }]
            : [],
      })),
    }),
  );
  assert.match(html, /^<span class="frame /);
  assert.match(html, /grid-cols-12 grid-rows-5/);
  assert.match(html, /col-start-1 col-span-12/);
  assert.equal(count(html, /<img /g), 2);
  assert.equal(count(html, /border-dashed/g), 15 - 2);
  // Every row's block names its tier.
  for (const label of ["S", "A", "B", "C", "D"])
    assert.ok(html.includes(`>${label}<`));
  const empty = renderToStaticMarkup(
    createElement(ListPreviewPyramid, {
      className: "frame",
      empty: "vazia",
      rows: [],
    }),
  );
  assert.match(empty, /vazia/);
});

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
