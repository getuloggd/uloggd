"use client";

import Link from "next/link";
import { LogIn, Wallet } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { ApiError } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import { mineralName, type MineralKind } from "@/features/wallet/minerals";
import { shopReasonText } from "@/features/shop/shop-catalogue";
import type { ShopAnswer } from "@/features/shop/shop-types";

export const cardClass = "min-w-0 rounded-12 border border-line bg-panel";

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
      <MineralArt
        mineral={mineral}
        halo={false}
        pixels={32}
        className="size-5"
      />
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

/** The reader's six minerals, with the way to the wallet. */
export function Balance({
  lang,
  balance,
}: {
  lang: UiLang;
  balance: NonNullable<ShopAnswer["balance"]>;
}) {
  return (
    <section
      aria-labelledby="shop-balance"
      className={cn(cardClass, "grid gap-3 p-4 sm:p-5")}
    >
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h2 id="shop-balance" className={eyebrowClass}>
          {tri(lang, "Seus minérios", "Your minerals", "Tus minerales")}
        </h2>
        <Link
          href={`/${lang}/wallet`}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-6 text-12 font-semibold text-muted no-underline hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
        >
          <Wallet size={14} aria-hidden />
          {uiText(lang).wallet}
        </Link>
      </div>
      <ol className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-6">
        {balance.map((holding) => (
          <li
            key={holding.mineral}
            data-mineral={holding.mineral}
            className="flex min-w-0 items-center gap-2 rounded-9 bg-inset px-2.5 py-2"
          >
            <MineralArt
              mineral={holding.mineral}
              missing={holding.amount === 0}
              halo={false}
              pixels={48}
              className="size-7"
            />
            <span className="flex min-w-0 flex-col">
              <strong
                className={cn(
                  "text-15 leading-5 tabular-nums",
                  holding.amount === 0 ? "text-muted" : "text-fg",
                )}
              >
                {holding.amount.toLocaleString(lang)}
              </strong>
              <span className="truncate text-11 text-dim">
                {mineralName(holding.mineral, lang)}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
