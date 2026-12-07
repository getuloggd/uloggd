"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  CircleUserRound,
  Gift,
  Package,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Store,
  Wrench,
  X,
} from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
  dialogActionClass,
} from "@/components/ui/dialog-skin";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import { Switch } from "@/components/ui/switch";
import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import { Toggle } from "@/components/ui/toggle";
import { EmptyState } from "@/components/shared/empty-state";
import { FilterSelect } from "@/components/shared/filter-select";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { Avatar, type AvatarPerson } from "@/components/shared/avatar";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import { mineralName, type MineralKind } from "@/features/wallet/minerals";
import { findMission } from "@/features/missions/mission-catalogue";
import { untilText } from "@/features/missions/components/mission-reset";
import {
  say,
  SHOP_TEXT,
  shopReasonText,
  TRUST_REASONS,
} from "@/features/shop/shop-catalogue";
import {
  isFrame,
  type FrameSlug,
  type ShopAnswer,
  type ShopInventoryAnswer,
  type ShopItem,
  type ShopItemSlug,
} from "@/features/shop/shop-types";
import { ShopArt, shopTint } from "./shop-art";
import { PurchaseDialog } from "./purchase-dialog";
import { EquipFrameButton, TierPill } from "./frame-parts";
import { cardClass, PriceTag, SignInPrompt } from "./shop-parts";

type Category = "all" | "frames" | "missions" | "gifts";
type BrowseSort = "new" | "price" | "name";

/** Minerals from the commonest to the rarest, as the wallet orders them. */
const MINERAL_ORDER: MineralKind[] = [
  "COPPER",
  "IRON",
  "GOLD",
  "EMERALD",
  "DIAMOND",
  "RUBY",
];

function inCategory(item: ShopItem, category: Category) {
  if (category === "gifts") return item.giftable;
  if (category === "frames") return item.kind === "frame";
  if (category === "missions") return item.kind === "consumable";
  return true;
}

/** The last São Paulo day a seasonal item is sold: the moment before its end. */
function lastDay(lang: UiLang, soldUntil: string) {
  return localDate(Date.parse(soldUntil) - 1, lang, "dayMonth");
}

/** How often it can be had, in a few words. */
function capText(lang: UiLang, item: ShopItem) {
  if (item.kind === "frame") {
    if (item.held > 0)
      return tri(
        lang,
        "Na sua coleção · troque em Configurações, Perfil",
        "In your collection · switch it in Settings, Profile",
        "En tu colección · cámbialo en Ajustes, Perfil",
      );
    if (item.sold_until) {
      const day = lastDay(lang, item.sold_until);
      return tri(
        lang,
        `À venda até ${day} · depois, só quem pegou`,
        `On sale until ${day} · then only those who got it`,
        `A la venta hasta el ${day} · después, solo quien lo consiguió`,
      );
    }
    return tri(
      lang,
      "Compra única, sua para sempre",
      "Bought once, yours for good",
      "Compra única, tuyo para siempre",
    );
  }
  if (item.slug === "streak-protection")
    return tri(
      lang,
      `${item.held} de ${item.hold_max ?? 1} guardada · uma comprada por semana cobre um dia`,
      `${item.held} of ${item.hold_max ?? 1} held · one bought cover a week`,
      `${item.held} de ${item.hold_max ?? 1} guardada · una comprada por semana cubre un día`,
    );
  if (item.slug === "mission-reroll")
    return tri(lang, "Uma por dia", "One a day", "Una por día");
  return tri(
    lang,
    "Uma a cada 30 dias, até 48 horas depois da quebra",
    "Once every 30 days, within 48 hours of the break",
    "Una cada 30 días, hasta 48 horas después de la ruptura",
  );
}

/**
 * The shop, laid out as a storefront: the reader's minerals, the week's
 * featured item, shelves by what the items are for, and every item to
 * browse with filters. A card opens the item's details, with its full
 * rules, a preview of what it does and the ways to get it. Buying and
 * giving go through a dialog that says exactly what will be spent, then
 * read the page again, so what is drawn is what the database counted.
 */
export function ShopView({
  lang,
  shop,
  summary,
  signedIn,
}: {
  lang: UiLang;
  shop: ShopAnswer;
  /** What the reader holds; null for a visitor or when it could not be read. */
  summary: ShopInventoryAnswer["summary"] | null;
  signedIn: boolean;
}) {
  const [open, setOpenState] = useState(false);
  const [slug, setSlug] = useState<ShopItemSlug>(shop.featured.item);
  const setOpen = (next: ShopItemSlug) => {
    setSlug(next);
    setOpenState(true);
  };
  const trust = shop.items.find(
    (item) => item.reason && TRUST_REASONS.has(item.reason),
  );
  const featured = shop.items.find((item) => item.slug === shop.featured.item);
  const consumables = shop.items.filter((item) => item.kind === "consumable");
  const frames = shop.items.filter((item) => item.kind === "frame");
  // The last item opened stays drawn while its dialog closes.
  const opened = shop.items.find((item) => item.slug === slug) ?? shop.items[0];
  return (
    <div className="grid min-w-0 gap-8 sm:gap-10">
      {!signedIn && <SignInPrompt lang={lang} />}
      {featured && (
        <Featured
          lang={lang}
          item={featured}
          endsAt={shop.featured.ends_at}
          onOpen={() => setOpen(featured.slug)}
        />
      )}
      {signedIn && summary && <Holding lang={lang} summary={summary} />}
      <div className="grid gap-2">
        <p className="m-0 flex items-start gap-2 text-12 leading-5 text-pretty text-muted">
          <ShieldCheck size={14} aria-hidden className="mt-0.5 flex-none" />
          {tri(
            lang,
            "Compram as contas que podem enviar minérios: e-mail confirmado e pelo menos 7 dias de conta. Nada aqui rende minérios, e nada que era grátis passou a ser pago.",
            "Accounts that may send minerals can buy: a confirmed email and an account at least 7 days old. Nothing here earns minerals, and nothing that was free is now paid.",
            "Compran las cuentas que pueden enviar minerales: correo confirmado y al menos 7 días de cuenta. Nada aquí da minerales, y nada que era gratis pasó a ser pago.",
          )}
        </p>
        {trust?.reason && (
          <p
            role="status"
            className="m-0 rounded-10 border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-13 text-fg"
          >
            {shopReasonText(lang, trust.reason)}
            {trust.available_at && (
              <>
                {" "}
                <time dateTime={trust.available_at} suppressHydrationWarning>
                  ({localDate(trust.available_at, lang, "dayMonthTime")})
                </time>
              </>
            )}
          </p>
        )}
      </div>
      {frames.length > 0 && (
        <Shelf
          id="shop-shelf-frames"
          wide
          icon={<CircleUserRound size={17} aria-hidden />}
          title={tri(
            lang,
            "Molduras de avatar",
            "Avatar frames",
            "Marcos de avatar",
          )}
          lead={tri(
            lang,
            "Em volta do seu avatar no perfil, nos comentários e nas notificações. Compra única, troca grátis em Configurações, Perfil.",
            "Around your avatar on your profile, in comments and in notifications. Bought once, switched for free in Settings, Profile.",
            "Alrededor de tu avatar en el perfil, los comentarios y las notificaciones. Compra única, cambio gratis en Ajustes, Perfil.",
          )}
        >
          {frames.map((item) => (
            <ItemCard
              key={item.slug}
              lang={lang}
              item={item}
              shelf="frames"
              wearer={shop.wearer}
              equipped={shop.equipped_frame === item.slug}
              onOpen={() => setOpen(item.slug)}
            />
          ))}
        </Shelf>
      )}
      <Shelf
        id="shop-shelf-missions"
        icon={<Sparkles size={17} aria-hidden />}
        title={tri(
          lang,
          "Para a sua sequência",
          "For your streak",
          "Para tu racha",
        )}
        lead={tri(
          lang,
          "Proteja, conserte ou troque: tudo em Missões.",
          "Protect, repair or swap: all of it in Missions.",
          "Protege, repara o cambia: todo en Misiones.",
        )}
      >
        {consumables.map((item) => (
          <ItemCard
            key={item.slug}
            lang={lang}
            item={item}
            shelf="missions"
            onOpen={() => setOpen(item.slug)}
          />
        ))}
      </Shelf>
      {consumables.some((item) => item.giftable) && (
        <Shelf
          id="shop-shelf-gifts"
          icon={<Gift size={17} aria-hidden />}
          title={tri(lang, "Presentes", "Gifts", "Regalos")}
          lead={tri(
            lang,
            "Para alguém que segue você de volta. A pessoa recebe um aviso. As molduras também podem ser presente.",
            "For somebody who follows you back. They get a notice. Frames can be gifts too.",
            "Para alguien que te sigue de vuelta. Recibe un aviso. Los marcos también pueden ser regalo.",
          )}
        >
          {consumables
            .filter((item) => item.giftable)
            .map((item) => (
              <ItemCard
                key={item.slug}
                lang={lang}
                item={item}
                shelf="gifts"
                onOpen={() => setOpen(item.slug)}
              />
            ))}
        </Shelf>
      )}
      <Browse lang={lang} shop={shop} onOpen={setOpen} />
      {opened && (
        <Dialog.Root open={open} onOpenChange={setOpenState}>
          <Dialog.Portal>
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content
              className={dialogPopupClass({ size: "lg" })}
              data-shop-details={opened.slug}
            >
              <ItemDetails
                lang={lang}
                item={opened}
                balance={shop.balance}
                wearer={shop.wearer}
                equipped={shop.equipped_frame === opened.slug}
              />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </div>
  );
}

/** Days, or hours and minutes in the last day, to a moment; after mount. */
function Countdown({ lang, endsAt }: { lang: UiLang; endsAt: string }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(Date.parse(endsAt) - Date.now());
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [endsAt]);
  if (left === null || left <= 0) return <span className="min-h-5" />;
  const days = Math.floor(left / 86_400_000);
  const when =
    days >= 1
      ? tri(
          lang,
          days === 1 ? "1 dia" : `${days} dias`,
          days === 1 ? "1 day" : `${days} days`,
          days === 1 ? "1 día" : `${days} días`,
        )
      : untilText(left);
  return (
    <span
      className="min-h-5 text-12 text-muted tabular-nums"
      data-shop-countdown
    >
      {tri(
        lang,
        `Novo destaque em ${when}`,
        `New feature in ${when}`,
        `Nuevo destacado en ${when}`,
      )}
    </span>
  );
}

function Featured({
  lang,
  item,
  endsAt,
  onOpen,
}: {
  lang: UiLang;
  item: ShopItem;
  endsAt: string;
  onOpen: () => void;
}) {
  const tint = shopTint(item.slug);
  return (
    <section
      aria-labelledby="shop-featured"
      data-shop-featured={item.slug}
      className={cn(cardClass, "relative isolate overflow-hidden")}
    >
      <span
        aria-hidden
        className="absolute inset-0 -z-10 opacity-35"
        style={{
          background: `radial-gradient(90% 140% at 85% 30%, ${tint.glow}, transparent 62%)`,
        }}
      />
      <div className="grid items-center gap-5 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8 sm:p-8">
        <div className="order-2 grid min-w-0 gap-3 sm:order-1">
          <p className={cn(eyebrowClass, "m-0 flex items-center gap-1.5")}>
            <Sparkles size={13} aria-hidden />
            {tri(
              lang,
              "Destaque da semana",
              "Featured this week",
              "Destacado de la semana",
            )}
          </p>
          <h2
            id="shop-featured"
            className="m-0 text-24 leading-tight font-semibold text-balance text-fg sm:text-32"
          >
            {say(lang, SHOP_TEXT[item.slug].name)}
          </h2>
          <p className="m-0 max-w-[56ch] text-14 leading-6 text-pretty text-dim">
            {say(lang, SHOP_TEXT[item.slug].blurb)}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <PriceTag
              lang={lang}
              mineral={item.mineral}
              price={item.price}
              className="text-15"
            />
            <button
              type="button"
              onClick={onOpen}
              className={buttonClass({ tone: "primary", size: "md" })}
              data-shop-featured-open
              data-ui
            >
              {tri(lang, "Ver detalhes", "See details", "Ver detalles")}
              <ArrowRight size={15} aria-hidden />
            </button>
          </div>
          <Countdown lang={lang} endsAt={endsAt} />
        </div>
        <div className="order-1 grid place-items-center sm:order-2">
          <ShopArt item={item.slug} size={168} className="size-28 sm:size-42" />
        </div>
      </div>
    </section>
  );
}

/** What the reader holds, in a line, and the way to the inventory. */
function Holding({
  lang,
  summary,
}: {
  lang: UiLang;
  summary: ShopInventoryAnswer["summary"];
}) {
  const { earned, bought } = summary.protections;
  return (
    <section
      aria-labelledby="shop-holding"
      data-shop-holding
      className={cn(
        cardClass,
        "flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between",
      )}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 id="shop-holding" className={cn(eyebrowClass, "m-0")}>
          {tri(lang, "Você tem", "You have", "Tienes")}
        </h2>
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-13 text-fg">
          <li className="inline-flex items-center gap-1.5">
            <Snowflake size={14} aria-hidden className="text-brand-bright" />
            {tri(
              lang,
              `${bought.held} de ${bought.max} proteção comprada`,
              `${bought.held} of ${bought.max} bought protection`,
              `${bought.held} de ${bought.max} protección comprada`,
            )}
          </li>
          <li className="inline-flex items-center gap-1.5">
            <ShieldCheck size={14} aria-hidden className="text-success" />
            {tri(
              lang,
              `${earned.held} de ${earned.max} ganhas`,
              `${earned.held} of ${earned.max} earned`,
              `${earned.held} de ${earned.max} ganadas`,
            )}
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Shuffle size={14} aria-hidden className="text-muted" />
            {summary.reroll_used_today
              ? tri(
                  lang,
                  "Troca de hoje usada",
                  "Today's swap used",
                  "Cambio de hoy usado",
                )
              : tri(
                  lang,
                  "Troca de hoje livre",
                  "Today's swap free",
                  "Cambio de hoy libre",
                )}
          </li>
        </ul>
      </div>
      <Link
        href={`/${lang}/shop/inventory`}
        className={buttonClass({ tone: "neutral", size: "md" })}
        data-shop-inventory-link
        data-ui
      >
        <Package size={15} aria-hidden />
        {tri(lang, "Meu inventário", "My inventory", "Mi inventario")}
      </Link>
    </section>
  );
}

/**
 * A row of cards: across the page from 621px, and scrolled sideways on a
 * phone, each card most of the screen wide so the next one shows.
 */
function Shelf({
  id,
  icon,
  title,
  lead,
  wide = false,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  lead: string;
  /** Four across on a wide screen, for the frames' smaller cards. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="grid min-w-0 gap-3">
      <div className="grid gap-1">
        <h2 id={id} className={sectionTitleClass}>
          {icon}
          {title}
        </h2>
        <p className="m-0 text-13 text-dim">{lead}</p>
      </div>
      <ul
        className={cn(
          "-mx-3 m-0 flex snap-x snap-mandatory list-none gap-3 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:snap-none sm:grid-cols-2 sm:overflow-visible sm:px-0 xl:grid-cols-3 [&::-webkit-scrollbar]:hidden",
          wide && "lg:grid-cols-3 xl:grid-cols-4",
        )}
      >
        {children}
      </ul>
    </section>
  );
}

function ItemCard({
  lang,
  item,
  shelf,
  wearer = null,
  equipped = false,
  onOpen,
}: {
  lang: UiLang;
  item: ShopItem;
  shelf: "frames" | "missions" | "gifts" | "all";
  /** The reader, whom a frame is drawn around. */
  wearer?: AvatarPerson | null;
  /** Whether the reader wears this frame. */
  equipped?: boolean;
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
  const gift = shelf === "gifts";
  return (
    <li
      className={
        shelf === "all"
          ? "min-w-0"
          : "w-[78%] max-w-80 flex-none snap-start sm:w-auto sm:max-w-none"
      }
      data-shop-item={shelf === "all" ? item.slug : undefined}
    >
      <button
        type="button"
        onClick={onOpen}
        data-shop-card={item.slug}
        data-shelf={shelf}
        className={cn(
          cardClass,
          "group flex h-full w-full cursor-pointer flex-col overflow-hidden p-0 text-left transition-[border-color,translate] duration-(--motion-quick) ease-(--ease-out) hover:border-line-strong focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright motion-safe:hover:-translate-y-0.5",
          // A frame moves while the pointer is on its card.
          frame && "group/avatar",
          equipped && "border-brand/50",
        )}
        data-ui
      >
        <span
          className="relative grid h-36 place-items-center sm:h-40"
          style={{
            background: `radial-gradient(85% 95% at 50% 35%, ${tint.glow}55, transparent 70%), ${tint.tile}`,
          }}
        >
          {frame ? (
            <ShopArt
              item={frame}
              size={136}
              tile={false}
              wearer={wearer}
              motion="hover"
            />
          ) : (
            <ShopArt item={item.slug} size={112} tile={false} />
          )}
          {frame && (
            <TierPill
              lang={lang}
              frame={frame}
              mineral={item.mineral}
              className="absolute top-3 left-3 bg-panel/80"
            />
          )}
          {frame && (equipped || owned) && (
            <span
              className={statusPillClass({
                tone: equipped ? "brand" : "success",
                className: "absolute top-3 right-3 bg-panel/85",
              })}
              data-frame-owned={equipped ? "equipped" : "owned"}
            >
              <Check size={11} aria-hidden />
              {equipped
                ? tri(lang, "Equipada", "Wearing", "Equipado")
                : tri(lang, "Sua", "Yours", "Tuyo")}
            </span>
          )}
          {gift && (
            <span
              className={statusPillClass({
                className: "absolute top-3 left-3",
              })}
            >
              <Gift size={12} aria-hidden />
              {tri(lang, "Presente", "Gift", "Regalo")}
            </span>
          )}
          {item.hold_max !== null && !signedOut && !gift && !frame && (
            <span
              className={statusPillClass({
                tone: item.held > 0 ? "success" : undefined,
                className: "absolute top-3 right-3",
              })}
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
        <span className="flex min-w-0 flex-1 flex-col gap-1.5 p-4">
          <span className="flex min-w-0 items-start justify-between gap-3">
            <span className="text-15 font-semibold text-pretty text-fg">
              {say(lang, SHOP_TEXT[item.slug].name)}
            </span>
            <PriceTag
              lang={lang}
              mineral={item.mineral}
              price={item.price}
              className="flex-none"
            />
          </span>
          <span className="line-clamp-2 text-13 leading-5 text-dim">
            {say(lang, SHOP_TEXT[item.slug].blurb)}
          </span>
          <span className="mt-auto pt-1 text-12 text-muted">
            {gift
              ? tri(
                  lang,
                  "Até 3 presentes a cada 24 horas",
                  "Up to 3 gifts every 24 hours",
                  "Hasta 3 regalos cada 24 horas",
                )
              : capText(lang, item)}
          </span>
          {own && !gift && (
            <span
              className="text-12 text-warning"
              data-shop-reason={item.reason}
            >
              {shopReasonText(lang, item.reason as string)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** Every item, with the category, the order and the filters. */
function Browse({
  lang,
  shop,
  onOpen,
}: {
  lang: UiLang;
  shop: ShopAnswer;
  onOpen: (slug: ShopItemSlug) => void;
}) {
  const [category, setCategory] = useState<Category>("all");
  const [sort, setSort] = useState<BrowseSort>("new");
  const [minerals, setMinerals] = useState<MineralKind[]>([]);
  const [buyable, setBuyable] = useState(false);
  const offered = MINERAL_ORDER.filter((mineral) =>
    shop.items.some((item) => item.mineral === mineral),
  );
  const shown = useMemo(() => {
    const list = shop.items.filter(
      (item) =>
        inCategory(item, category) &&
        (minerals.length === 0 || minerals.includes(item.mineral)) &&
        (!buyable || item.reason === null),
    );
    const position = (item: ShopItem) => shop.items.indexOf(item);
    return list.slice().sort((a, b) => {
      if (sort === "name")
        return say(lang, SHOP_TEXT[a.slug].name).localeCompare(
          say(lang, SHOP_TEXT[b.slug].name),
          lang,
        );
      if (sort === "price")
        return (
          MINERAL_ORDER.indexOf(a.mineral) - MINERAL_ORDER.indexOf(b.mineral) ||
          a.price - b.price
        );
      return position(b) - position(a);
    });
  }, [shop.items, category, minerals, buyable, sort, lang]);
  const counts: Record<Category, number> = {
    all: shop.items.length,
    frames: shop.items.filter((item) => inCategory(item, "frames")).length,
    missions: shop.items.filter((item) => inCategory(item, "missions")).length,
    gifts: shop.items.filter((item) => item.giftable).length,
  };
  const labels: Record<Category, string> = {
    all: uiText(lang).all,
    frames: tri(lang, "Molduras", "Frames", "Marcos"),
    missions: tri(lang, "Missões", "Missions", "Misiones"),
    gifts: tri(lang, "Presentes", "Gifts", "Regalos"),
  };
  const sortField = (
    <FilterSelect
      label={tri(lang, "Ordem", "Order", "Orden")}
      value={sort}
      onChange={(value) => setSort(value as BrowseSort)}
      options={[
        {
          value: "new",
          label: tri(lang, "Novidades", "Newest", "Novedades"),
          icon: <Sparkles size={14} aria-hidden />,
        },
        {
          value: "price",
          label: tri(lang, "Preço", "Price", "Precio"),
          icon: <Store size={14} aria-hidden />,
        },
        {
          value: "name",
          label: uiText(lang).name,
          icon: <Package size={14} aria-hidden />,
        },
      ]}
    />
  );
  const mineralField = (
    <div
      role="group"
      aria-label={tri(lang, "Minério", "Mineral", "Mineral")}
      className="flex flex-wrap gap-2"
    >
      {offered.map((mineral) => (
        <Toggle
          key={mineral}
          pressed={minerals.includes(mineral)}
          onPressedChange={(pressed) =>
            setMinerals((current) =>
              pressed
                ? [...current, mineral]
                : current.filter((one) => one !== mineral),
            )
          }
          className="inline-flex min-h-9 items-center gap-1.5 px-2.5 text-12 font-semibold"
          data-shop-mineral={mineral}
        >
          <MineralArt
            mineral={mineral}
            halo={false}
            pixels={32}
            className="size-4.5"
          />
          {mineralName(mineral, lang)}
        </Toggle>
      ))}
    </div>
  );
  const buyableField = (
    <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-13 text-fg">
      <Switch
        checked={buyable}
        onCheckedChange={setBuyable}
        data-shop-buyable
        aria-label={tri(
          lang,
          "Posso comprar agora",
          "I can buy now",
          "Puedo comprar ahora",
        )}
      />
      {tri(lang, "Posso comprar agora", "I can buy now", "Puedo comprar ahora")}
    </label>
  );
  const filtered = minerals.length > 0 || buyable;
  return (
    <section aria-labelledby="shop-browse" className="grid min-w-0 gap-3">
      <h2 id="shop-browse" className={sectionTitleClass}>
        <Store size={17} aria-hidden />
        {tri(lang, "Todos os itens", "All items", "Todos los artículos")}
      </h2>
      <nav
        className={tabBarClass({ className: "gap-2" })}
        aria-label={tri(lang, "Categorias", "Categories", "Categorías")}
      >
        {(["all", "frames", "missions", "gifts"] as const).map((one) => (
          <button
            key={one}
            type="button"
            aria-pressed={category === one}
            className={tabClass()}
            onClick={() => setCategory(one)}
            data-shop-category={one}
            data-ui
          >
            {labels[one]}{" "}
            <span className={tabCountClass({ count: counts[one] })}>
              {counts[one]}
            </span>
          </button>
        ))}
      </nav>
      <div className="hidden flex-wrap items-center gap-3 sm:flex">
        {sortField}
        {mineralField}
        {buyableField}
      </div>
      <div className="flex items-center gap-2 sm:hidden">
        <Dialog.Root>
          <Dialog.Trigger
            className={buttonClass({ tone: "neutral", size: "md" })}
            data-shop-filters
            data-ui
          >
            <SlidersHorizontal size={15} aria-hidden />
            {tri(lang, "Filtros", "Filters", "Filtros")}
            {filtered && (
              <span className={tabCountClass()}>
                {minerals.length + (buyable ? 1 : 0)}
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
              <div className="grid gap-4">
                {sortField}
                {mineralField}
                {buyableField}
              </div>
              <div className={dialogFooterClass}>
                <Dialog.Close
                  data-ui
                  className={dialogActionClass({ tone: "primary" })}
                >
                  {tri(lang, "Ver itens", "Show items", "Ver artículos")}
                </Dialog.Close>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
        {sortField}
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
            buyable
              ? tri(
                  lang,
                  "Nada pode ser comprado agora: veja o motivo em cada item.",
                  "Nothing can be bought right now: each item says why.",
                  "Nada se puede comprar ahora: cada artículo dice por qué.",
                )
              : undefined
          }
        />
      ) : (
        <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((item) => (
            <ItemCard
              key={item.slug}
              lang={lang}
              item={item}
              shelf="all"
              wearer={shop.wearer}
              equipped={shop.equipped_frame === item.slug}
              onOpen={() => onOpen(item.slug)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The item in full: its rules, what it does, and the ways to get it. */
function ItemDetails({
  lang,
  item,
  balance,
  wearer,
  equipped,
}: {
  lang: UiLang;
  item: ShopItem;
  balance: ShopAnswer["balance"];
  wearer: AvatarPerson | null;
  equipped: boolean;
}) {
  const text = SHOP_TEXT[item.slug];
  const tint = shopTint(item.slug);
  const signedOut = item.reason === "authentication_required";
  const frame = isFrame(item.slug) ? item.slug : null;
  const owned = frame !== null && item.held > 0;
  return (
    <>
      <div className={dialogHeaderClass}>
        <div className="flex min-w-0 items-center gap-3">
          {!frame && (
            <span
              className="grid size-16 flex-none place-items-center rounded-12"
              style={{
                background: `radial-gradient(80% 80% at 50% 35%, ${tint.glow}66, transparent 72%), ${tint.tile}`,
              }}
            >
              <ShopArt item={item.slug} size={56} tile={false} />
            </span>
          )}
          <div className="min-w-0">
            <Dialog.Title className={dialogTitleClass}>
              {say(lang, text.name)}
            </Dialog.Title>
            <Dialog.Description className={dialogDescriptionClass}>
              {say(lang, text.blurb)}
            </Dialog.Description>
          </div>
        </div>
        <Dialog.Close
          data-ui
          className={dialogCloseClass}
          aria-label={uiText(lang).close}
        >
          <X size={18} aria-hidden />
        </Dialog.Close>
      </div>
      {frame && (
        <div
          className="relative grid h-56 flex-none place-items-center overflow-hidden rounded-12 border border-line"
          style={{
            background: `radial-gradient(70% 90% at 50% 40%, ${tint.glow}40, transparent 70%), ${tint.tile}`,
          }}
          data-frame-stage={frame}
        >
          <ShopArt
            item={frame}
            size={176}
            tile={false}
            wearer={wearer}
            motion="ambient"
          />
          <TierPill
            lang={lang}
            frame={frame}
            mineral={item.mineral}
            className="absolute top-3 left-3 bg-panel/80"
          />
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-10 bg-inset px-3.5 py-3">
        <PriceTag lang={lang} mineral={item.mineral} price={item.price} />
        <span className="text-12 text-muted">{capText(lang, item)}</span>
      </div>
      <div className="grid gap-2">
        <h3 className={cn(eyebrowClass, "m-0")}>
          {tri(lang, "Como funciona", "How it works", "Cómo funciona")}
        </h3>
        <ul className="m-0 grid list-none gap-1.5 p-0 text-13 leading-5 text-dim">
          {text.rules.map((rule, index) => (
            <li key={index} className="flex gap-2">
              <span aria-hidden className="text-muted">
                ·
              </span>
              {say(lang, rule)}
            </li>
          ))}
        </ul>
      </div>
      <div className="grid gap-2">
        <h3 className={cn(eyebrowClass, "m-0")}>
          {tri(lang, "Na prática", "In practice", "En la práctica")}
        </h3>
        {frame ? (
          <FrameInPractice lang={lang} frame={frame} wearer={wearer} />
        ) : (
          <Preview lang={lang} item={item.slug} />
        )}
      </div>
      {item.reason && !signedOut && item.reason !== "already_owned" && (
        <p className="m-0 text-13 text-warning" data-shop-reason={item.reason}>
          {shopReasonText(lang, item.reason)}
          {item.available_at && (
            <>
              {" "}
              <time dateTime={item.available_at} suppressHydrationWarning>
                ({localDate(item.available_at, lang, "dayMonthTime")})
              </time>
            </>
          )}
        </p>
      )}
      <div className={cn(dialogFooterClass, "flex-wrap")}>
        {signedOut ? (
          <Link
            href={`/${lang}/login?next=/${lang}/shop`}
            className={buttonClass({ tone: "primary", size: "md" })}
            data-ui
          >
            {tri(
              lang,
              "Entrar para comprar",
              "Sign in to buy",
              "Entrar para comprar",
            )}
          </Link>
        ) : item.bought_in === "missions" ? (
          <Link
            href={`/${lang}/missions`}
            className={buttonClass({ tone: "primary", size: "md" })}
            data-ui
          >
            {item.slug === "streak-repair" ? (
              <Wrench size={15} aria-hidden />
            ) : (
              <Shuffle size={15} aria-hidden />
            )}
            {tri(
              lang,
              "Usar em Missões",
              "Use in Missions",
              "Usar en Misiones",
            )}
          </Link>
        ) : (
          <>
            {item.giftable && (
              <PurchaseDialog
                lang={lang}
                item={item}
                balance={balance}
                wearer={wearer}
                mode="gift"
                disabled={
                  item.reason !== null &&
                  item.reason !== "hold_limit" &&
                  item.reason !== "already_owned"
                }
              />
            )}
            {owned && frame && (
              <EquipFrameButton lang={lang} frame={frame} equipped={equipped} />
            )}
            <PurchaseDialog
              lang={lang}
              item={item}
              balance={balance}
              wearer={wearer}
              mode="self"
              disabled={item.reason !== null}
              owned={owned}
              equipped={equipped}
            />
          </>
        )}
      </div>
    </>
  );
}

/**
 * A frame where it will be seen, on the reader's own avatar: a comment and a
 * compact row (where it is drawn simplified).
 */
function FrameInPractice({
  lang,
  frame,
  wearer,
}: {
  lang: UiLang;
  frame: FrameSlug;
  wearer: AvatarPerson | null;
}) {
  const person: AvatarPerson = {
    ...(wearer ?? { username: "uloggd" }),
    avatar_frame: frame,
  };
  const name = wearer?.display_name || wearer?.username || "uloggd";
  return (
    <div
      className="grid gap-4 rounded-12 border border-line bg-inset p-4 text-13 text-fg"
      data-shop-preview={frame}
    >
      <div className="flex items-start gap-3">
        <Avatar person={person} size="md" frameMotion="still" />
        <div className="grid min-w-0 gap-0.5">
          <span className="truncate font-semibold">
            {name}
            <span className="ms-2 text-12 font-normal text-muted">
              {tri(lang, "agora", "now", "ahora")}
            </span>
          </span>
          <span className="text-dim">
            {tri(
              lang,
              "Num comentário, a moldura vem junto com você.",
              "In a comment, the frame comes along with you.",
              "En un comentario, el marco va contigo.",
            )}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3 border-t border-line pt-4">
        <Avatar person={person} size="sm" frameMotion="still" />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="text-12 text-muted">
          {tri(
            lang,
            "Numa lista, em versão simples",
            "In a list, simplified",
            "En una lista, en versión simple",
          )}
        </span>
      </div>
    </div>
  );
}

/**
 * What the item does, drawn as Missões draws it: the streak card with the
 * extra protection beside the earned ones, a swapped mission, a broken
 * week restored. An example, said to be one.
 */
function Preview({ lang, item }: { lang: UiLang; item: ShopItemSlug }) {
  const mission = (slug: string) => {
    const found = findMission(slug);
    return found ? say(lang, found.name) : slug;
  };
  const frame =
    "grid gap-3 rounded-12 border border-line bg-inset p-4 text-13 text-fg";
  if (item === "streak-protection")
    return (
      <div className={frame} data-shop-preview={item}>
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold tabular-nums">
            {tri(lang, "12 dias", "12 days", "12 días")}
          </span>
          <span className="text-12 text-muted">
            {tri(lang, "Exemplo", "Example", "Ejemplo")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[0, 1].map((index) => (
            <span
              key={index}
              className="grid size-9 place-items-center rounded-9 border border-success/30 bg-success/10 text-success"
            >
              <ShieldCheck size={17} aria-hidden />
            </span>
          ))}
          <span className="grid size-9 place-items-center rounded-9 border border-brand-bright/40 bg-brand-wash">
            <ShopArt item="streak-protection" size={28} />
          </span>
          <span className="text-12 text-dim">
            {tri(
              lang,
              "2 de 2 ganhas e 1 comprada: três dias sem missão cobertos, um por semana da comprada.",
              "2 of 2 earned and 1 bought: three days without a mission covered, the bought one once a week.",
              "2 de 2 ganadas y 1 comprada: tres días sin misión cubiertos, la comprada una vez por semana.",
            )}
          </span>
        </div>
      </div>
    );
  if (item === "mission-reroll")
    return (
      <div className={frame} data-shop-preview={item}>
        <div className="flex items-center gap-2 text-dim line-through">
          <span className="size-2 flex-none rounded-full bg-muted" />
          {mission("write-review")}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Shuffle size={14} aria-hidden className="text-brand-bright" />
            {mission("log-session")}
          </span>
          <span className={statusPillClass({})}>
            {tri(lang, "Trocada hoje", "Swapped today", "Cambiada hoy")}
          </span>
        </div>
      </div>
    );
  const week = ["done", "done", "done", "repaired", "today"] as const;
  return (
    <div className={frame} data-shop-preview={item}>
      <div className="flex items-center gap-1.5">
        {week.map((state, index) => (
          <span
            key={index}
            className={cn(
              "grid size-9 place-items-center rounded-9 border text-12 font-semibold",
              state === "done" &&
                "border-success/30 bg-success/10 text-success",
              state === "repaired" &&
                "border-warning/40 bg-warning/10 text-warning",
              state === "today" && "border-line border-dashed text-muted",
            )}
          >
            {state === "repaired" ? (
              <Wrench size={15} aria-hidden />
            ) : state === "done" ? (
              index + 1
            ) : (
              "?"
            )}
          </span>
        ))}
      </div>
      <span className="text-12 text-dim">
        {tri(
          lang,
          "Três dias feitos, um perdido: o reparo cobre o perdido e a sequência de 3 continua.",
          "Three days done, one missed: the repair covers the missed one and the streak of 3 goes on.",
          "Tres días hechos, uno perdido: la reparación cubre el perdido y la racha de 3 sigue.",
        )}
      </span>
    </div>
  );
}
