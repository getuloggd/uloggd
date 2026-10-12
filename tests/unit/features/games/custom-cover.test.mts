import assert from "node:assert/strict";
import test from "node:test";
import { CUSTOM_COVER_URL } from "@/features/games/game-cover.ts";

/**
 * The covers a player may choose are the IGDB addresses the site builds
 * (`imageUrl` in integrations/igdb): a chosen cover is written into markup
 * and inline styles other people's pages draw, so anything past that exact
 * shape is refused, however harmless it looks. The expression is the one
 * `set_game_custom_cover` holds (0120).
 */
const BASE = "https://images.igdb.com/igdb/image/upload";

test("every size and format the site builds is a cover a player may choose", () => {
  for (const size of ["cover_big", "1080p", "logo_med", "thumb", "original"])
    assert.match(`${BASE}/t_${size}/co2l7a.jpg`, CUSTOM_COVER_URL, size);
  assert.match(`${BASE}/t_cover_big/nocover.png`, CUSTOM_COVER_URL);
  for (const id of ["e7hdcwt0bmlfxzgp7ywa", "CO2L7A", "e2e-custom", "a_b", "x"])
    assert.match(`${BASE}/t_cover_big/${id}.jpg`, CUSTOM_COVER_URL, id);
  assert.match(`${BASE}/t_cover_big/${"a".repeat(64)}.jpg`, CUSTOM_COVER_URL);
});

test("a character outside the shape is refused, control characters first", () => {
  const cover = `${BASE}/t_cover_big/co2l7a.jpg`;
  for (const smuggled of [
    `${cover}\f);position:fixed`,
    `${cover}\n`,
    `${cover}\r`,
    `${cover}\t`,
    `${cover}\u0000`,
    `${cover}\u007f`,
    `${cover}\u0085`,
    `${cover} `,
    // The routes drop spaces around it first; the expression alone does not.
    ` ${cover}`,
    `${BASE}/t_cover_big/co2l7a".jpg`,
    `${BASE}/t_cover_big/co2l7a'.jpg`,
    `${BASE}/t_cover_big/co2l7a).jpg`,
    `${BASE}/t_cover_big/co2l\\7a.jpg`,
    `${BASE}/t_cover_big/co2l 7a.jpg`,
    `${BASE}/t_cover_big/co2l%0c7a.jpg`,
    `${BASE}/t_cover_big/co2l.7a.jpg`,
    `${BASE}/t_cover_big/${"a".repeat(65)}.jpg`,
  ])
    assert.doesNotMatch(smuggled, CUSTOM_COVER_URL, JSON.stringify(smuggled));
});

test("another address on the same host, or another host, is not a cover", () => {
  for (const other of [
    "https://images.igdb.com/",
    `${BASE}/t_cover_big/co2l7a.jpg?x=1`,
    `${BASE}/t_cover_big/co2l7a.jpg#x`,
    `${BASE}/t_cover_big/../../x.jpg`,
    `${BASE}/t_cover_big/co2l7a.jpg/`,
    `${BASE}/t_cover_big_2x/co2l7a.jpg`,
    `${BASE}/t_screenshot_huge/co2l7a.jpg`,
    `${BASE}/t_cover_big/co2l7a.webp`,
    `${BASE}/t_cover_big/co2l7a`,
    `${BASE}/co2l7a.jpg`,
    "http://images.igdb.com/igdb/image/upload/t_cover_big/co2l7a.jpg",
    "https://images.igdb.com.example.com/igdb/image/upload/t_cover_big/co2l7a.jpg",
    "https://user@images.igdb.com/igdb/image/upload/t_cover_big/co2l7a.jpg",
    "https://IMAGES.IGDB.COM/igdb/image/upload/t_cover_big/co2l7a.jpg",
    "//images.igdb.com/igdb/image/upload/t_cover_big/co2l7a.jpg",
    "https://example.com/cover.png",
    "",
  ])
    assert.doesNotMatch(other, CUSTOM_COVER_URL, other);
});
