"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  CircleUserRound,
  Clock,
  ShieldCheck,
  Shuffle,
  Snowflake,
  Sparkles,
  Wrench,
} from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogPopupClass,
} from "@/components/ui/dialog-skin";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import type { AvatarPerson } from "@/components/shared/avatar";
import { untilText } from "@/features/missions/components/mission-reset";
import {
  say,
  SHOP_TEXT,
  shopReasonText,
  TRUST_REASONS,
} from "@/features/shop/shop-catalogue";
import {
  isFrame,
  type ShopAnswer,
  type ShopInventoryAnswer,
  type ShopItem,
  type ShopItemSlug,
} from "@/features/shop/shop-types";
import { ShopArt, shopTint } from "./shop-art";
import { Browse } from "./shop-browse";
import { ItemDetails } from "./item-detail";
import { TierPill } from "./frame-parts";
import { cardClass, itemTypeText, PriceTag, SignInPrompt } from "./shop-parts";

/**
 * The shop, laid out as a storefront: the week's featured item across the
 * top, what the reader holds, then every item as a tile in a grid, with
 * the order and the filters beside it. A tile opens the item in full, with
 * its rules and a preview of it on the reader's own profile; every item can
 * be bought or given. Buying and giving go through a dialog that says
 * exactly what will be spent, then read the page again, so what is drawn
 * is what the database counted.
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
  // The last item opened stays drawn while its dialog closes.
  const opened = shop.items.find((item) => item.slug === slug) ?? shop.items[0];
  return (
    <div className="grid min-w-0 gap-6 sm:gap-8">
      {!signedIn && <SignInPrompt lang={lang} />}
      {featured && (
        <Featured
          lang={lang}
          item={featured}
          wearer={shop.wearer}
          endsAt={shop.featured.ends_at}
          onOpen={() => setOpen(featured.slug)}
        />
      )}
      {signedIn && summary && (
        <Holding lang={lang} summary={summary} items={shop.items} />
      )}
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
      <Browse
        lang={lang}
        shop={shop}
        signedIn={signedIn}
        onOpen={setOpen}
        aside={
          <p className="m-0 flex items-start gap-2 text-12 leading-5 text-pretty text-muted">
            <ShieldCheck size={14} aria-hidden className="mt-0.5 flex-none" />
            {tri(
              lang,
              "Compram as contas que podem enviar minérios: e-mail confirmado e pelo menos 7 dias de conta. Presentes só para quem segue você de volta, até 3 a cada 24 horas. Nada aqui rende minérios, e nada que era grátis passou a ser pago.",
              "Accounts that may send minerals can buy: a confirmed email and an account at least 7 days old. Gifts go only to somebody who follows you back, up to 3 every 24 hours. Nothing here earns minerals, and nothing that was free is now paid.",
              "Compran las cuentas que pueden enviar minerales: correo confirmado y al menos 7 días de cuenta. Regalos solo para quien te sigue de vuelta, hasta 3 cada 24 horas. Nada aquí da minerales, y nada que era gratis pasó a ser pago.",
            )}
          </p>
        }
      />
      {opened && (
        <Dialog.Root open={open} onOpenChange={setOpenState}>
          <Dialog.Portal>
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content
              className={dialogPopupClass({
                inset: "flush",
                className: "sm:w-[min(920px,calc(100vw-32px))]",
              })}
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
      className="inline-flex min-h-5 items-center gap-1.5 text-12 text-muted tabular-nums"
      data-shop-countdown
    >
      <Clock size={13} aria-hidden />
      {tri(
        lang,
        `Novo destaque em ${when}`,
        `New feature in ${when}`,
        `Nuevo destacado en ${when}`,
      )}
    </span>
  );
}

/** The week's item across the top, large, on its own light. */
function Featured({
  lang,
  item,
  wearer,
  endsAt,
  onOpen,
}: {
  lang: UiLang;
  item: ShopItem;
  wearer: AvatarPerson | null;
  endsAt: string;
  onOpen: () => void;
}) {
  const tint = shopTint(item.slug);
  const frame = isFrame(item.slug) ? item.slug : null;
  return (
    <section
      aria-labelledby="shop-featured"
      data-shop-featured={item.slug}
      className="relative isolate min-w-0 overflow-hidden rounded-16 border border-line"
      style={{ background: tint.tile }}
    >
      <span
        aria-hidden
        className="absolute inset-0 -z-10"
        style={{
          background: `radial-gradient(70% 120% at 82% 45%, ${tint.glow}aa, transparent 65%), linear-gradient(90deg, var(--color-panel) 18%, transparent 75%)`,
        }}
      />
      <div className="grid items-center gap-4 p-5 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8 sm:p-8 lg:px-10">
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
          <div className="grid gap-1.5">
            <h2
              id="shop-featured"
              className="m-0 text-24 leading-tight font-[650] tracking-[-0.03em] text-balance text-fg sm:text-30"
            >
              {say(lang, SHOP_TEXT[item.slug].name)}
            </h2>
            <p className="m-0 flex flex-wrap items-center gap-2 text-12 font-semibold text-muted">
              {frame ? (
                <TierPill
                  lang={lang}
                  frame={frame}
                  mineral={item.mineral}
                  className="bg-panel/70"
                />
              ) : (
                itemTypeText(lang, item)
              )}
            </p>
          </div>
          <p className="m-0 max-w-[52ch] text-14 leading-6 text-pretty text-dim">
            {say(lang, SHOP_TEXT[item.slug].blurb)}
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-1">
            <button
              type="button"
              onClick={onOpen}
              className={buttonClass({ tone: "primary", size: "lg" })}
              data-shop-featured-open
              data-ui
            >
              {tri(lang, "Ver item", "See item", "Ver artículo")}
              <ArrowRight size={16} aria-hidden />
            </button>
            <PriceTag
              lang={lang}
              mineral={item.mineral}
              price={item.price}
              className="text-15"
            />
          </div>
          <Countdown lang={lang} endsAt={endsAt} />
        </div>
        <div className="order-1 grid place-items-center sm:order-2">
          {frame ? (
            <ShopArt
              item={frame}
              size={220}
              tile={false}
              wearer={wearer}
              motion="ambient"
              className="size-36 sm:size-52 lg:size-56"
            />
          ) : (
            <ShopArt
              item={item.slug}
              size={184}
              className="size-28 sm:size-44"
            />
          )}
        </div>
      </div>
    </section>
  );
}

/** What the reader holds, in a line: what the streak items wait to be used. */
function Holding({
  lang,
  summary,
  items,
}: {
  lang: UiLang;
  summary: ShopInventoryAnswer["summary"];
  items: ShopItem[];
}) {
  const { earned, bought } = summary.protections;
  const held = (slug: ShopItemSlug) =>
    items.find((item) => item.slug === slug)?.held ?? 0;
  const max = (slug: ShopItemSlug) =>
    items.find((item) => item.slug === slug)?.hold_max ?? 0;
  const frames = items.filter((item) => item.kind === "frame" && item.held > 0);
  return (
    <section
      aria-labelledby="shop-holding"
      data-shop-holding
      className={cn(cardClass, "grid gap-2 px-4 py-3.5")}
    >
      <h2 id="shop-holding" className={cn(eyebrowClass, "m-0")}>
        {tri(lang, "Você tem", "You have", "Tienes")}
      </h2>
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0 text-13 text-fg">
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
        <li
          className="inline-flex items-center gap-1.5"
          data-shop-holding-item="mission-reroll"
        >
          <Shuffle size={14} aria-hidden className="text-muted" />
          {tri(
            lang,
            `${held("mission-reroll")} de ${max("mission-reroll")} trocas guardadas`,
            `${held("mission-reroll")} of ${max("mission-reroll")} swaps held`,
            `${held("mission-reroll")} de ${max("mission-reroll")} cambios guardados`,
          )}
        </li>
        <li
          className="inline-flex items-center gap-1.5"
          data-shop-holding-item="streak-repair"
        >
          <Wrench size={14} aria-hidden className="text-muted" />
          {tri(
            lang,
            `${held("streak-repair")} de ${max("streak-repair")} reparos guardados`,
            `${held("streak-repair")} of ${max("streak-repair")} repairs held`,
            `${held("streak-repair")} de ${max("streak-repair")} reparaciones guardadas`,
          )}
        </li>
        <li className="inline-flex items-center gap-1.5">
          <CircleUserRound size={14} aria-hidden className="text-muted" />
          {tri(
            lang,
            frames.length === 1 ? "1 moldura" : `${frames.length} molduras`,
            frames.length === 1 ? "1 frame" : `${frames.length} frames`,
            frames.length === 1 ? "1 marco" : `${frames.length} marcos`,
          )}
        </li>
      </ul>
    </section>
  );
}
