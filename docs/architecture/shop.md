# Shop

The shop (Loja, `/[lang]/shop`) spends minerals on things that help the
mission streak. Phase 1 (migration 0163, approved by the owner on
2026-12-06) sells three consumables; phase 2 (0164, the same day) adds
avatar frames, the first cosmetics (see "Avatar frames" below); phase 3
(0165, 2026-12-07) lets every item be bought ahead and given (see "Held
swaps and repairs" below). The
database owns every rule here; the interface only explains them. It extends
`minerals.md` (the balance and the trust rules) and `missions.md` (the
streak and the day's three).

## The items

| Item                | Slug                | Price    | What it does                                                                                                                  |
| ------------------- | ------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Proteção extra      | `streak-protection` | 2 copper | Covers one missed day, as an earned protection does. One held at most, on top of the earned ones (2 at most). Can be given.   |
| Reparo de sequência | `streak-repair`     | 1 gold   | Restores a streak broken by one missed day, within 48 hours of the break. Once every 30 days. Two held at most. Can be given. |
| Troca de missão     | `mission-reroll`    | 1 copper | Swaps one of today's three, not yet done, for another mission. Once a day. Five held at most. Can be given.                   |

The prices are the approved ones. Copper is the commonest draw (45%), so
a protection or a reroll costs what activity pays most often; gold is drawn
15% of the time, three times rarer, so a repair, which gives back a streak
already lost, costs more than a protection bought ahead. Each item is priced in one mineral and a purchase checks the
balance of that mineral only: minerals are not exchanged for one another.

Reroll and repair are used where they act, on `/missions` (Trocar on a
mission, the repair card above today's three). Until 0165 they were bought
there and spent at once; since 0165 they are also sold from the shop page,
for oneself or as a gift, and held until used (see "Held swaps and
repairs").

## The ledger

`public.shop_purchases` holds one row per purchase with the mineral and
the price paid then. It is the second outgoing ledger beside
`public.mineral_transfers`: `public.profile_minerals` subtracts it, so a
balance is still derived and never stored. Nobody writes the table
directly; only `public.buy_shop_item(item, gift_to, request_key,
mission_position)` inserts, as owner. What a purchase leaves behind is a row
the streak reads: `shop_protections` (acquired on, used on),
`mission_repairs` (the missed day) or `mission_rerolls` (the day, the
position, the missions swapped).

`buy_shop_item` follows `transfer_minerals` (0146): it validates before it
locks, locks the profiles involved lowest id first `FOR NO KEY UPDATE`,
refuses REPEATABLE READ (the balance must be read after the lock), and is
idempotent by `request_key`: the same key answers the same purchase with
`replayed`, the same key for a different purchase is refused. The API takes
the key from the body or the `Idempotency-Key` header; the page mints one per
dialog, so a double tap or a retry never charges twice.

## Who can buy

Only accounts the mineral rules trust: a confirmed e-mail, an account at
least 7 days old, not suspended (`private.mission_reward_wait_for`, the
same rule that holds Missões rewards and transfers). The shop answers why an
account cannot buy yet, and when it can, and the page says it beside the
price. Nothing that was free before the shop became paid, and nothing in
the shop buys minerals, badges or marks.

## The streak with purchases

`private.mission_streak_detail(target, today)` is the streak of
`missions.md` with three additions; `private.mission_streak` keeps its
signature and columns and answers from it, so the profile, the ranking, the
streak marks (and the badges they award), the rewards and the notices count
purchases with no change of their own. `missionStreakDetail` in
`mission-streak.ts` is the same rule in TypeScript for `/missions`, held to
the SQL by `tests/db/shop.test.mts`.

- **Order on a missed day:** an earned protection first, then a repair of
  that day, then the oldest bought protection. Spending a bought one starts
  the run toward the next earned protection over, as spending an earned one
  does, so buying never helps earn free protections.
- **From the purchase on:** a bought protection covers only days from the
  São Paulo day it was bought. Covering an earlier day would be a repair at
  a lower price.
- **One bought cover a week:** at most one day per São Paulo week (Monday to
  Sunday) is covered by something bought, a bought protection or a repair.
  One ceiling for both is simpler to explain and caps their sum: at most
  about 4 bought days in 30.
- **Covered is not counted:** a covered day keeps the streak alive without
  growing it, and badges and marks count counted days only. A 100-day
  streak still needs 100 days with a mission.
- **Recorded use:** the derivation decides which bought protection covered
  which day; `used_on` is written for days at least two days old (out of
  the window in which settling can still fill yesterday), and the derivation
  honours a recorded use, so recording never changes the answer.

## Repair

A break qualifies when all of these hold:

1. the missed day D broke the streak (nothing covered it);
2. the broken streak was at least 3 days, the threshold of the streak risk
   notice: the repair offers what the notice warned about, and a shorter
   streak is rebuilt in fewer days than the gold costs;
3. today is D + 1, or D + 2 with D + 1 counted (the break happens at the
   midnight that closes D; 48 hours later is the midnight that closes
   D + 2, and two missed days in a row are not one break);
4. no repair in the last 30 days (rolling, by purchase time);
5. D's week has no other bought cover.

`public.my_mission_streak_extras()` answers the offer
(`private.mission_repair_check` holds the rules) and the page shows it
above today's three; `POST /api/v1/missions/repair` buys it.

## Reroll

One per person and day (`mission_rerolls` keyed on both), and only a
mission not yet done. The replacement is fixed by `md5(day:person:slug)`
among the active missions outside the day's three, so retrying never fishes
for a better one. `private.refresh_mission_days` reads each person's plan
(`public.my_mission_plan()`: the shared three with the rerolled position
swapped) and counts the new mission only from occurrences recorded after
the swap (`created_at >= rerolled_at`), so nothing counts twice, and the
swapped one stops counting that day. `mission_days` only grows and the
swapped mission was not done, so nothing goes down.

## Held swaps and repairs

The owner, 2026-12-07: "qualquer item da loja tem que ser possível comprar
ou presentear, não apenas 1 em especifico". A swap or a repair bought from
the shop page, or received as a gift, is a row of
`public.shop_held_items` (written only by the shop's functions) until it is
used. `shop_items.hold_max` bounds what one account holds: 5 swaps (a
week's worth of the once-a-day rule, with slack) and 2 repairs (the
30-day rule makes a third useless for two months). The protection keeps
its own table and its ceiling of one.

`POST /missions/reroll` and `/missions/repair` spend the oldest held one
first (`public.use_held_shop_item`): no mineral and no trust check, since
it was paid for already, by the holder or a friend, but every rule of the
item itself (once a day, a mission not done; a break that qualifies). With
none held they buy one and spend it at once, as before. A retry with the
same `request_key` answers what happened, including after the last held
one was spent. Missões says how many are held on Trocar and in both
confirmations, and the button reads "Usar troca guardada" instead of the
price.

`public.buy_shop_item` keeps its signature and its behaviour for the
build before 0165; the shop page buys through
`public.buy_shop_item_kept`, which holds a swap or a repair instead of
spending it.

## Gifts

Every item can be bought for somebody else (a protection since 0163, a
frame since 0164, a swap and a repair since 0165). A protection, as the
first one, is described here; the others follow the same rules, each
within the recipient's own ceiling of that item. Only for a mutual follow:
the gift arrives as a notice and takes the recipient's single bought slot
without asking, and a mutual follow means both chose to be in touch. The
sending rules of minerals apply too (blocks either way, a suspended
account, a private profile), the buyer must be trusted, at most 3 gifts in
24 hours (rolling, as transfers), and never over the recipient's ceiling of
one held. The recipient is told by `shop_gift` (actor: the giver; target:
the purchase; it leads to `/missions`), always on, as `mineral_transfer`
is: a gift from somebody is news, and the ceiling bounds how many arrive.

## The API

| Route                          | Scope, bucket                | Answers                                                                                                                 |
| ------------------------------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `GET /api/v1/shop`             | public, `profile.read`, read | the items, with the reader's balance, held count and why each cannot be bought yet, and the week's featured item        |
| `GET /api/v1/shop/inventory`   | `profile.read`, read         | one page of the reader's inventory, filtered, with the protections held against their ceilings and the count per filter |
| `POST /api/v1/shop/purchases`  | `profile.write`, write       | any item, for oneself or `gift_to`; a swap or a repair is held; 201 with the receipt                                    |
| `POST /api/v1/missions/reroll` | `profile.write`, write       | swaps the mission at `position`, with a held swap first                                                                 |
| `POST /api/v1/missions/repair` | `profile.write`, write       | repairs the offered break, with a held repair first                                                                     |

Refusals come back as the API's usual errors with a `reason`
(`insufficient_balance` with the `mineral`, `hold_limit`, `week_covered`,
`repair_recent` with `available_at`, `gift_limit` with `retry_after`, the
trust reasons, and so on), read by `shop-refusals.ts` and explained in
three languages by `shop-catalogue.ts`. `GET /api/v1/missions` gains
`rerolled` on a mission, `streak.bought` and `shop` (the offers), and
`/missions/history` gains `covered_by` on a covered day, all optional.

## The inventory

Everything a person holds or held from the shop is one list
(`private.shop_inventory_entries`): each protection (bought or received,
held or spent, with the day it covered, from the derivation until the day
is recorded), each gift sent, each repair and each swap, with the mission
day it acted on. Nothing new is stored for it.
`public.my_shop_inventory` filters it by category (protections, repairs,
swaps; cosmetics answer nothing until phase 2), by state (available, used,
gift received, gift sent; a gift received is a protection, so it is also
available or used) and by a search, and orders it newest first or by the
item's name. The page is keyed on (rank, time, id), rank being the item's
place in the reader's alphabetical order under the name sort, so the list
can grow (a swap a day) and still be read a page at a time.

Names are the build's, in three languages, so the build turns the reader's
words into what the database can match: the item slugs and mission slugs
whose name holds them (accents aside), and the words themselves for the
other person's username, with `%` and `_` taken as letters
(`inventory-query.ts`). The API takes the same filters as the page,
`category`, `state`, `sort`, `q`, `lang`, `cursor` and `limit`, and the
page keeps them in its address, so a filtered view reloads as it was.

## The interface

`/[lang]/shop` is laid out as a storefront, after the Discord Shop (the
owner's reference, 2026-12-07): a featured item across the top, the
catalogue in turn one São Paulo week each (the same for everybody, with the
time to the next one); a line with what the reader holds (protections,
swaps and repairs against their ceilings, frames owned); then every item
as a tile in a grid, frames and streak items each under their name. From
1024px the order ("Ordenar por": newest, cheapest, rarest, name) and the
filters (type, rarity, mineral, and for a signed-in reader what can be
bought now) stand in a column beside the grid; below that they open from
a Filtros button as a bottom sheet. The shop never shows the balance: the
wallet does. Prices are the approved ones everywhere: the featured item is
not discounted and nothing is sold as limited. A tile is the item's art on
its own colour, what it is, its name, the price and a gift button; it opens
the details in two columns from 768px: on the left the item, its price,
"Comprar por" and Presentear (Equipar for a frame owned) and the rules; on
the right a preview, a frame on the reader's own profile card, in a comment
and in a notice, a streak item as Missões draws it. A visitor sees all of
it with an invitation to sign in.

`/[lang]/shop/inventory` (signed in) heads with the protections held
against their ceilings (bought, earned) and today's swap, then the list
with category tabs and their counts, the state and the order, a search once
there are six things or more, and an empty state for each filter. Each
thing says where it came from (bought, a gift from or for @someone, and
when), what it paid, and for a consumable the day it acted on. It is linked
from the shop's header, from the holding line and from the wallet, beside
the shop's own link. `/missions` shows a bought protection beside the
earned ones, Trocar and the repair card. The site's header has no shop
icon: it already holds Criar, Lançamentos, the wallet, Missões and the
bell, the shop is visited rarely, and it is one tap from the wallet and
from Missões.

## Avatar frames

Phase 2 (0164) sells eight frames drawn around the avatar. A frame is a
`shop_items` row of `kind` frame, owned for good (`hold_max` 1, one row
in `shop_cosmetics` per person and frame, never spent) and worn through
`profiles.avatar_frame`, which everybody may read because it is drawn
wherever the avatar is.

| Frame               | Slug                  | Price     | Tier                |
| ------------------- | --------------------- | --------- | ------------------- |
| Aro de Cobre        | `frame-copper`        | 4 copper  | common              |
| Controle Clássico   | `frame-arcade-pad`    | 2 gold    | rare                |
| Herói 8-bit         | `frame-pixel-hero`    | 2 gold    | rare                |
| Neon Synthwave      | `frame-neon`          | 2 emerald | epic                |
| Chama Eterna        | `frame-eternal-flame` | 2 emerald | epic                |
| Louros do GOTY      | `frame-goty-2026`     | 3 gold    | seasonal, to 15 Dec |
| Cristal de Diamante | `frame-diamond`       | 2 diamond | legendary           |
| Coroa de Rubi       | `frame-ruby-crown`    | 1 ruby    | legendary           |

The price rises with rarity counted in draws, not only in mineral: at the
draw rates of `minerals.md`, a frame takes about 9 draws (copper), 13
(gold), 20 (the seasonal one), 25 (emerald), 42 (diamond) and 500 (ruby),
so each tier takes clearly longer to reach than the one below. The tier is the build's word (`FRAME_TIER`), shown as a pill with
the mineral's dot; the database knows only the price. A seasonal frame
has `sold_until` (`frame-goty-2026`: the end of 15 December 2026 in São
Paulo): after it the catalogue leaves it out and a purchase is refused with
`sale_ended`, while whoever bought it keeps and wears it.

Owning and wearing are kept honest by the database. `buy_shop_item`
refuses a frame the buyer owns (`already_owned`) or the recipient owns
(`recipient_owns`), and gifts a frame under the gift rules above; the
notice `shop_gift` then names the frame and leads to the inventory's
cosmetics, where it is worn. `set_avatar_frame(frame)` (`PATCH /profile`
with `avatar_frame`, a slug or null) wears or takes off a frame for free,
and a trigger on `profiles` refuses any frame the person does not own
(`frame_not_owned`), whatever writes the column; a cosmetic row deleted
takes the frame off.

Where it shows. The shop draws the frames on the reader's own avatar (or
the site's letter for a visitor) on a shelf of their own above the others,
with the tier, "Sua" for one owned and "Equipada" for the one worn, and
Equipar beside Presentear once it is owned. The inventory lists them under
Cosméticos with Equipar. Settings, Perfil, has the card "Moldura do avatar"
to switch between the frames owned or take it off, the others locked with
their price and leading to the shop. The frame is drawn around the
avatar on the profile header (moving, as the page's subject), in comments,
in the inbox and in the Missões ranking (moving while the pointer is on
it): every read of those carries `avatar_frame` beside `avatar_url`.

The art is the build's (`src/features/shop/frames/avatar-frame.tsx`): an
SVG on a 200 board whose middle 144 is the avatar, so the frame box is the
avatar's grown by 19.44% on each side and spills over without moving any
layout. A frame is the same drawing at every size, down to the 18px of a
list: a compact version under 32px (a ring and one mark) read as a poorer,
different frame, and the owner asked for the whole frame everywhere
(2026-12-07), with more detail in each.
The moving parts follow the motion rules of `frontend-styling.md`: only
`transform` and `opacity`, every part drawn in place on the first frame,
nothing under 40% opacity, still under reduced motion, and in a list only
while hovered.

## Later phases

- More cosmetics (name plates, profile effects), on the same permanent
  items and `kind`, with art per item and nothing free-text to moderate.

## Rolling compatibility

0163 is additive: new tables and functions, and restatements with the same
signatures and columns (`profile_minerals`, `mission_streak`,
`refresh_mission_days`, `notify_mission_streak_risk`,
`mission_following_ranking`, `notification_preference_enabled`), and
`notifications_kind_check` replaced NOT VALID keeping every kind.

The build before it reads balances only through `profile_minerals`, now
net of purchases, so its wallet, its send dialog and `transfer_minerals`
see the right amounts. The profile streak, the ranking, the marks and the
notices are counted in SQL and are right at once. Its `/missions` computes
the streak in TypeScript without purchases and reads the shared plan, so a
buyer sees there, until the rollout ends, the streak and the missions as
they were before buying. It has no purchase routes, and a `shop_gift`
reaching its inbox reads as a generic update. The new build's health probe
asks for `public.buy_shop_item(text,uuid,text,integer)`, so a replica on it
without the migration reports itself down.

0164 is additive in the same way: two columns on `shop_items` with a
constant default, a nullable `profiles.avatar_frame` with its foreign key
added NOT VALID and validated (every value null), a new table, and
restatements with the same signatures and columns (`buy_shop_item`,
`shop_catalogue`, the inventory functions). The build before it leaves
out any item slug it does not know (`isShopItem`), so frames are invisible
there until the rollout ends, and it never reads `avatar_frame`. The new
build's probe asks for `public.set_avatar_frame(text)`.

0165 is additive too: a new table, two `hold_max` values, new functions,
and restatements with the same signatures and columns (`buy_shop_item`,
`shop_catalogue`, the inventory functions). The build before it calls
`buy_shop_item` with the same four arguments and gets the same results (a
swap with a place and a repair for oneself are spent at once), never reads
the held table, and still sends the swap and the repair to `/missions`;
something held during the rollout waits there until the new build spends
it. The new build's probe asks for
`public.use_held_shop_item(text,text,integer)`.
