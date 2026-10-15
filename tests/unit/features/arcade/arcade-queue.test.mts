import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ARCADE_ITEM_KINDS,
  ARCADE_QUEUE_KINDS,
} from "@/features/arcade/contracts";
import {
  ArcadeQueue,
  queueForItem,
  queueListsItem,
} from "@/features/arcade/components/moderation/arcade-queue";

/**
 * The staff console's Arcade queue opens on the tab that lists the review
 * in the address, so a re-review opened by a link sits beside Re-revisões
 * rather than beside an empty Esperando, and a later review never moves a
 * tab the reviewer picked when that tab can list it.
 */

const APP = "3f0c2a4e-9b1d-4c7a-8e2f-5a6b7c8d9e0f";

test("every item kind has the tab the server lists it in", () => {
  assert.deepEqual(
    Object.fromEntries(
      ARCADE_ITEM_KINDS.map((kind) => [kind, queueForItem(kind)]),
    ),
    { release: "pending", listing: "pending", rereview: "rereview" },
  );
  for (const kind of ARCADE_ITEM_KINDS) {
    assert.ok(
      (ARCADE_QUEUE_KINDS as readonly string[]).includes(queueForItem(kind)),
    );
  }
});

test("Minhas lists any kind; the other tabs only their own", () => {
  for (const kind of ARCADE_ITEM_KINDS) {
    assert.equal(queueListsItem("mine", kind), true);
    assert.equal(queueListsItem(queueForItem(kind), kind), true);
  }
  assert.equal(queueListsItem("pending", "rereview"), false);
  assert.equal(queueListsItem("rereview", "release"), false);
  assert.equal(queueListsItem("rereview", "listing"), false);
});

const pressedTab = (selected: string | null) => {
  const html = renderToStaticMarkup(
    createElement(ArcadeQueue, {
      lang: "pt-BR",
      selected,
      onSelect: () => {},
      onOpenGame: () => {},
    }),
  );
  return html.match(
    /<button[^>]*aria-pressed="true"[^>]*>([^<]+)<\/button>/,
  )?.[1];
};

test("a review opened by its address starts on the tab that lists it", () => {
  assert.equal(pressedTab(null), "Esperando");
  assert.equal(pressedTab(`release:${APP}`), "Esperando");
  assert.equal(pressedTab(`listing:${APP}`), "Esperando");
  assert.equal(pressedTab(`rereview:${APP}`), "Re-revisões");
  // An address the queue does not know opens on the default tab.
  assert.equal(pressedTab(`unknown:${APP}`), "Esperando");
});
