import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  INVENTORY_STATES,
  SHOP_CATEGORIES,
  SHOP_ITEMS,
  FRAME_ITEMS,
  isFrame,
  isShopItem,
} from "@/features/shop/shop-types.ts";
import type {
  ShopAnswer,
  ShopInventoryAnswer,
  ShopInventoryEntry,
  ShopReason,
  ShopReceipt,
} from "@/features/shop/shop-types.ts";
import { SHOP_TEXT, shopReasonText } from "@/features/shop/shop-catalogue.ts";
import { readShopRefusal } from "@/features/shop/server/shop-refusals.ts";
import { RESOURCES } from "@/features/docs/api-reference.ts";
import {
  INVENTORY_DEFAULTS,
  inventorySearch,
  inventorySearchTerms,
  itemNameOrder,
  readInventoryQuery,
} from "@/features/shop/inventory-query.ts";

/**
 * The shop as the build knows it, held to the catalogue the migrations seed
 * (0163 the consumables, 0164 the frames), its refusals to the codes the
 * database raises, and the documented answers to the contract the page
 * reads.
 */

const MIGRATIONS = ["0163_shop.sql", "0164_avatar_frames.sql"];

async function migration(file: string) {
  return readFile(path.join(process.cwd(), "db/migrations", file), "utf8");
}

test("the build's items are the database's, in order, with the approved prices", async () => {
  const rows = [];
  for (const file of MIGRATIONS) {
    const seed = /INSERT INTO public\.shop_items [^;]*;/.exec(
      await migration(file),
    );
    assert.ok(seed, `${file} seeds the shop`);
    rows.push(
      ...[
        ...seed[0].matchAll(
          /\('([a-z0-9-]+)', '([A-Z]+)', (\d+), (\d+|NULL), (\d+)(?:, '([a-z]+)')?/g,
        ),
      ].map((match) => ({
        slug: match[1],
        mineral: match[2],
        price: Number(match[3]),
        position: Number(match[5]),
        kind: match[6] ?? "consumable",
      })),
    );
  }
  assert.deepEqual(
    rows.sort((a, b) => a.position - b.position).map((row) => row.slug),
    [...SHOP_ITEMS],
  );
  assert.deepEqual(
    rows.filter((row) => row.kind === "frame").map((row) => row.slug),
    [...FRAME_ITEMS],
  );
  assert.deepEqual(
    Object.fromEntries(rows.map((row) => [row.slug, [row.mineral, row.price]])),
    {
      "streak-protection": ["COPPER", 2],
      "mission-reroll": ["COPPER", 1],
      "streak-repair": ["GOLD", 1],
      "frame-copper": ["COPPER", 4],
      "frame-arcade-pad": ["GOLD", 2],
      "frame-pixel-hero": ["GOLD", 2],
      "frame-neon": ["EMERALD", 2],
      "frame-eternal-flame": ["EMERALD", 2],
      "frame-goty-2026": ["GOLD", 3],
      "frame-diamond": ["DIAMOND", 2],
      "frame-ruby-crown": ["RUBY", 1],
    },
  );
  assert.equal(isShopItem("streak-protection"), true);
  assert.equal(isShopItem("frame-neon"), true);
  assert.equal(isShopItem("avatar-frame"), false);
  assert.equal(isFrame("frame-neon"), true);
  assert.equal(isFrame("streak-protection"), false);
});

test("every item is named and explained in three languages, without an em dash", () => {
  for (const slug of SHOP_ITEMS) {
    const text = SHOP_TEXT[slug];
    for (const line of [...text.name, ...text.blurb, ...text.rules.flat()]) {
      assert.ok(line.trim().length > 0, slug);
      assert.ok(!line.includes("\u2014"), `${slug}: ${line}`);
    }
  }
});

test("every refusal the purchase raises is read, with what came with it", async () => {
  const sql = (await Promise.all(MIGRATIONS.map(migration))).join("\n");
  const raised = new Set(
    [...sql.matchAll(/raise exception '([a-z_]+)'/gi)].map((match) => match[1]),
  );
  // Raised through a variable: the trust rules, the sending rules and the
  // repair's own.
  for (const reason of [
    "account_suspended",
    "email_unverified",
    "account_too_new",
    "blocked",
    "recipient_unavailable",
    "hold_limit",
    "recipient_hold_limit",
    "no_break",
    "repair_recent",
    "week_covered",
    "already_owned",
    "recipient_owns",
  ])
    raised.add(reason);
  // Only the client's own mistakes may fall to the generic sentence.
  const technical = new Set([
    "unknown_item",
    "invalid_request_key",
    "request_key_reused",
    "purchase_isolation",
    "invalid_position",
    "gift_not_allowed",
    "invalid_inventory_filter",
  ]);
  const generic = shopReasonText("en", "something-else");
  for (const reason of raised) {
    assert.ok(
      readShopRefusal({ code: "x", message: reason }) === null,
      "a reason is read only with its own state",
    );
    if (!technical.has(reason))
      assert.notEqual(
        shopReasonText("en", reason as ShopReason),
        generic,
        `${reason} has its own words`,
      );
  }
  const short = readShopRefusal({
    code: "22023",
    message: "insufficient_balance",
    detail: "GOLD",
  });
  assert.deepEqual(short?.extra, {
    reason: "insufficient_balance",
    mineral: "GOLD",
  });
  assert.equal(short?.code, "invalid_request");
  const waiting = readShopRefusal({
    code: "55006",
    message: "repair_recent",
    detail: "2026-12-20T15:00:00Z",
  });
  assert.equal(waiting?.code, "conflict");
  assert.equal(waiting?.extra.available_at, "2026-12-20T15:00:00Z");
  const gifts = readShopRefusal({
    code: "53400",
    message: "gift_limit",
    hint: "120",
  });
  assert.equal(gifts?.code, "rate_limited");
  assert.equal(gifts?.extra.retry_after, 120);
  assert.equal(
    readShopRefusal({ code: "42501", message: "insufficient_balance" }),
    null,
    "a code with the wrong state is not ours",
  );
  assert.equal(readShopRefusal(new Error("boom")), null);
});

function endpoint(method: string, route: string) {
  for (const resource of RESOURCES)
    for (const one of resource.endpoints)
      if (one.method === method && one.path === route) return one;
  return null;
}

test("the documented answers are the contract's shape", () => {
  const shop = endpoint("GET", "/api/v1/shop");
  assert.ok(shop?.example);
  assert.equal(shop.scope, "profile.read");
  const answer = JSON.parse(shop.example).data as ShopAnswer;
  const item: ShopAnswer["items"][number] = {
    slug: "streak-protection",
    mineral: "COPPER",
    price: 2,
    hold_max: 1,
    held: 0,
    reason: null,
    available_at: null,
    giftable: true,
    bought_in: "shop",
    kind: "consumable",
    sold_until: null,
  };
  assert.deepEqual(Object.keys(answer).sort(), [
    "balance",
    "equipped_frame",
    "featured",
    "items",
    "wearer",
  ]);
  assert.deepEqual(Object.keys(answer.featured).sort(), ["ends_at", "item"]);
  for (const one of answer.items)
    assert.deepEqual(Object.keys(one).sort(), Object.keys(item).sort());

  const inventory = endpoint("GET", "/api/v1/shop/inventory");
  assert.ok(inventory?.example);
  const held = JSON.parse(inventory.example) as {
    data: ShopInventoryAnswer;
    next_cursor: string | null;
  };
  assert.ok("next_cursor" in held);
  assert.deepEqual(Object.keys(held.data).sort(), [
    "counts",
    "entries",
    "equipped_frame",
    "summary",
    "wearer",
  ]);
  assert.deepEqual(
    Object.keys(held.data.counts).sort(),
    ["all", ...SHOP_CATEGORIES, ...INVENTORY_STATES].sort(),
  );
  const entry: ShopInventoryEntry = {
    id: "x",
    item: "streak-protection",
    category: "protections",
    state: "available",
    source: "bought",
    acquired_at: "2026-12-06T18:20:00.000Z",
    person: null,
    used_on: null,
    paid: null,
    restored: null,
    reroll: null,
  };
  assert.deepEqual(
    Object.keys(held.data.entries[0]).sort(),
    Object.keys(entry).sort(),
  );
  assert.deepEqual((inventory.query ?? []).map((one) => one.name).sort(), [
    "category",
    "cursor",
    "lang",
    "limit",
    "q",
    "sort",
    "state",
  ]);

  const receipt: ShopReceipt = {
    purchase_id: "x",
    item: "streak-protection",
    replayed: false,
    gift_to: null,
  };
  for (const [method, route] of [
    ["POST", "/api/v1/shop/purchases"],
    ["POST", "/api/v1/missions/reroll"],
    ["POST", "/api/v1/missions/repair"],
  ]) {
    const one = endpoint(method, route);
    assert.ok(one?.example, route);
    assert.equal(one.scope, "profile.write", route);
    assert.equal(one.bucket, "write", route);
    // Missões also says whether a held one was spent (0165).
    const keys = route.startsWith("/api/v1/missions/")
      ? [...Object.keys(receipt), "used_held"]
      : Object.keys(receipt);
    assert.deepEqual(
      Object.keys(JSON.parse(one.example).data).sort(),
      keys.sort(),
      route,
    );
  }
});

test("the inventory's filters read from the address, and the defaults are left out of it", () => {
  const read = (search: string) => {
    const params = new URLSearchParams(search);
    return readInventoryQuery((name) => params.get(name));
  };
  assert.deepEqual(read(""), INVENTORY_DEFAULTS);
  assert.deepEqual(
    read("category=wands&state=lost&sort=price"),
    INVENTORY_DEFAULTS,
  );
  const asked = read("category=rerolls&state=used&sort=name&q=%20Ana%20");
  assert.deepEqual(asked, {
    category: "rerolls",
    state: "used",
    sort: "name",
    q: "Ana",
  });
  assert.equal(
    inventorySearch(asked),
    "?category=rerolls&state=used&sort=name&q=Ana",
  );
  assert.equal(inventorySearch(INVENTORY_DEFAULTS), "");
  assert.equal(
    inventorySearch(INVENTORY_DEFAULTS, { lang: "es", cursor: null }),
    "?lang=es",
  );
});

test("names are sorted and searched in the reader's language, accents aside", () => {
  assert.deepEqual(itemNameOrder("pt-BR"), [
    "frame-copper",
    "frame-eternal-flame",
    "frame-arcade-pad",
    "frame-ruby-crown",
    "frame-diamond",
    "frame-pixel-hero",
    "frame-goty-2026",
    "frame-neon",
    "streak-protection",
    "streak-repair",
    "mission-reroll",
  ]);
  assert.deepEqual(itemNameOrder("en"), [
    "frame-pixel-hero",
    "frame-arcade-pad",
    "frame-copper",
    "frame-diamond",
    "frame-eternal-flame",
    "streak-protection",
    "frame-goty-2026",
    "mission-reroll",
    "frame-neon",
    "frame-ruby-crown",
    "streak-repair",
  ]);
  assert.deepEqual(inventorySearchTerms("pt-BR", "néon")?.items, [
    "frame-neon",
  ]);
  const terms = inventorySearchTerms("pt-BR", "protecao");
  assert.deepEqual(terms?.items, ["streak-protection"]);
  assert.deepEqual(inventorySearchTerms("en", "review")?.missions, [
    "write-review",
  ]);
  assert.equal(inventorySearchTerms("en", "@ana")?.user, "ana");
  assert.equal(inventorySearchTerms("en", "  "), null);
});
