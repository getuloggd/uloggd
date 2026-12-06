"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { Shuffle, Wrench, X } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { addDays } from "@/features/missions/mission-streak";
import type {
  MissionShopOffers,
  MissionShopPrice,
} from "@/features/missions/mission-types";
import { ShopArt } from "@/features/shop/components/shop-art";
import {
  newRequestKey,
  PriceTag,
  priceText,
  purchaseFailure,
} from "@/features/shop/components/shop-parts";
import { shopReasonText } from "@/features/shop/shop-catalogue";
import { missionsCardClass } from "./missions-header";

/**
 * One confirmation for a purchase made on the Missões page: what it does,
 * what it costs, and the button that pays. The key is minted when the
 * dialog opens and kept across its retries, so a second tap pays once.
 */
function ConfirmPurchase({
  lang,
  item,
  title,
  description,
  price,
  path,
  body,
  trigger,
}: {
  lang: UiLang;
  item: "mission-reroll" | "streak-repair";
  title: string;
  description: string;
  price: MissionShopPrice;
  path: string;
  body: Record<string, unknown>;
  trigger: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [failure, setFailure] = useState<string | null>(null);
  const [requestKey, setRequestKey] = useState(newRequestKey);

  function confirm() {
    setFailure(null);
    startTransition(async () => {
      try {
        await api.post(path, { ...body, request_key: requestKey });
        setOpen(false);
        router.refresh();
      } catch (error) {
        setFailure(purchaseFailure(lang, error));
      }
    });
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (pending) return;
        setOpen(next);
        if (next) {
          setFailure(null);
          setRequestKey(newRequestKey());
        }
      }}
    >
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm" })}
          data-mission-purchase={item}
        >
          <div className={dialogHeaderClass}>
            <div className="flex min-w-0 items-center gap-3">
              <ShopArt item={item} size={52} />
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {title}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {description}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              data-ui
              className={dialogCloseClass}
              aria-label={uiText(lang).close}
              disabled={pending}
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-10 bg-inset p-3.5 text-13">
            <span className="text-dim">
              {tri(lang, "Preço", "Price", "Precio")}
            </span>
            <PriceTag lang={lang} mineral={price.mineral} price={price.price} />
          </div>
          {failure && (
            <p role="alert" className="m-0 text-13 text-danger">
              {failure}
            </p>
          )}
          <div className={dialogFooterClass}>
            <Dialog.Close
              data-ui
              className={dialogActionClass({ tone: "quiet" })}
              disabled={pending}
            >
              {uiText(lang).cancel}
            </Dialog.Close>
            <button
              data-ui
              type="button"
              className={dialogActionClass({ tone: "primary" })}
              disabled={pending}
              onClick={confirm}
              data-mission-confirm
            >
              {tri(
                lang,
                `Pagar ${priceText(lang, price.mineral, price.price)}`,
                `Pay ${priceText(lang, price.mineral, price.price)}`,
                `Pagar ${priceText(lang, price.mineral, price.price)}`,
              )}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * "Trocar" on a daily mission not done yet: swaps it for another from the
 * pool, once a day, bought on the spot.
 */
export function MissionReroll({
  lang,
  position,
  name,
  offer,
}: {
  lang: UiLang;
  position: number;
  /** The mission's name, for the dialog and assistive technology. */
  name: string;
  offer: MissionShopOffers["reroll"];
}) {
  return (
    <ConfirmPurchase
      lang={lang}
      item="mission-reroll"
      title={tri(
        lang,
        `Trocar "${name}"?`,
        `Swap "${name}"?`,
        `¿Cambiar "${name}"?`,
      )}
      description={tri(
        lang,
        "Ela vira outra missão do conjunto, só para você. Uma troca por dia, e a nova conta só o que você fizer depois.",
        "It becomes another mission from the pool, for you alone. One swap a day, and the new one counts only what you do after it.",
        "Se convierte en otra misión del conjunto, solo para ti. Un cambio por día, y la nueva cuenta solo lo que hagas después.",
      )}
      price={offer}
      path="/missions/reroll"
      body={{ position }}
      trigger={
        <button
          type="button"
          className={buttonClass({ tone: "quiet", size: "sm" })}
          data-mission-reroll={position}
          aria-label={tri(
            lang,
            `Trocar ${name}`,
            `Swap ${name}`,
            `Cambiar ${name}`,
          )}
          data-ui
        >
          <Shuffle size={14} aria-hidden />
          {tri(lang, "Trocar", "Swap", "Cambiar")}
        </button>
      }
    />
  );
}

/**
 * The repair offer, when the streak broke yesterday or the day before: how
 * long it was, until when it can be restored, and why it cannot be now if
 * a rule says so.
 */
export function MissionRepairOffer({
  lang,
  today,
  offer,
}: {
  lang: UiLang;
  /** Today in São Paulo. */
  today: string;
  offer: MissionShopOffers["repair"];
}) {
  if (!offer.day || offer.reason === "no_break") return null;
  const restored = offer.restored ?? 0;
  const lastDay = addDays(offer.day, 2) === today;
  return (
    <section
      aria-labelledby="missions-repair"
      data-mission-repair={offer.reason ?? "ready"}
      className={missionsCardClass}
    >
      <div className="flex min-w-0 items-start gap-3">
        <ShopArt item="streak-repair" size={48} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2 id="missions-repair" className={eyebrowClass}>
            {tri(
              lang,
              "Reparo de sequência",
              "Streak repair",
              "Reparación de racha",
            )}
          </h2>
          <p className="m-0 text-15 font-semibold text-pretty text-fg">
            {tri(
              lang,
              `Sua sequência de ${restored} dias quebrou.`,
              `Your ${restored}-day streak broke.`,
              `Tu racha de ${restored} días se rompió.`,
            )}
          </p>
          <p className="m-0 text-13 leading-5 text-pretty text-dim">
            {lastDay
              ? tri(
                  lang,
                  "Dá para restaurá-la até o fim de hoje. O dia perdido fica coberto, sem somar à sequência.",
                  "It can be restored until the end of today. The missed day is covered, without adding to the streak.",
                  "Se puede restaurar hasta el final de hoy. El día perdido queda cubierto, sin sumar a la racha.",
                )
              : tri(
                  lang,
                  "Dá para restaurá-la até o fim de amanhã. O dia perdido fica coberto, sem somar à sequência.",
                  "It can be restored until the end of tomorrow. The missed day is covered, without adding to the streak.",
                  "Se puede restaurar hasta el final de mañana. El día perdido queda cubierto, sin sumar a la racha.",
                )}
          </p>
          {offer.reason ? (
            <p className="m-0 mt-1 text-12 text-warning">
              {shopReasonText(lang, offer.reason)}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {offer.reason ? (
              <Link
                href={`/${lang}/shop`}
                className={buttonClass({ tone: "neutral", size: "sm" })}
                data-ui
              >
                {tri(
                  lang,
                  "Ver na Loja",
                  "See in the shop",
                  "Ver en la Tienda",
                )}
              </Link>
            ) : (
              <ConfirmPurchase
                lang={lang}
                item="streak-repair"
                title={tri(
                  lang,
                  "Reparar a sequência?",
                  "Repair the streak?",
                  "¿Reparar la racha?",
                )}
                description={tri(
                  lang,
                  `Volta aos ${restored} dias e segue a partir daí. Um reparo a cada 30 dias.`,
                  `It goes back to ${restored} days and carries on from there. One repair every 30 days.`,
                  `Vuelve a ${restored} días y sigue desde ahí. Una reparación cada 30 días.`,
                )}
                price={offer}
                path="/missions/repair"
                body={{}}
                trigger={
                  <button
                    type="button"
                    className={buttonClass({ tone: "primary", size: "sm" })}
                    data-mission-repair-button
                    data-ui
                  >
                    <Wrench size={14} aria-hidden />
                    {tri(
                      lang,
                      `Reparar por ${priceText(lang, offer.mineral, offer.price)}`,
                      `Repair for ${priceText(lang, offer.mineral, offer.price)}`,
                      `Reparar por ${priceText(lang, offer.mineral, offer.price)}`,
                    )}
                  </button>
                }
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
