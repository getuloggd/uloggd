"use client";

import Link from "next/link";
import { Check, LogIn, ShieldCheck, Shuffle, Wrench, X } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import { dialogCloseClass } from "@/components/ui/dialog-skin";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { Avatar, type AvatarPerson } from "@/components/shared/avatar";
import { findMission } from "@/features/missions/mission-catalogue";
import { say, SHOP_TEXT, shopReasonText } from "@/features/shop/shop-catalogue";
import {
  isFrame,
  type FrameSlug,
  type ShopAnswer,
  type ShopItem,
  type ShopItemSlug,
} from "@/features/shop/shop-types";
import { FramePreview } from "@/features/shop/frames/frame-preview";
import { ShopArt, shopTint } from "./shop-art";
import { PurchaseDialog } from "./purchase-dialog";
import { EquipFrameButton, TierPill } from "./frame-parts";
import { canGift, capText, itemTypeText, PriceTag } from "./shop-parts";

/**
 * One item in full, in two columns from 768px: on the left the item, its
 * price, the ways to get it and its rules; on the right the item where it
 * will be seen (a frame on the reader's profile card, in a comment and in
 * a notice; a streak item as Missões draws it). On a phone the preview
 * follows the rules.
 */
export function ItemDetails({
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
    <div className="relative grid min-h-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <Dialog.Close
        data-ui
        className={cn(dialogCloseClass, "absolute top-4 right-4 z-10 m-0")}
        aria-label={uiText(lang).close}
      >
        <X size={18} aria-hidden />
      </Dialog.Close>
      <div className="flex min-w-0 flex-col gap-5 p-5 pt-16 sm:p-6 sm:pt-16 md:pt-6">
        <div
          className="relative grid h-52 flex-none place-items-center overflow-hidden rounded-12 border border-line sm:h-60"
          style={{
            background: `radial-gradient(70% 90% at 50% 40%, ${tint.glow}55, transparent 72%), ${tint.tile}`,
          }}
          data-frame-stage={frame ?? undefined}
        >
          {frame ? (
            <ShopArt
              item={frame}
              size={184}
              tile={false}
              wearer={wearer}
              motion="ambient"
            />
          ) : (
            <ShopArt item={item.slug} size={132} tile={false} />
          )}
          {frame && (
            <TierPill
              lang={lang}
              frame={frame}
              mineral={item.mineral}
              className="absolute top-3 left-3 bg-panel/85"
            />
          )}
          {frame && (equipped || owned) && (
            <span
              className={statusPillClass({
                tone: equipped ? "brand" : "success",
                className: "absolute top-3 right-3 bg-panel/85",
              })}
            >
              <Check size={11} aria-hidden />
              {equipped
                ? tri(lang, "Equipada", "Wearing", "Equipado")
                : tri(lang, "Sua", "Yours", "Tuyo")}
            </span>
          )}
        </div>
        <div className="grid gap-1.5">
          <p className="m-0 text-12 font-semibold text-muted">
            {itemTypeText(lang, item)}
          </p>
          <Dialog.Title className="m-0 text-24 leading-tight font-[650] tracking-[-0.03em] text-balance text-fg">
            {say(lang, text.name)}
          </Dialog.Title>
          <Dialog.Description className="m-0 text-14 leading-6 text-pretty text-dim">
            {say(lang, text.blurb)}
          </Dialog.Description>
        </div>
        <div className="grid gap-1">
          <PriceTag
            lang={lang}
            mineral={item.mineral}
            price={item.price}
            className="text-16"
          />
          <span className="text-12 text-muted">{capText(lang, item)}</span>
        </div>
        {item.reason && !signedOut && item.reason !== "already_owned" && (
          <p
            className="m-0 rounded-10 border border-warning/30 bg-warning/10 px-3.5 py-2.5 text-13 text-fg"
            data-shop-reason={item.reason}
          >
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
        <div
          className="flex flex-col gap-2.5 min-[480px]:flex-row"
          data-shop-actions
        >
          {signedOut ? (
            <Link
              href={`/${lang}/login?next=/${lang}/shop`}
              className={buttonClass({
                tone: "primary",
                size: "lg",
                className: "flex-1",
              })}
              data-ui
            >
              <LogIn size={16} aria-hidden />
              {tri(
                lang,
                "Entrar para comprar",
                "Sign in to buy",
                "Entrar para comprar",
              )}
            </Link>
          ) : (
            <>
              {owned && frame && (
                <EquipFrameButton
                  lang={lang}
                  frame={frame}
                  equipped={equipped}
                  size="lg"
                  className="flex-1"
                />
              )}
              <PurchaseDialog
                lang={lang}
                item={item}
                balance={balance}
                wearer={wearer}
                mode="self"
                priced
                wide
                disabled={item.reason !== null}
                owned={owned}
                equipped={equipped}
              />
              <PurchaseDialog
                lang={lang}
                item={item}
                balance={balance}
                wearer={wearer}
                mode="gift"
                wide={owned}
                disabled={!canGift(item)}
              />
            </>
          )}
        </div>
        {item.kind === "consumable" && !signedOut && (
          <Link
            href={`/${lang}/missions`}
            className="inline-flex w-fit items-center gap-1.5 text-13 font-semibold text-brand-bright hover:underline"
            data-ui
          >
            {item.slug === "streak-repair" ? (
              <Wrench size={14} aria-hidden />
            ) : item.slug === "mission-reroll" ? (
              <Shuffle size={14} aria-hidden />
            ) : (
              <ShieldCheck size={14} aria-hidden />
            )}
            {item.slug === "streak-protection"
              ? tri(
                  lang,
                  "Ver a sequência em Missões",
                  "See the streak in Missions",
                  "Ver la racha en Misiones",
                )
              : tri(
                  lang,
                  "Usar em Missões",
                  "Use in Missions",
                  "Usar en Misiones",
                )}
          </Link>
        )}
        <div className="grid gap-2 border-t border-line pt-4">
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
      </div>
      <div className="flex min-w-0 flex-col gap-3 border-t border-line bg-inset/60 p-5 sm:p-6 md:border-t-0 md:border-l md:pt-16">
        <h3 className={cn(eyebrowClass, "m-0")}>
          {frame
            ? tri(
                lang,
                "Prévia no seu perfil",
                "Preview on your profile",
                "Vista previa en tu perfil",
              )
            : tri(lang, "Na prática", "In practice", "En la práctica")}
        </h3>
        {frame ? (
          <FrameInPractice lang={lang} frame={frame} wearer={wearer} />
        ) : (
          <>
            <Preview lang={lang} item={item.slug} />
            {!signedOut && item.hold_max !== null && (
              <Held lang={lang} item={item} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * A frame where it will be seen, on the reader's own avatar: the profile
 * card, a comment and a notice, each at the size the site draws it.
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
  const tint = shopTint(frame);
  const person: AvatarPerson = {
    ...(wearer ?? { username: "uloggd" }),
    avatar_frame: frame,
  };
  const name =
    wearer?.display_name || wearer?.username || tri(lang, "Você", "You", "Tú");
  return (
    <div className="grid gap-3" data-shop-preview={frame}>
      <div
        className="overflow-hidden rounded-12 border border-line bg-panel"
        data-shop-preview-profile
      >
        <div
          aria-hidden
          className="h-20"
          style={{
            background: `radial-gradient(120% 160% at 20% 0%, ${tint.glow}, transparent 70%), ${tint.tile}`,
          }}
        />
        <div className="grid gap-3 px-4 pb-4">
          <FramePreview
            frame={frame}
            size={128}
            wearer={person}
            motion="ambient"
            className="-mt-16 -ml-2"
          />
          <div className="-mt-3 grid min-w-0 gap-0.5">
            <span className="truncate text-16 font-semibold text-fg">
              {name}
            </span>
            {wearer && (
              <span className="truncate text-13 text-muted">
                @{wearer.username}
              </span>
            )}
          </div>
          <div aria-hidden className="grid gap-1.5">
            <span className="h-2 w-4/5 rounded-full bg-line" />
            <span className="h-2 w-3/5 rounded-full bg-line" />
          </div>
        </div>
      </div>
      <div className="flex items-start gap-3 rounded-12 border border-line bg-panel p-3.5 text-13">
        <Avatar person={person} size="md" frameMotion="still" />
        <div className="grid min-w-0 gap-0.5">
          <span className="truncate font-semibold text-fg">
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
      <div className="flex items-center gap-3 rounded-12 border border-line bg-panel px-3.5 py-3 text-13">
        <Avatar person={person} size="sm" frameMotion="still" />
        <span className="min-w-0 flex-1 truncate text-fg">{name}</span>
        <span className="flex-none text-12 text-muted">
          {tri(
            lang,
            "Nas notificações e listas",
            "In notices and lists",
            "En avisos y listas",
          )}
        </span>
      </div>
    </div>
  );
}

/** How many the reader holds against the ceiling, a mark for each place. */
function Held({ lang, item }: { lang: UiLang; item: ShopItem }) {
  const max = item.hold_max ?? 1;
  return (
    <div
      className="grid gap-3 rounded-12 border border-line bg-panel p-4 text-13 text-fg"
      data-shop-held-card={item.held}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold">
          {tri(lang, "Guardadas", "Held", "Guardadas")}
        </span>
        <span className="text-12 text-muted tabular-nums">
          {tri(
            lang,
            `${item.held} de ${max}`,
            `${item.held} of ${max}`,
            `${item.held} de ${max}`,
          )}
        </span>
      </div>
      <div className="flex flex-wrap gap-2" aria-hidden>
        {Array.from({ length: max }, (_, index) => (
          <span
            key={index}
            className={cn(
              "grid size-10 place-items-center rounded-10 border",
              index < item.held
                ? "border-brand-bright/40 bg-brand-wash"
                : "border-line-strong border-dashed",
            )}
          >
            {index < item.held && (
              <ShopArt item={item.slug} size={28} tile={false} />
            )}
          </span>
        ))}
      </div>
      <span className="text-12 text-dim">
        {item.slug === "streak-protection"
          ? tri(
              lang,
              "Entra sozinha num dia sem missão, depois das ganhas.",
              "Steps in on its own on a day without a mission, after the earned ones.",
              "Entra sola en un día sin misión, después de las ganadas.",
            )
          : tri(
              lang,
              "Missões usa uma guardada antes de cobrar minérios.",
              "Missions uses a held one before charging minerals.",
              "Misiones usa una guardada antes de cobrar minerales.",
            )}
      </span>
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
    "grid gap-3 rounded-12 border border-line bg-panel p-4 text-13 text-fg";
  const example = (
    <span className="text-12 text-muted">
      {tri(lang, "Exemplo", "Example", "Ejemplo")}
    </span>
  );
  if (item === "streak-protection")
    return (
      <div className={frame} data-shop-preview={item}>
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold tabular-nums">
            {tri(lang, "12 dias", "12 days", "12 días")}
          </span>
          {example}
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
        </div>
        <span className="text-12 text-dim">
          {tri(
            lang,
            "2 de 2 ganhas e 1 comprada: três dias sem missão cobertos, um por semana da comprada.",
            "2 of 2 earned and 1 bought: three days without a mission covered, the bought one once a week.",
            "2 de 2 ganadas y 1 comprada: tres días sin misión cubiertos, la comprada una vez por semana.",
          )}
        </span>
      </div>
    );
  if (item === "mission-reroll")
    return (
      <div className={frame} data-shop-preview={item}>
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold">
            {tri(
              lang,
              "Missões de hoje",
              "Today's missions",
              "Misiones de hoy",
            )}
          </span>
          {example}
        </div>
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
      <div className="flex items-center justify-between gap-3">
        <span className="font-semibold">
          {tri(lang, "Sua semana", "Your week", "Tu semana")}
        </span>
        {example}
      </div>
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
