"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  Check,
  CircleUserRound,
  Flame,
  SlidersHorizontal,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { buttonClass } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import { Switch } from "@/components/ui/switch";
import { tabCountClass } from "@/components/ui/tabs";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterSelect } from "@/components/shared/filter-select";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { AvatarPerson } from "@/components/shared/avatar";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import { mineralName, type MineralKind } from "@/features/wallet/minerals";
import {
  FRAME_TIER,
  say,
  SHOP_TEXT,
  shopReasonText,
  TIER_TEXT,
  TRUST_REASONS,
  type FrameTier,
} from "@/features/shop/shop-catalogue";
import {
  isFrame,
  type ShopAnswer,
  type ShopItem,
  type ShopItemSlug,
} from "@/features/shop/shop-types";
import { ShopArt, shopTint } from "./shop-art";
import { PurchaseDialog } from "./purchase-dialog";
import { TierPill } from "./frame-parts";
import { canGift, itemTypeText, MINERAL_ORDER, PriceTag } from "./shop-parts";

type ItemType = "frame" | "consumable";
type BrowseSort = "new" | "cheap" | "dear" | "name";

const TIER_ORDER: FrameTier[] = [
  "common",
  "rare",
  "epic",
  "legendary",
  "seasonal",
];

type Filters = {
  types: ItemType[];
  tiers: FrameTier[];
  minerals: MineralKind[];
  buyable: boolean;
};

const NO_FILTERS: Filters = {
  types: [],
  tiers: [],
  minerals: [],
  buyable: false,
};

function matches(item: ShopItem, filters: Filters) {
  if (filters.types.length > 0 && !filters.types.includes(item.kind))
    return false;
  if (
    filters.tiers.length > 0 &&
    !(isFrame(item.slug) && filters.tiers.includes(FRAME_TIER[item.slug]))
  )
    return false;
  if (filters.minerals.length > 0 && !filters.minerals.includes(item.mineral))
    return false;
  return !filters.buyable || item.reason === null;
}

/** A price's place among all of them: the mineral's rarity, then the amount. */
function priceRank(item: ShopItem) {
  return MINERAL_ORDER.indexOf(item.mineral) * 1000 + item.price;
}

/**
 * Every item, as a storefront: the order and the filters in a column
 * beside the cards from 1024px (in a sheet under a button below it), and
 * the cards in a grid, the frames and the streak items each under their
 * name, and the shop's rules under them. A card opens the item's details;
 * its gift button gives it at once.
 */
export function Browse({
  lang,
  shop,
  signedIn,
  onOpen,
  aside,
}: {
  lang: UiLang;
  shop: ShopAnswer;
  signedIn: boolean;
  onOpen: (slug: ShopItemSlug) => void;
  /** Read under the cards. */
  aside: ReactNode;
}) {
  const [sort, setSort] = useState<BrowseSort>("new");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const active =
    filters.types.length +
    filters.tiers.length +
    filters.minerals.length +
    (filters.buyable ? 1 : 0);
  const shown = useMemo(() => {
    const position = (item: ShopItem) => shop.items.indexOf(item);
    return shop.items
      .filter((item) => matches(item, filters))
      .sort((a, b) => {
        if (sort === "name")
          return say(lang, SHOP_TEXT[a.slug].name).localeCompare(
            say(lang, SHOP_TEXT[b.slug].name),
            lang,
          );
        if (sort === "cheap") return priceRank(a) - priceRank(b);
        if (sort === "dear") return priceRank(b) - priceRank(a);
        return position(b) - position(a);
      });
  }, [shop.items, filters, sort, lang]);
  const groups: { type: ItemType; title: string; lead: string }[] = [
    {
      type: "frame",
      title: tri(
        lang,
        "Molduras de avatar",
        "Avatar frames",
        "Marcos de avatar",
      ),
      lead: tri(
        lang,
        "Em volta do seu avatar no perfil, nos comentários e nas notificações. Compra única, troca grátis em Configurações, Perfil.",
        "Around your avatar on your profile, in comments and in notifications. Bought once, switched for free in Settings, Profile.",
        "Alrededor de tu avatar en el perfil, los comentarios y las notificaciones. Compra única, cambio gratis en Ajustes, Perfil.",
      ),
    },
    {
      type: "consumable",
      title: tri(
        lang,
        "Para a sua sequência",
        "For your streak",
        "Para tu racha",
      ),
      lead: tri(
        lang,
        "Proteja, conserte ou troque. Compre antes e guarde, ou dê para alguém: tudo se usa em Missões.",
        "Protect, repair or swap. Buy ahead and hold, or give one away: all of it is used in Missions.",
        "Protege, repara o cambia. Compra antes y guarda, o regala: todo se usa en Misiones.",
      ),
    },
  ];
  const filterFields = (
    <FilterFields
      lang={lang}
      items={shop.items}
      filters={filters}
      setFilters={setFilters}
      signedIn={signedIn}
    />
  );
  const sortField = (
    <FilterSelect
      label={tri(lang, "Ordenar por", "Sort by", "Ordenar por")}
      value={sort}
      onChange={(value) => setSort(value as BrowseSort)}
      options={[
        {
          value: "new",
          label: tri(lang, "Novidades", "Newest", "Novedades"),
          icon: <Sparkles size={14} aria-hidden />,
        },
        {
          value: "cheap",
          label: tri(lang, "Mais baratos", "Cheapest", "Más baratos"),
          icon: <ArrowUpNarrowWide size={14} aria-hidden />,
        },
        {
          value: "dear",
          label: tri(lang, "Mais raros", "Rarest", "Más raros"),
          icon: <ArrowDownWideNarrow size={14} aria-hidden />,
        },
        {
          value: "name",
          label: uiText(lang).name,
          icon: <Type size={14} aria-hidden />,
        },
      ]}
      className="w-full"
    />
  );
  return (
    <section
      aria-labelledby="shop-browse"
      className="grid min-w-0 gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8"
    >
      <h2 id="shop-browse" className="sr-only">
        {tri(lang, "Todos os itens", "All items", "Todos los artículos")}
      </h2>
      <aside
        className="hidden min-w-0 lg:block"
        aria-label={tri(lang, "Filtros", "Filters", "Filtros")}
      >
        <div className="sticky top-20 grid gap-5" data-shop-sidebar>
          {sortField}
          {filterFields}
          {active > 0 && (
            <button
              type="button"
              onClick={() => setFilters(NO_FILTERS)}
              className={buttonClass({
                tone: "quiet",
                size: "md",
                className: "justify-self-start",
              })}
              data-shop-clear
              data-ui
            >
              <X size={15} aria-hidden />
              {tri(lang, "Limpar filtros", "Clear filters", "Borrar filtros")}
            </button>
          )}
        </div>
      </aside>
      <div className="grid min-w-0 content-start gap-8">
        <div className="flex items-center gap-2 lg:hidden">
          <Dialog.Root>
            <Dialog.Trigger
              className={buttonClass({ tone: "neutral", size: "md" })}
              data-shop-filters
              data-ui
            >
              <SlidersHorizontal size={15} aria-hidden />
              {tri(lang, "Filtros", "Filters", "Filtros")}
              {active > 0 && (
                <span className={tabCountClass({ count: active })}>
                  {active}
                </span>
              )}
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className={dialogBackdropClass()} />
              <Dialog.Content
                className={dialogPopupClass({ size: "sm" })}
                data-shop-filter-sheet
              >
                <div className={dialogHeaderClass}>
                  <Dialog.Title className={dialogTitleClass}>
                    {tri(lang, "Filtros", "Filters", "Filtros")}
                  </Dialog.Title>
                  <Dialog.Close
                    data-ui
                    className={dialogCloseClass}
                    aria-label={uiText(lang).close}
                  >
                    <X size={18} aria-hidden />
                  </Dialog.Close>
                </div>
                {filterFields}
                <div className={dialogFooterClass}>
                  {active > 0 && (
                    <button
                      type="button"
                      onClick={() => setFilters(NO_FILTERS)}
                      className={dialogActionClass({ tone: "quiet" })}
                      data-ui
                    >
                      {tri(lang, "Limpar", "Clear", "Borrar")}
                    </button>
                  )}
                  <Dialog.Close
                    data-ui
                    className={dialogActionClass({ tone: "primary" })}
                  >
                    {tri(
                      lang,
                      `Ver ${shown.length} ${shown.length === 1 ? "item" : "itens"}`,
                      `Show ${shown.length} ${shown.length === 1 ? "item" : "items"}`,
                      `Ver ${shown.length} ${shown.length === 1 ? "artículo" : "artículos"}`,
                    )}
                  </Dialog.Close>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <div className="min-w-0 flex-1">{sortField}</div>
        </div>
        {shown.length === 0 ? (
          <EmptyState
            variant="inline"
            title={tri(
              lang,
              "Nenhum item com esses filtros.",
              "No item matches these filters.",
              "Ningún artículo con esos filtros.",
            )}
            lead={
              filters.buyable
                ? tri(
                    lang,
                    "Nada pode ser comprado agora: veja o motivo em cada item.",
                    "Nothing can be bought right now: each item says why.",
                    "Nada se puede comprar ahora: cada artículo dice por qué.",
                  )
                : undefined
            }
            action={
              <button
                type="button"
                onClick={() => setFilters(NO_FILTERS)}
                className={buttonClass({ tone: "neutral", size: "md" })}
                data-ui
              >
                {tri(lang, "Limpar filtros", "Clear filters", "Borrar filtros")}
              </button>
            }
          />
        ) : (
          groups.map((group) => {
            const items = shown.filter((item) => item.kind === group.type);
            if (items.length === 0) return null;
            return (
              <section
                key={group.type}
                aria-labelledby={`shop-group-${group.type}`}
                className="grid min-w-0 gap-3.5"
                data-shop-group={group.type}
              >
                <div className="grid gap-1">
                  <h3
                    id={`shop-group-${group.type}`}
                    className="m-0 flex items-center gap-2 text-18 font-[650] tracking-[-0.02em] text-fg"
                  >
                    {group.type === "frame" ? (
                      <CircleUserRound size={18} aria-hidden />
                    ) : (
                      <Flame size={18} aria-hidden />
                    )}
                    {group.title}
                    <span className={tabCountClass({ count: items.length })}>
                      {items.length}
                    </span>
                  </h3>
                  <p className="m-0 max-w-[72ch] text-13 leading-5 text-pretty text-dim">
                    {group.lead}
                  </p>
                </div>
                <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:gap-4 md:grid-cols-3 2xl:grid-cols-4">
                  {items.map((item) => (
                    <ItemCard
                      key={item.slug}
                      lang={lang}
                      item={item}
                      balance={shop.balance}
                      wearer={shop.wearer}
                      equipped={shop.equipped_frame === item.slug}
                      onOpen={() => onOpen(item.slug)}
                    />
                  ))}
                </ul>
              </section>
            );
          })
        )}
        <div className="border-t border-line pt-4">{aside}</div>
      </div>
    </section>
  );
}

/** A filter's heading in the column and in the sheet. */
function FieldGroup({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className="grid gap-1.5">
      <span className={cn(eyebrowClass, "m-0")}>{label}</span>
      <div className="grid">{children}</div>
    </div>
  );
}

/** One choice of a filter: a box, a picture or a dot, its name and count. */
function Choice({
  checked,
  onChange,
  icon,
  label,
  count,
  data,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  icon?: ReactNode;
  label: string;
  count: number;
  data: Record<string, string>;
}) {
  return (
    <label className="-mx-2 flex min-h-9 cursor-pointer items-center gap-2.5 rounded-8 px-2 text-13 text-fg transition-[background-color] duration-(--motion-quick) ease-(--ease-out) hover:bg-hover pointer-coarse:min-h-11">
      <Checkbox
        checked={checked}
        onCheckedChange={(next) => onChange(next === true)}
        {...data}
      />
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span className="flex-none text-12 text-muted tabular-nums">{count}</span>
    </label>
  );
}

function toggle<T>(list: T[], value: T, on: boolean) {
  return on ? [...list, value] : list.filter((one) => one !== value);
}

function FilterFields({
  lang,
  items,
  filters,
  setFilters,
  signedIn,
}: {
  lang: UiLang;
  items: ShopItem[];
  filters: Filters;
  setFilters: (update: (current: Filters) => Filters) => void;
  signedIn: boolean;
}) {
  const tiers = TIER_ORDER.filter((tier) =>
    items.some((item) => isFrame(item.slug) && FRAME_TIER[item.slug] === tier),
  );
  const minerals = MINERAL_ORDER.filter((mineral) =>
    items.some((item) => item.mineral === mineral),
  );
  return (
    <div className="grid gap-5">
      <FieldGroup label={tri(lang, "Tipo", "Type", "Tipo")}>
        {(["frame", "consumable"] as const).map((type) => (
          <Choice
            key={type}
            checked={filters.types.includes(type)}
            onChange={(on) =>
              setFilters((current) => ({
                ...current,
                types: toggle(current.types, type, on),
              }))
            }
            icon={
              type === "frame" ? (
                <CircleUserRound size={15} aria-hidden className="text-muted" />
              ) : (
                <Flame size={15} aria-hidden className="text-muted" />
              )
            }
            label={
              type === "frame"
                ? tri(
                    lang,
                    "Molduras de avatar",
                    "Avatar frames",
                    "Marcos de avatar",
                  )
                : tri(
                    lang,
                    "Itens de sequência",
                    "Streak items",
                    "Artículos de racha",
                  )
            }
            count={items.filter((item) => item.kind === type).length}
            data={{ "data-shop-type": type }}
          />
        ))}
      </FieldGroup>
      <FieldGroup label={tri(lang, "Raridade", "Rarity", "Rareza")}>
        {tiers.map((tier) => (
          <Choice
            key={tier}
            checked={filters.tiers.includes(tier)}
            onChange={(on) =>
              setFilters((current) => ({
                ...current,
                tiers: toggle(current.tiers, tier, on),
              }))
            }
            label={say(lang, TIER_TEXT[tier])}
            count={
              items.filter(
                (item) => isFrame(item.slug) && FRAME_TIER[item.slug] === tier,
              ).length
            }
            data={{ "data-shop-tier": tier }}
          />
        ))}
      </FieldGroup>
      <FieldGroup label={tri(lang, "Minério", "Mineral", "Mineral")}>
        {minerals.map((mineral) => (
          <Choice
            key={mineral}
            checked={filters.minerals.includes(mineral)}
            onChange={(on) =>
              setFilters((current) => ({
                ...current,
                minerals: toggle(current.minerals, mineral, on),
              }))
            }
            icon={
              <MineralArt mineral={mineral} pixels={32} className="size-4.5" />
            }
            label={mineralName(mineral, lang)}
            count={items.filter((item) => item.mineral === mineral).length}
            data={{ "data-shop-mineral": mineral }}
          />
        ))}
      </FieldGroup>
      {signedIn && (
        <label className="flex min-h-9 cursor-pointer items-center justify-between gap-3 text-13 text-fg">
          {tri(
            lang,
            "Posso comprar agora",
            "I can buy now",
            "Puedo comprar ahora",
          )}
          <Switch
            checked={filters.buyable}
            onCheckedChange={(buyable) =>
              setFilters((current) => ({ ...current, buyable }))
            }
            data-shop-buyable
          />
        </label>
      )}
    </div>
  );
}

/**
 * One item as a tile: its picture large on its own light, what it is, its
 * name and price, and the gift beside the price. The whole tile opens the
 * item's details.
 */
function ItemCard({
  lang,
  item,
  balance,
  wearer,
  equipped,
  onOpen,
}: {
  lang: UiLang;
  item: ShopItem;
  balance: ShopAnswer["balance"];
  /** The reader, whom a frame is drawn around. */
  wearer: AvatarPerson | null;
  /** Whether the reader wears this frame. */
  equipped: boolean;
  onOpen: () => void;
}) {
  const tint = shopTint(item.slug);
  const signedOut = item.reason === "authentication_required";
  const frame = isFrame(item.slug) ? item.slug : null;
  const owned = frame !== null && item.held > 0;
  const own =
    item.reason &&
    !TRUST_REASONS.has(item.reason) &&
    !signedOut &&
    item.reason !== "already_owned";
  return (
    <li className="min-w-0" data-shop-item={item.slug}>
      <div
        className={cn(
          "group relative flex h-full flex-col overflow-hidden rounded-16 border border-line bg-panel transition-[border-color,translate,box-shadow] duration-(--motion-quick) ease-(--ease-out) hover:border-line-strong hover:shadow-[0_12px_32px_var(--shadow-modal)] motion-safe:hover:-translate-y-0.5",
          equipped && "border-brand/50",
          frame && "group/avatar",
        )}
      >
        <button
          type="button"
          onClick={onOpen}
          data-shop-card={item.slug}
          className="flex flex-1 cursor-pointer flex-col text-left outline-none after:absolute after:inset-0 after:rounded-16 focus-visible:after:outline-solid focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-bright"
          data-ui
        >
          <span
            className="relative grid aspect-[5/4] w-full place-items-center overflow-hidden"
            style={{
              background: `radial-gradient(80% 90% at 50% 40%, ${tint.glow}66, transparent 72%), ${tint.tile}`,
            }}
          >
            {frame ? (
              <ShopArt
                item={frame}
                size={150}
                tile={false}
                wearer={wearer}
                motion="hover"
                className="size-[72%] max-h-[88%]"
              />
            ) : (
              <ShopArt
                item={item.slug}
                size={112}
                tile={false}
                className="size-[52%] max-h-[70%]"
              />
            )}
            {frame && (
              <TierPill
                lang={lang}
                frame={frame}
                mineral={item.mineral}
                className="absolute top-2.5 left-2.5 bg-panel/85 sm:top-3 sm:left-3"
              />
            )}
            {frame && (equipped || owned) && (
              <span
                className={statusPillClass({
                  tone: equipped ? "brand" : "success",
                  className:
                    "absolute top-2.5 right-2.5 bg-panel/85 sm:top-3 sm:right-3",
                })}
                data-frame-owned={equipped ? "equipped" : "owned"}
              >
                <Check size={11} aria-hidden />
                {equipped
                  ? tri(lang, "Equipada", "Wearing", "Equipado")
                  : tri(lang, "Sua", "Yours", "Tuyo")}
              </span>
            )}
            {!frame && item.hold_max !== null && !signedOut && (
              <span
                className={statusPillClass({
                  tone: item.held > 0 ? "success" : undefined,
                  className:
                    "absolute top-2.5 right-2.5 bg-panel/85 sm:top-3 sm:right-3",
                })}
                data-shop-held={item.held}
              >
                {tri(
                  lang,
                  `${item.held} de ${item.hold_max}`,
                  `${item.held} of ${item.hold_max}`,
                  `${item.held} de ${item.hold_max}`,
                )}
              </span>
            )}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1 p-3 sm:p-4">
            <span className="truncate text-11 font-semibold text-muted sm:text-12">
              {itemTypeText(lang, item)}
            </span>
            <span className="line-clamp-2 text-14 leading-5 font-semibold text-pretty text-fg sm:text-15">
              {say(lang, SHOP_TEXT[item.slug].name)}
            </span>
            {own && (
              <span
                className="line-clamp-2 text-12 text-warning"
                data-shop-reason={item.reason}
              >
                {shopReasonText(lang, item.reason as string)}
              </span>
            )}
            <span className="mt-auto flex min-h-8 items-center pt-1.5 pe-10 pointer-coarse:min-h-10 pointer-coarse:pe-12">
              <PriceTag lang={lang} mineral={item.mineral} price={item.price} />
            </span>
          </span>
        </button>
        {!signedOut && (
          <span className="absolute right-3 bottom-3 z-10 sm:right-4 sm:bottom-4">
            <PurchaseDialog
              lang={lang}
              item={item}
              balance={balance}
              wearer={wearer}
              mode="gift"
              compact
              disabled={!canGift(item)}
            />
          </span>
        )}
      </div>
    </li>
  );
}
