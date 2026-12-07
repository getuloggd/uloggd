"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, Gift, ShoppingBag, X } from "lucide-react";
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
import { buttonClass, iconButtonClass } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { fieldClass, fieldLabelClass } from "@/components/ui/field";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { AvatarPerson } from "@/components/shared/avatar";
import { say, SHOP_TEXT } from "@/features/shop/shop-catalogue";
import {
  isFrame,
  type ShopAnswer,
  type ShopItem,
  type ShopReceipt,
} from "@/features/shop/shop-types";
import { ShopArt } from "./shop-art";
import { EquipFrameButton } from "./frame-parts";
import {
  newRequestKey,
  PriceTag,
  priceText,
  purchaseFailure,
} from "./shop-parts";

export function PurchaseDialog({
  lang,
  item,
  balance,
  mode,
  disabled,
  wide = false,
  priced = false,
  compact = false,
  wearer = null,
  owned = false,
  equipped = false,
}: {
  lang: UiLang;
  item: ShopItem;
  balance: ShopAnswer["balance"];
  mode: "self" | "gift";
  disabled: boolean;
  /** The reader, whom a frame is drawn around in the dialog. */
  wearer?: AvatarPerson | null;
  /**
   * A frame the reader now owns: the trigger gives way to Equipar, while a
   * dialog still open after the purchase stays to say it went through.
   */
  owned?: boolean;
  /** Whether the reader wears the frame, for the button after buying it. */
  equipped?: boolean;
  /** Across its row, as in the item's details on a phone. */
  wide?: boolean;
  /** "Comprar por 2 Cobre" on the trigger, where the price is not beside it. */
  priced?: boolean;
  /** The trigger as an icon alone, named by a tooltip, as on a card. */
  compact?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [username, setUsername] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [done, setDone] = useState<ShopReceipt | null>(null);
  const [requestKey, setRequestKey] = useState(newRequestKey);
  const name = say(lang, SHOP_TEXT[item.slug].name);
  const held =
    balance?.find((holding) => holding.mineral === item.mineral)?.amount ?? 0;
  const gift = mode === "gift";
  const frame = isFrame(item.slug) ? item.slug : null;
  const recipient = username.trim().replace(/^@/, "");
  const giftLabel = tri(
    lang,
    `Presentear ${name}`,
    `Gift ${name}`,
    `Regalar ${name}`,
  );
  const buyLabel = tri(
    lang,
    `Comprar ${name}`,
    `Buy ${name}`,
    `Comprar ${name}`,
  );

  function confirm() {
    setFailure(null);
    startTransition(async () => {
      try {
        const { data } = await api.post<{ data: ShopReceipt }>(
          "/shop/purchases",
          {
            item: item.slug,
            quantity: 1,
            gift_to: gift ? recipient : null,
            request_key: requestKey,
          },
        );
        setDone(data);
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
        if (pending && !done) return;
        setOpen(next);
        if (next) {
          setFailure(null);
          setDone(null);
          setUsername("");
          setRequestKey(newRequestKey());
        }
      }}
    >
      {compact ? (
        <Tooltip label={gift ? giftLabel : buyLabel}>
          <Dialog.Trigger asChild>
            <button
              type="button"
              disabled={disabled}
              hidden={owned && !open}
              data-shop-action={mode}
              aria-label={gift ? giftLabel : buyLabel}
              className={iconButtonClass({
                size: "sm",
                className:
                  "border-line bg-panel text-dim hover:not-disabled:border-line-strong",
              })}
              data-ui
            >
              {gift ? (
                <Gift size={15} aria-hidden />
              ) : (
                <ShoppingBag size={15} aria-hidden />
              )}
            </button>
          </Dialog.Trigger>
        </Tooltip>
      ) : (
        <Dialog.Trigger asChild>
          <button
            type="button"
            disabled={disabled}
            hidden={owned && !open}
            data-shop-action={mode}
            className={buttonClass({
              tone: gift ? "neutral" : "primary",
              size: "lg",
              className: wide ? "flex-1" : undefined,
            })}
            data-ui
          >
            {gift ? (
              <Gift size={16} aria-hidden />
            ) : (
              <ShoppingBag size={16} aria-hidden />
            )}
            {gift
              ? tri(lang, "Presentear", "Gift", "Regalar")
              : priced
                ? tri(
                    lang,
                    `Comprar por ${priceText(lang, item.mineral, item.price)}`,
                    `Buy for ${priceText(lang, item.mineral, item.price)}`,
                    `Comprar por ${priceText(lang, item.mineral, item.price)}`,
                  )
                : tri(lang, "Comprar", "Buy", "Comprar")}
          </button>
        </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm" })}
          data-shop-dialog={mode}
        >
          <div className={dialogHeaderClass}>
            <div className="flex min-w-0 items-center gap-3">
              <ShopArt item={item.slug} size={56} wearer={wearer} />
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {gift
                    ? tri(
                        lang,
                        `Presentear ${name}`,
                        `Gift ${name}`,
                        `Regalar ${name}`,
                      )
                    : tri(
                        lang,
                        `Comprar ${name}`,
                        `Buy ${name}`,
                        `Comprar ${name}`,
                      )}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {say(lang, SHOP_TEXT[item.slug].blurb)}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              data-ui
              className={dialogCloseClass}
              aria-label={uiText(lang).close}
              disabled={pending && !done}
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>
          {done ? (
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-10 border border-success/30 bg-success/10 p-3.5 text-13 text-fg"
            >
              <Check
                size={17}
                aria-hidden
                className="mt-0.5 flex-none text-success"
              />
              <span>
                {done.gift_to
                  ? tri(
                      lang,
                      `Presente entregue para @${done.gift_to}. A pessoa foi avisada.`,
                      `Gift delivered to @${done.gift_to}. They have been told.`,
                      `Regalo entregado a @${done.gift_to}. Se le avisó.`,
                    )
                  : frame
                    ? tri(
                        lang,
                        "Pronto. A moldura é sua para sempre: equipe agora ou quando quiser em Configurações, Perfil.",
                        "Done. The frame is yours for good: wear it now or whenever you like from Settings, Profile.",
                        "Listo. El marco es tuyo para siempre: equípalo ahora o cuando quieras en Ajustes, Perfil.",
                      )
                    : item.slug === "mission-reroll"
                      ? tri(
                          lang,
                          "Pronto. A troca está guardada: use em Missões, numa missão de hoje ainda não feita.",
                          "Done. The swap is held: use it from Missions, on one of today's missions not done yet.",
                          "Listo. El cambio está guardado: úsalo en Misiones, en una misión de hoy aún no hecha.",
                        )
                      : item.slug === "streak-repair"
                        ? tri(
                            lang,
                            "Pronto. O reparo está guardado: use em Missões quando a sequência quebrar.",
                            "Done. The repair is held: use it from Missions when the streak breaks.",
                            "Listo. La reparación está guardada: úsala en Misiones cuando se rompa la racha.",
                          )
                        : tri(
                            lang,
                            "Pronto. A proteção está guardada e cobre sozinha o próximo dia sem missão, depois das ganhas.",
                            "Done. The protection is held and covers your next day without a mission on its own, after the earned ones.",
                            "Listo. La protección está guardada y cubre sola tu próximo día sin misión, después de las ganadas.",
                          )}
              </span>
            </div>
          ) : (
            <>
              {gift && (
                <label className={fieldLabelClass}>
                  {tri(
                    lang,
                    "Para quem (alguém que segue você de volta)",
                    "For whom (somebody who follows you back)",
                    "Para quién (alguien que te sigue de vuelta)",
                  )}
                  <input
                    className={fieldClass()}
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="@username"
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={41}
                    name="gift_to"
                  />
                </label>
              )}
              <dl className="m-0 grid gap-2 rounded-10 bg-inset p-3.5 text-13">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-dim">
                    {tri(lang, "Preço", "Price", "Precio")}
                  </dt>
                  <dd className="m-0">
                    <PriceTag
                      lang={lang}
                      mineral={item.mineral}
                      price={item.price}
                    />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-dim">
                    {tri(
                      lang,
                      "Depois da compra",
                      "After buying",
                      "Después de comprar",
                    )}
                  </dt>
                  <dd className="m-0 font-semibold text-fg tabular-nums">
                    {priceText(
                      lang,
                      item.mineral,
                      Math.max(0, held - item.price),
                    )}
                  </dd>
                </div>
              </dl>
              <p className="m-0 text-12 leading-5 text-muted">
                {gift && frame
                  ? tri(
                      lang,
                      "A pessoa recebe um aviso e a moldura vai direto para o inventário dela. Até 3 presentes a cada 24 horas.",
                      "They get a notice and the frame goes straight to their inventory. Up to 3 gifts every 24 hours.",
                      "La persona recibe un aviso y el marco va directo a su inventario. Hasta 3 regalos cada 24 horas.",
                    )
                  : gift
                    ? tri(
                        lang,
                        `A pessoa recebe um aviso e guarda o item, até ${item.hold_max ?? 1} por vez. Até 3 presentes a cada 24 horas.`,
                        `They get a notice and hold the item, up to ${item.hold_max ?? 1} at a time. Up to 3 gifts every 24 hours.`,
                        `La persona recibe un aviso y guarda el artículo, hasta ${item.hold_max ?? 1} a la vez. Hasta 3 regalos cada 24 horas.`,
                      )
                    : tri(
                        lang,
                        "Os minérios saem da sua carteira e não voltam.",
                        "The minerals leave your wallet for good.",
                        "Los minerales salen de tu cartera y no vuelven.",
                      )}
              </p>
              {failure && (
                <p role="alert" className="m-0 text-13 text-danger">
                  {failure}
                </p>
              )}
            </>
          )}
          <div className={dialogFooterClass}>
            {done ? (
              <>
                <Dialog.Close
                  data-ui
                  className={dialogActionClass({
                    tone: frame && !done.gift_to ? "quiet" : "primary",
                  })}
                >
                  {uiText(lang).close}
                </Dialog.Close>
                {frame && !done.gift_to && (
                  <EquipFrameButton
                    lang={lang}
                    frame={frame}
                    equipped={equipped}
                  />
                )}
              </>
            ) : (
              <>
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
                  disabled={pending || (gift && recipient.length === 0)}
                  onClick={confirm}
                  data-shop-confirm
                >
                  {gift
                    ? tri(
                        lang,
                        `Presentear por ${priceText(lang, item.mineral, item.price)}`,
                        `Gift for ${priceText(lang, item.mineral, item.price)}`,
                        `Regalar por ${priceText(lang, item.mineral, item.price)}`,
                      )
                    : tri(
                        lang,
                        `Comprar por ${priceText(lang, item.mineral, item.price)}`,
                        `Buy for ${priceText(lang, item.mineral, item.price)}`,
                        `Comprar por ${priceText(lang, item.mineral, item.price)}`,
                      )}
                </button>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
