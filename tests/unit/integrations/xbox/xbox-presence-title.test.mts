import assert from "node:assert/strict";
import test from "node:test";
import { playingTitle } from "../../../../src/integrations/xbox/xbox-presence-title.ts";

const title = (fields: Record<string, unknown>) => ({
  id: "12341234",
  name: "Contoso 5",
  state: "Active",
  placement: "Full",
  ...fields,
});
const online = (titles: unknown[]) => ({
  xuid: "2533274800000000",
  state: "Online",
  devices: [{ type: "Scarlett", titles }],
});

test("the game on screen is the one played", () => {
  assert.deepEqual(playingTitle(online([title({})])), {
    titleId: "12341234",
    name: "Contoso 5",
  });
});

test("the dashboard and the Xbox app are not games", () => {
  assert.equal(
    playingTitle(online([title({ id: 750323071, name: "Home" })])),
    null,
  );
  assert.equal(
    playingTitle(online([title({ id: "1", name: "Xbox App" })])),
    null,
  );
  assert.deepEqual(
    playingTitle(
      online([
        title({ id: 750323071, name: "Home", placement: "Background" }),
        title({ id: "99", name: "Halo Infinite" }),
      ]),
    ),
    { titleId: "99", name: "Halo Infinite" },
  );
});

test("a title in the background or not active is not being played", () => {
  assert.equal(
    playingTitle(online([title({ placement: "Background" })])),
    null,
  );
  assert.equal(playingTitle(online([title({ state: "Inactive" })])), null);
});

test("an offline record or an odd answer shows nothing", () => {
  assert.equal(
    playingTitle({ ...online([title({})]), state: "Offline" }),
    null,
  );
  assert.equal(playingTitle({ xuid: "1", state: "Online" }), null);
  assert.equal(playingTitle(null), null);
  assert.equal(playingTitle("nope"), null);
  assert.equal(playingTitle({ state: "Online", devices: "x" }), null);
});

test("casing from Xbox's samples is accepted", () => {
  assert.deepEqual(
    playingTitle({
      state: "online",
      devices: [
        { type: "D", titles: [title({ state: "active", placement: "fill" })] },
      ],
    }),
    { titleId: "12341234", name: "Contoso 5" },
  );
});

test("a full-screen game wins over a snapped one", () => {
  assert.deepEqual(
    playingTitle(
      online([
        title({ id: "1", name: "Snapped Helper", placement: "snapped" }),
        title({ id: "2", name: "Main Game", placement: "full" }),
      ]),
    ),
    { titleId: "2", name: "Main Game" },
  );
});

test("a name with control characters or no name is refused", () => {
  assert.equal(playingTitle(online([title({ name: "Bad\u0007Name" })])), null);
  assert.equal(playingTitle(online([title({ name: "   " })])), null);
});
