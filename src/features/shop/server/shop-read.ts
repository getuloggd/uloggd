import "server-only";
import type { PoolClient } from "pg";
import { ApiFailure } from "@/server/api/route";
import { resolveUsername } from "@/features/connections/server/api/social";
import type { MineralHolding, MineralKind } from "@/features/wallet/minerals";
import {
  CONSUMABLE_ITEMS,
  isFrame,
  isShopItem,
  type InventoryCounts,
  type ShopAnswer,
  type ShopInventoryAnswer,
  type ShopInventoryEntry,
  type ShopItem,
  type ShopItemSlug,
  type HeldItem,
  type ShopReason,
  type ShopReceipt,
  type FrameSlug,
  type ShopWearer,
} from "@/features/shop/shop-types";
import {
  inventorySearchTerms,
  itemNameOrder,
  type InventoryQuery,
} from "@/features/shop/inventory-query";
import type { UiLang } from "@/shared/i18n/ui-text";
import { readShopRefusal } from "./shop-refusals";

type Client = Pick<PoolClient, "query">;

/** A database refusal of a purchase, in the API's own shape, or null. */
export function shopRefusal(error: unknown) {
  const refusal = readShopRefusal(error);
  return refusal
    ? new ApiFailure(refusal.code, refusal.said, refusal.extra)
    : null;
}

/**
 * The week's featured item: the consumables in turn, one a week, counted
 * from the Monday the shop opened, so every replica agrees. The frames have
 * a shelf of their own at the top of the shop instead, and a seasonal one
 * could leave the shop in the middle of its week.
 */
export function featuredItem(weekStartsOn: string): ShopItemSlug {
  const weeks = Math.floor(
    (Date.parse(`${weekStartsOn}T00:00:00Z`) -
      Date.parse("2026-11-30T00:00:00Z")) /
      (7 * 86_400_000),
  );
  const count = CONSUMABLE_ITEMS.length;
  return CONSUMABLE_ITEMS[((weeks % count) + count) % count];
}

/**
 * The catalogue with the reader's place in it (`public.shop_catalogue`):
 * what each costs, what they hold, and why they cannot buy it now. A
 * visitor gets the catalogue with `authentication_required` on every item.
 * An item this build does not know is left out. A reader also gets the
 * frame they wear and their own avatar, which the frames are drawn around.
 */
export async function readShop(
  client: Client,
  signedIn: boolean,
): Promise<ShopAnswer> {
  const [{ rows }, balance, { rows: week }, wearer] = await Promise.all([
    client.query<{
      slug: string;
      kind: ShopItem["kind"];
      mineral: MineralKind;
      price: number;
      hold_max: number | null;
      held: number;
      reason: ShopReason | null;
      available_at: Date | null;
      sold_until: Date | null;
    }>(
      `select c.slug, i.kind, c.mineral, c.price, c.hold_max, c.held,
              c.reason, c.available_at, i.sold_until
         from public.shop_catalogue() c
         join public.shop_items i on i.slug = c.slug
        order by c."position"`,
    ),
    signedIn
      ? client
          .query<{
            mineral: MineralKind;
            amount: string;
            weight: number;
            rank: number;
          }>(
            `select mineral, amount::text, weight, rank
               from public.profile_minerals(private.current_profile_id())`,
          )
          .then(({ rows: held }) =>
            held.map((row): MineralHolding => ({
              mineral: row.mineral,
              amount: Number(row.amount),
              weight: row.weight,
              rank: row.rank,
            })),
          )
      : Promise.resolve(null),
    client.query<{ starts_on: string; ends_at: Date }>(
      `select (d - (extract(isodow from d)::integer - 1))::text as starts_on,
              ((d - (extract(isodow from d)::integer - 1) + 7)::timestamp
                at time zone 'America/Sao_Paulo') as ends_at
         from (select (now() at time zone 'America/Sao_Paulo')::date as d) t`,
    ),
    signedIn ? readWearer(client) : Promise.resolve(null),
  ]);
  const items: ShopItem[] = rows.flatMap((row) =>
    isShopItem(row.slug)
      ? [
          {
            slug: row.slug,
            kind: row.kind,
            mineral: row.mineral,
            price: row.price,
            hold_max: row.hold_max,
            held: row.held,
            reason: row.reason,
            available_at: row.available_at?.toISOString() ?? null,
            // Every item is sold here and can be given (0165): a swap or a
            // repair bought in the shop is held for /missions.
            giftable: true,
            bought_in: "shop",
            sold_until: row.sold_until?.toISOString() ?? null,
          },
        ]
      : [],
  );
  return {
    items,
    balance,
    featured: {
      item: featuredItem(week[0].starts_on),
      ends_at: week[0].ends_at.toISOString(),
    },
    ...wearing(wearer),
  };
}

/** The reader's own profile row, which the frames are drawn around. */
async function readWearer(client: Client) {
  const { rows } = await client.query<
    ShopWearer & { avatar_frame: string | null }
  >(
    `select username, display_name, avatar_url, avatar_frame
       from public.profiles
      where id = private.current_profile_id()`,
  );
  return rows[0] ?? null;
}

function wearing(
  wearer: (ShopWearer & { avatar_frame: string | null }) | null,
): { equipped_frame: FrameSlug | null; wearer: ShopWearer | null } {
  return {
    equipped_frame: isFrame(wearer?.avatar_frame) ? wearer.avatar_frame : null,
    wearer: wearer
      ? {
          username: wearer.username,
          display_name: wearer.display_name,
          avatar_url: wearer.avatar_url,
        }
      : null,
  };
}

type InventoryCursor = { rank: number; at: string; id: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function encodeInventoryCursor(cursor: InventoryCursor) {
  return Buffer.from(
    JSON.stringify([cursor.rank, cursor.at, cursor.id]),
    "utf8",
  ).toString("base64url");
}

/** Nonsense is refused, so a broken link does not quietly start over. */
export function decodeInventoryCursor(raw: string | null) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (Array.isArray(parsed) && parsed.length === 3) {
      const [rank, at, id] = parsed;
      if (
        Number.isInteger(rank) &&
        typeof at === "string" &&
        !Number.isNaN(Date.parse(at)) &&
        typeof id === "string" &&
        UUID.test(id)
      )
        return { rank, at, id } as InventoryCursor;
    }
  } catch {
    return invalidCursor();
  }
  return invalidCursor();
}

function invalidCursor(): never {
  throw new ApiFailure("invalid_request", "cursor must be a next_cursor.");
}

type EntryRow = {
  rank: number;
  entry_id: string;
  item: string;
  category: ShopInventoryEntry["category"];
  state: ShopInventoryEntry["state"];
  gift_received: boolean;
  at: Date;
  at_text: string;
  counterpart_username: string | null;
  counterpart_display_name: string | null;
  used_on: string | null;
  mineral: MineralKind | null;
  price: number | null;
  restored: number | null;
  reroll_from: string | null;
  reroll_to: string | null;
};

/**
 * One page of the reader's inventory, filtered as the page asks, with the
 * protections held against their ceilings and the counts for the filters.
 * Names (the search, the name sort) are matched in the reader's language.
 */
export async function readShopInventory(
  client: Client,
  {
    query,
    lang,
    cursor,
    limit,
  }: {
    query: InventoryQuery;
    lang: UiLang;
    cursor: InventoryCursor | null;
    limit: number;
  },
): Promise<{ answer: ShopInventoryAnswer; next_cursor: string | null }> {
  const search = inventorySearchTerms(lang, query.q);
  const { rows } = await client.query<EntryRow>(
    `select rank, entry_id, item, category, state, gift_received, at,
            at::text as at_text, counterpart_username,
            counterpart_display_name, used_on::text as used_on, mineral,
            price, restored, reroll_from, reroll_to
       from public.my_shop_inventory(
         of_category => $1, in_state => $2, sort_by => $3, name_order => $4,
         search_items => $5, search_missions => $6, search_user => $7,
         after_rank => $8, after_at => $9::timestamptz, after_id => $10,
         page_size => $11)`,
    [
      query.category,
      query.state,
      query.sort,
      itemNameOrder(lang),
      search?.items ?? null,
      search?.missions ?? null,
      search?.user ?? null,
      cursor?.rank ?? null,
      cursor?.at ?? null,
      cursor?.id ?? null,
      limit + 1,
    ],
  );
  const [{ rows: summary }, wearer] = await Promise.all([
    client.query<{
      earned_held: number;
      earned_max: number;
      bought_held: number;
      bought_max: number | null;
      rerolled_today: boolean;
      counts: InventoryCounts;
    }>(
      `select earned_held, earned_max, bought_held, bought_max, rerolled_today,
            counts
       from public.my_shop_inventory_summary()`,
    ),
    readWearer(client),
  ]);
  const rest = rows.length > limit;
  const page = rest ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  const head = summary[0];
  return {
    answer: {
      summary: {
        protections: {
          earned: { held: head?.earned_held ?? 0, max: head?.earned_max ?? 2 },
          bought: { held: head?.bought_held ?? 0, max: head?.bought_max ?? 1 },
        },
        reroll_used_today: head?.rerolled_today ?? false,
      },
      counts: head?.counts ?? {
        all: 0,
        protections: 0,
        repairs: 0,
        rerolls: 0,
        cosmetics: 0,
        available: 0,
        used: 0,
        gift_received: 0,
        gift_sent: 0,
      },
      entries: page.flatMap((row) =>
        isShopItem(row.item)
          ? [
              {
                id: row.entry_id,
                item: row.item,
                category: row.category,
                state: row.state,
                source: row.gift_received ? "gift" : "bought",
                acquired_at: row.at.toISOString(),
                person: row.counterpart_username
                  ? {
                      username: row.counterpart_username,
                      display_name: row.counterpart_display_name,
                    }
                  : null,
                used_on: row.used_on,
                paid:
                  row.mineral && row.price !== null
                    ? { mineral: row.mineral, price: row.price }
                    : null,
                restored: row.restored,
                reroll:
                  row.reroll_from && row.reroll_to
                    ? { from: row.reroll_from, to: row.reroll_to }
                    : null,
              } satisfies ShopInventoryEntry,
            ]
          : [],
      ),
      ...wearing(wearer),
    },
    next_cursor:
      rest && last
        ? encodeInventoryCursor({
            rank: last.rank,
            at: last.at_text,
            id: last.entry_id,
          })
        : null,
  };
}

export type PurchaseInput = {
  item: ShopItemSlug;
  /** A gift's recipient, by username. */
  giftTo: string | null;
  requestKey: string | null;
  /** For a reroll: the place among today's missions, from 1. */
  position: number | null;
  /**
   * The shop page's purchase (`buy_shop_item_kept`): a swap or a repair is
   * held for later instead of spent at once.
   */
  keep?: boolean;
};

/**
 * One purchase, in the caller's transaction (`public.buy_shop_item`). The
 * database decides everything: trust, balance, ceilings, the gift's rules.
 */
export async function buyShopItem(
  client: Client,
  input: PurchaseInput,
): Promise<ShopReceipt> {
  const recipient = input.giftTo
    ? await resolveUsername(client, input.giftTo)
    : null;
  const { rows } = await client.query<{
    purchase_id: string;
    replayed: boolean;
  }>(
    input.keep
      ? `select purchase_id, replayed from public.buy_shop_item_kept(
           item => $1, gift_to => $2, request_key => $3)`
      : `select purchase_id, replayed from public.buy_shop_item(
           item => $1, gift_to => $2, request_key => $3, mission_position => $4)`,
    input.keep
      ? [input.item, recipient, input.requestKey]
      : [input.item, recipient, input.requestKey, input.position],
  );
  return {
    purchase_id: rows[0].purchase_id,
    item: input.item,
    replayed: rows[0].replayed,
    gift_to: input.giftTo,
  };
}

/** The swaps and repairs the caller holds (`public.my_held_shop_items`). */
export async function readHeldItems(
  client: Client,
): Promise<Record<"mission-reroll" | "streak-repair", HeldItem>> {
  const { rows } = await client.query<{
    item: string;
    held: number;
    hold_max: number | null;
    use_reason: ShopReason | null;
    use_available_at: Date | null;
  }>(
    `select item, held, hold_max, use_reason, use_available_at
       from public.my_held_shop_items()`,
  );
  const of = (slug: string): HeldItem => {
    const row = rows.find((one) => one.item === slug);
    return {
      held: row?.held ?? 0,
      max: row?.hold_max ?? 1,
      use_reason: row?.use_reason ?? null,
      use_available_at: row?.use_available_at?.toISOString() ?? null,
    };
  };
  return {
    "mission-reroll": of("mission-reroll"),
    "streak-repair": of("streak-repair"),
  };
}

/**
 * A swap or a repair on /missions: one held is spent first
 * (`public.use_held_shop_item`, free, it was paid for), and only with none
 * held is one bought and spent at once (`buy_shop_item`). A retry with the
 * same key answers whichever happened.
 */
export async function spendOrBuy(
  client: Client,
  input: {
    item: "mission-reroll" | "streak-repair";
    requestKey: string | null;
    position: number | null;
  },
): Promise<ShopReceipt> {
  const held = await readHeldItems(client);
  // A retry after the last held one was spent finds none held, yet must
  // answer that spend rather than buy another.
  const spentWithKey =
    input.requestKey !== null &&
    (
      await client.query(
        `select 1 from public.shop_held_items
          where profile_id = (select private.current_profile_id())
            and used_key = $1`,
        [input.requestKey],
      )
    ).rowCount !== 0;
  if (held[input.item].held > 0 || spentWithKey) {
    const { rows } = await client.query<{
      purchase_id: string | null;
      replayed: boolean;
    }>(
      `select purchase_id, replayed from public.use_held_shop_item(
         item => $1, request_key => $2, mission_position => $3)`,
      [input.item, input.requestKey, input.position],
    );
    return {
      purchase_id: rows[0].purchase_id ?? "",
      item: input.item,
      replayed: rows[0].replayed,
      gift_to: null,
      used_held: true,
    };
  }
  return {
    ...(await buyShopItem(client, {
      item: input.item,
      giftTo: null,
      requestKey: input.requestKey,
      position: input.position,
    })),
    used_held: false,
  };
}
