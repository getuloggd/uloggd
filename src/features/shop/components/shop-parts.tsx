"use client";

import Link from "next/link";
import { LogIn } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { ApiError } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import { mineralName, type MineralKind } from "@/features/wallet/minerals";
import {
  FRAME_TIER,
  say,
  shopReasonText,
  TIER_TEXT,
} from "@/features/shop/shop-catalogue";
import { isFrame, type ShopItem } from "@/features/shop/shop-types";

export const cardClass = "min-w-0 rounded-12 border border-line bg-panel";

/** Minerals from the commonest to the rarest, as the wallet orders them. */
export const MINERAL_ORDER: MineralKind[] = [
  "COPPER",
  "IRON",
  "GOLD",
  "EMERALD",
  "DIAMOND",
  "RUBY",
];

/**
 * Whether the reader may give the item now. What only limits their own
 * holding (a frame they own, the ceiling of what they hold) leaves the
 * gift open: the database checks the recipient's.
 */
export function canGift(item: ShopItem) {
  return (
    item.reason === null ||
    item.reason === "hold_limit" ||
    item.reason === "already_owned"
  );
}

/** "Moldura de avatar · Épica", "Item de sequência": what the item is. */
export function itemTypeText(lang: UiLang, item: ShopItem) {
  if (isFrame(item.slug))
    return `${tri(lang, "Moldura", "Frame", "Marco")} · ${say(lang, TIER_TEXT[FRAME_TIER[item.slug]])}`;
  return tri(lang, "Item de sequência", "Streak item", "Artículo de racha");
}

/** The last São Paulo day a seasonal item is sold: the moment before its end. */
function lastDay(lang: UiLang, soldUntil: string) {
  return localDate(Date.parse(soldUntil) - 1, lang, "dayMonth");
}

/** How often it can be had, in a few words. */
export function capText(lang: UiLang, item: ShopItem) {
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
  const max = item.hold_max ?? 1;
  if (item.slug === "streak-protection")
    return tri(
      lang,
      `${item.held} de ${max} guardada · uma comprada por semana cobre um dia`,
      `${item.held} of ${max} held · one bought cover a week`,
      `${item.held} de ${max} guardada · una comprada por semana cubre un día`,
    );
  if (item.slug === "mission-reroll")
    return tri(
      lang,
      `${item.held} de ${max} guardadas · use uma por dia em Missões`,
      `${item.held} of ${max} held · use one a day in Missions`,
      `${item.held} de ${max} guardados · usa uno por día en Misiones`,
    );
  return tri(
    lang,
    `${item.held} de ${max} guardados · um a cada 30 dias, até 48 horas depois da quebra`,
    `${item.held} of ${max} held · once every 30 days, within 48 hours of the break`,
    `${item.held} de ${max} guardadas · una cada 30 días, hasta 48 horas después de la ruptura`,
  );
}

/** A fresh key for one confirmed purchase, so a retry of it never pays twice. */
export function newRequestKey() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** "2 Cobre", "1 Ouro": a price in words, as the wallet names a mineral. */
export function priceText(lang: UiLang, mineral: MineralKind, amount: number) {
  return `${amount} ${mineralName(mineral, lang)}`;
}

/** A price as the mineral's picture and its amount. */
export function PriceTag({
  lang,
  mineral,
  price,
  className,
}: {
  lang: UiLang;
  mineral: MineralKind;
  price: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1.5 text-13 font-semibold text-fg tabular-nums",
        className,
      )}
    >
      <MineralArt mineral={mineral} pixels={32} className="size-5" />
      {price}
      <span className="font-normal text-dim">{mineralName(mineral, lang)}</span>
    </span>
  );
}

/** What a refusal from a purchase route means, in words. */
export function purchaseFailure(lang: UiLang, error: unknown) {
  if (error instanceof ApiError) {
    const reason = error.extra.reason;
    if (typeof reason === "string") return shopReasonText(lang, reason);
    if (error.code === "rate_limited")
      return tri(
        lang,
        "Muitas tentativas seguidas. Espere um pouco e tente de novo.",
        "Too many tries in a row. Wait a moment and try again.",
        "Demasiados intentos seguidos. Espera un poco e inténtalo de nuevo.",
      );
  }
  return shopReasonText(lang, "unknown");
}

/** The invitation a visitor sees where the minerals would be. */
export function SignInPrompt({ lang }: { lang: UiLang }) {
  return (
    <div
      className={cn(
        cardClass,
        "flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5",
      )}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <p className="m-0 text-15 font-semibold text-fg">
          {tri(
            lang,
            "Entre para comprar com seus minérios",
            "Sign in to buy with your minerals",
            "Inicia sesión para comprar con tus minerales",
          )}
        </p>
        <p className="m-0 text-13 text-dim">
          {tri(
            lang,
            "Os minérios vêm da sua atividade e dos prêmios de Missões.",
            "Minerals come from your activity and from Missions' rewards.",
            "Los minerales vienen de tu actividad y de los premios de Misiones.",
          )}
        </p>
      </div>
      <Link
        href={`/${lang}/login?next=/${lang}/shop`}
        className={buttonClass({ tone: "primary", size: "md" })}
        data-ui
      >
        <LogIn size={15} aria-hidden />
        {tri(lang, "Entrar", "Sign in", "Iniciar sesión")}
      </Link>
    </div>
  );
}
