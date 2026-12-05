"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { Gift, LoaderCircle, PackageOpen } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Avatar } from "@/components/shared/avatar";
import { RelativeTime } from "@/components/shared/relative-time";
import { MineralArt } from "@/features/wallet/components/mineral-art";
import { mineralName, type MineralKind } from "@/features/wallet/minerals";
import type { WalletTransfer } from "@/features/wallet/wallet-history";
import { api, settle } from "@/shared/api/api-client";
import { useStill } from "@/shared/hooks/use-still";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/** How many closed gifts show as cards before "Abrir todos". */
const SHOWN = 3;

/** The gift's frame: the brand's wash, a card's corners. */
const giftCardClass =
  "grid min-w-0 gap-3 rounded-12 border border-brand/25 bg-brand-wash px-3.5 py-3 sm:px-4";

function senderName(gift: WalletTransfer, lang: UiLang) {
  return (
    gift.sender_display_name ||
    (gift.sender_username
      ? `@${gift.sender_username}`
      : tri(
          lang,
          "Uma conta removida",
          "A removed account",
          "Una cuenta eliminada",
        ))
  );
}

/** The minerals of one or more gifts, added up, rarest last. */
function contents(list: WalletTransfer[]) {
  const sums = new Map<MineralKind, number>();
  for (const gift of list)
    for (const item of gift.items ?? [])
      sums.set(item.mineral, (sums.get(item.mineral) ?? 0) + item.amount);
  return [...sums.entries()].map(([mineral, amount]) => ({ mineral, amount }));
}

/**
 * Minerals that arrived and are still wrapped: one card per gift, with who
 * sent it, opened with a press. Opening plays the minerals coming out of the
 * box, one after another, and shows the note. The balances already counted
 * them when they were sent; this is only the moment of receiving them, so
 * nothing on the page waits for it.
 *
 * Opened once: the press marks it on the server
 * (`POST /minerals/transfers/opened`) before anything moves, so the next
 * visit, here or on another device, finds it in the history instead. A
 * failed mark leaves it closed for next time and still shows what is inside.
 *
 * The motion runs because the person pressed, and stays still for anybody
 * who asked for less motion (`useStill`: the site's switch and the system's
 * setting): the minerals are simply there.
 */
export function MineralGifts({
  gifts,
  lang,
  onOpened,
}: {
  /** The owner's closed gifts, oldest first (`closedGifts`). */
  gifts: WalletTransfer[];
  lang: UiLang;
  /** The gifts unwrapped and put away, for the history to show as opened. */
  onOpened: (ids: string[]) => void;
}) {
  const t = uiText(lang);
  const still = useStill();
  const [opening, setOpening] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<WalletTransfer[] | null>(null);

  async function unwrap(list: WalletTransfer[], all: boolean) {
    const key = all ? "all" : list[0].id;
    setOpening(key);
    await settle(
      api.post("/minerals/transfers/opened", all ? {} : { ids: [list[0].id] }),
    );
    setOpening(null);
    setRevealed(list);
  }

  if (revealed) {
    const inside = contents(revealed);
    const single = revealed.length === 1 ? revealed[0] : null;
    const total = inside.reduce((sum, item) => sum + item.amount, 0);
    return (
      <section
        className={giftCardClass}
        aria-labelledby="wallet-gift-opened"
        data-gift-state="opened"
      >
        <div className="flex min-w-0 items-center gap-3">
          <motion.span
            className="grid size-10 flex-none place-items-center rounded-10 border border-brand/30 bg-panel text-brand-bright"
            initial={still ? false : { rotate: -12, scale: 0.8 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: "spring", stiffness: 420, damping: 18 }}
            aria-hidden
          >
            <PackageOpen size={20} />
          </motion.span>
          <p
            id="wallet-gift-opened"
            className="m-0 min-w-0 flex-1 text-14 leading-snug font-semibold text-pretty text-fg"
            role="status"
          >
            {single
              ? tri(
                  lang,
                  `${senderName(single, lang)} te enviou ${total} ${total === 1 ? "minério" : "minérios"}`,
                  `${senderName(single, lang)} sent you ${total} ${total === 1 ? "mineral" : "minerals"}`,
                  `${senderName(single, lang)} te envió ${total} ${total === 1 ? "mineral" : "minerales"}`,
                )
              : tri(
                  lang,
                  `${revealed.length} presentes, ${total} minérios`,
                  `${revealed.length} gifts, ${total} minerals`,
                  `${revealed.length} regalos, ${total} minerales`,
                )}
          </p>
        </div>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {inside.map((item, index) => (
            <motion.li
              key={item.mineral}
              className="inline-flex items-center gap-2 rounded-12 border border-edge bg-panel py-1.5 pr-3 pl-1.5"
              initial={still ? false : { opacity: 0, y: 16, scale: 0.6 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={
                still
                  ? { duration: 0 }
                  : {
                      delay: 0.12 + index * 0.11,
                      type: "spring",
                      stiffness: 380,
                      damping: 20,
                    }
              }
            >
              <MineralArt
                mineral={item.mineral}
                className="size-9"
                pixels={36}
              />
              <span className="grid">
                <strong className="text-15 leading-tight font-[650] text-fg tabular-nums">
                  +{item.amount}
                </strong>
                <span className="text-11 text-muted">
                  {mineralName(item.mineral, lang)}
                </span>
              </span>
            </motion.li>
          ))}
        </ul>
        {single?.note && (
          <blockquote className="m-0 rounded-10 border border-line bg-panel px-3 py-2 text-13 leading-normal wrap-break-word text-fg">
            {single.note}
          </blockquote>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={buttonClass({ tone: "primary", size: "sm" })}
            onClick={() => {
              onOpened(revealed.map((gift) => gift.id));
              setRevealed(null);
            }}
            data-ui
          >
            {tri(
              lang,
              "Guardar na coleção",
              "Add to the collection",
              "Guardar en la colección",
            )}
          </button>
          {single?.sender_username && (
            <Link
              className={buttonClass({ tone: "quiet", size: "sm" })}
              href={`/${lang}/u/${single.sender_username}`}
              data-ui
            >
              {tri(
                lang,
                "Ver o perfil de quem enviou",
                "See the sender's profile",
                "Ver el perfil de quien lo envió",
              )}
            </Link>
          )}
        </div>
      </section>
    );
  }

  if (!gifts.length) return null;

  return (
    <section
      className="grid min-w-0 gap-2"
      aria-labelledby="wallet-gifts"
      data-gift-state="closed"
    >
      <h2 id="wallet-gifts" className="sr-only">
        {tri(lang, "Presentes", "Gifts", "Regalos")}
      </h2>
      {gifts.slice(0, SHOWN).map((gift) => (
        <div key={gift.id} className={giftCardClass} data-gift={gift.id}>
          <div className="flex min-w-0 items-center gap-3">
            <span className="relative flex-none">
              <span
                className="grid size-10 place-items-center rounded-10 border border-brand/30 bg-panel text-brand-bright"
                aria-hidden
              >
                <Gift size={20} />
              </span>
              <Avatar
                person={{
                  username: gift.sender_username,
                  display_name: gift.sender_display_name,
                  avatar_url: gift.sender_avatar_url ?? null,
                }}
                size="sm"
                className="absolute -right-1.5 -bottom-1.5 border-2 border-panel"
              />
            </span>
            <span className="grid min-w-0 flex-1 gap-0.5">
              <strong className="truncate text-14 leading-snug font-semibold text-fg">
                {tri(
                  lang,
                  `Presente de ${senderName(gift, lang)}`,
                  `A gift from ${senderName(gift, lang)}`,
                  `Un regalo de ${senderName(gift, lang)}`,
                )}
              </strong>
              <RelativeTime
                className="text-12 text-muted"
                value={gift.created_at}
                lang={lang}
              />
            </span>
            <button
              type="button"
              className={buttonClass({
                tone: "primary",
                size: "sm",
                className: "flex-none",
              })}
              onClick={() => void unwrap([gift], false)}
              disabled={opening !== null}
              data-ui
            >
              {opening === gift.id ? (
                <LoaderCircle className="spin" size={14} aria-hidden />
              ) : (
                <PackageOpen size={14} aria-hidden />
              )}
              {t.open}
            </button>
          </div>
        </div>
      ))}
      {gifts.length > SHOWN && (
        <button
          type="button"
          className={buttonClass({
            size: "sm",
            className: "justify-self-start",
          })}
          onClick={() => void unwrap(gifts, true)}
          disabled={opening !== null}
          data-ui
        >
          {opening === "all" ? (
            <LoaderCircle className="spin" size={14} aria-hidden />
          ) : (
            <Gift size={14} aria-hidden />
          )}
          {tri(
            lang,
            `Abrir todos os ${gifts.length} presentes`,
            `Open all ${gifts.length} gifts`,
            `Abrir los ${gifts.length} regalos`,
          )}
        </button>
      )}
    </section>
  );
}
