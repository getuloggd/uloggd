"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  Gem,
  History,
  Package,
  ShoppingBag,
} from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { LoadError } from "@/components/ui/load-error";
import { Tooltip } from "@/components/ui/tooltip";
import { statusPillClass } from "@/components/ui/status-pill";
import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import { Avatar } from "@/components/shared/avatar";
import { EmptyState } from "@/components/shared/empty-state";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { RelativeTime } from "@/components/shared/relative-time";
import {
  MineralArt,
  mineralTileClass,
  mineralTint,
} from "@/features/wallet/components/mineral-art";
import { MineralGifts } from "@/features/wallet/components/mineral-gifts";
import { NextDraw } from "@/features/wallet/components/next-draw";
import { HistoryBodySkeleton } from "@/features/wallet/components/wallet-skeletons";
import {
  announceMinerals,
  type PaidMineral,
} from "@/features/wallet/mineral-check";
import { api, settle, isReadAccessFailure } from "@/shared/api/api-client";
import {
  MINERAL_ART,
  mineralName,
  type MineralHolding,
  type MineralKind,
} from "@/features/wallet/minerals";
import {
  historyChipClass,
  historyChipsClass,
  historyMonthClass,
  historyMonthTitleClass,
  historyPanelClass,
  historyRowClass,
  historySubClass,
  historyTileClass,
  historyTimeClass,
  historyTitleClass,
  mineralCardAmountClass,
  mineralCardArtClass,
  mineralCardClass,
  mineralCardNameClass,
  mineralGridClass,
  walletCollectionSlotClass,
  walletHistorySlotClass,
  walletLayoutClass,
  walletRailSlotClass,
  walletSectionHeadClass,
  walletSectionLeadClass,
} from "@/features/wallet/wallet-classes";
import {
  closedGifts,
  filterHistory,
  HISTORY_MORE,
  HISTORY_PAGE,
  historyCounts,
  historyEntries,
  historyKey,
  historyMonths,
  type HistoryEntry,
  type HistoryFilter,
  type WalletGrant,
  type WalletTransfer,
} from "@/features/wallet/wallet-history";
import type { ProfileLevel } from "@/features/profile/profile-level";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The name of the other account in a transfer, as the row's link: its
 * `after` covers the whole row (the row is `relative`), so the row is the
 * target, 70px tall rather than the name's 17px, and its ring is drawn on
 * that cover, inside the row.
 */
const rowLinkClass =
  "text-brand-bright no-underline after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-brand-bright focus-visible:after:outline-solid";

/**
 * The wallet body: the collection, the next draw and its chances, and (for
 * its owner) where every mineral came from.
 *
 * Six minerals always show, owned or not: a slot that is still empty is half
 * of what a collection is for. Rarest last, in the order the database ranks
 * them; the odds it actually draws with are in the next draw's card.
 *
 * The history is only read for the owner. Transfers are visible to the two
 * accounts in them and nobody else, so asking for someone else's would draw
 * an empty panel that looks broken rather than private.
 */
export function WalletWorkspace({
  holdings,
  grants: ownerGrants,
  standing,
  lang,
  profileId,
  canClaim,
}: {
  holdings: MineralHolding[];
  /** The wallet owner's draws, read with the page. */
  grants: WalletGrant[];
  /** Only for how near the next draw is; nothing of it is shown. */
  standing: ProfileLevel | null;
  lang: UiLang;
  profileId: string;
  canClaim: boolean;
}) {
  const router = useRouter();
  const [show, setShow] = useState<HistoryFilter>("all");
  const [limit, setLimit] = useState(HISTORY_PAGE);
  // Null until the first read lands, so the history holds its place with a
  // skeleton instead of appearing after hydration and shoving the page.
  const [grants, setGrants] = useState<WalletGrant[] | null>(
    canClaim ? null : ownerGrants,
  );
  const [transfers, setTransfers] = useState<WalletTransfer[]>([]);
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const ranked = useMemo(
    () => [...holdings].sort((a, b) => a.rank - b.rank),
    [holdings],
  );

  useEffect(() => {
    // `/minerals` answers for whoever is asking, so it is only the right
    // question on your own wallet; on anybody else's it would return the
    // visitor's history under the owner's name.
    if (!canClaim) return;
    let active = true;
    void (async () => {
      if (attempt === 0) {
        const { data: claimed } = await settle(
          api.post<{ data: PaidMineral[] }>("/minerals"),
        );
        // The server drew the balances and the hero's counters before this
        // claim, so a mineral it had just paid showed in the history and
        // not in the collection until a reload. Draw the page again, and
        // tell it as the shell's notice tells any new mineral.
        if (active && claimed?.length) {
          router.refresh();
          announceMinerals(claimed);
        }
      }
      const { data, error } = await settle(
        api.get<{
          data: { grants: WalletGrant[]; transfers: WalletTransfer[] };
        }>("/minerals"),
      );
      if (!active) return;
      if (error || !data) {
        if (isReadAccessFailure(error)) {
          setGrants(null);
          setTransfers([]);
        }
        setReadError(true);
        return;
      }
      setReadError(false);
      setGrants(data.grants);
      setTransfers(data.transfers);
    })();
    return () => {
      active = false;
    };
  }, [profileId, canClaim, attempt, router]);

  const entries = useMemo(
    () => historyEntries(grants, transfers),
    [grants, transfers],
  );
  // Only on the owner's own wallet, where the transfers were read at all.
  const gifts = useMemo(
    () => (canClaim ? closedGifts(transfers, profileId) : []),
    [canClaim, transfers, profileId],
  );
  const visible = filterHistory(entries, show);
  const months = historyMonths(visible.slice(0, limit), lang);
  const counts = historyCounts(grants, transfers);

  return (
    <div className={walletLayoutClass}>
      <section
        className={walletCollectionSlotClass}
        aria-labelledby="wallet-collection"
      >
        {/* What arrived since the last visit, still wrapped, above what it
            already added to: it is news, so it comes in once the history is
            read rather than holding a place for something that is rarely
            there. */}
        <MineralGifts
          gifts={gifts}
          lang={lang}
          onOpened={(ids) =>
            setTransfers((current) =>
              current.map((transfer) =>
                ids.includes(transfer.id)
                  ? { ...transfer, opened_at: new Date().toISOString() }
                  : transfer,
              ),
            )
          }
        />
        <header className={walletSectionHeadClass}>
          <div className="flex min-w-0 items-center justify-between gap-3">
            <h2 id="wallet-collection" className={sectionTitleClass}>
              <Gem size={17} aria-hidden />
              {tri(lang, "Coleção", "Collection", "Colección")}
            </h2>
            {canClaim && (
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/${lang}/shop/inventory`}
                  className={buttonClass({ tone: "quiet", size: "sm" })}
                  data-wallet-inventory
                  data-ui
                >
                  <Package size={14} aria-hidden />
                  {tri(lang, "Inventário", "Inventory", "Inventario")}
                </Link>
                <Link
                  href={`/${lang}/shop`}
                  className={buttonClass({ tone: "neutral", size: "sm" })}
                  data-wallet-shop
                  data-ui
                >
                  <ShoppingBag size={14} aria-hidden />
                  {tri(lang, "Loja", "Shop", "Tienda")}
                </Link>
              </div>
            )}
          </div>
          <p className={walletSectionLeadClass}>
            {tri(
              lang,
              "Os seis minérios, do mais comum ao mais raro.",
              "The six minerals, from the most common to the rarest.",
              "Los seis minerales, del más común al más raro.",
            )}
          </p>
        </header>
        <ol className={mineralGridClass}>
          {ranked.map((holding) => {
            const missing = holding.amount === 0;
            return (
              <li key={holding.mineral} className={mineralCardClass(missing)}>
                <MineralArt
                  mineral={holding.mineral}
                  missing={missing}
                  className={mineralCardArtClass}
                />
                <strong
                  className={cn(
                    mineralCardAmountClass,
                    missing ? "text-muted" : "text-fg",
                  )}
                >
                  {holding.amount.toLocaleString(lang)}
                </strong>
                <span
                  className={cn(
                    mineralCardNameClass,
                    missing ? "text-muted" : "text-dim",
                  )}
                >
                  {mineralName(holding.mineral, lang)}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      <div className={walletRailSlotClass}>
        <NextDraw
          lang={lang}
          standing={standing}
          holdings={holdings}
          own={canClaim}
        />
      </div>

      {canClaim && (
        <section
          className={walletHistorySlotClass}
          aria-labelledby="wallet-history"
        >
          <header className={walletSectionHeadClass}>
            <h2 id="wallet-history" className={sectionTitleClass}>
              <History size={17} aria-hidden />
              {tri(lang, "Histórico", "History", "Historial")}
            </h2>
            <p className={walletSectionLeadClass}>
              {tri(
                lang,
                "De onde veio cada minério. Só você vê as suas transferências.",
                "Where every mineral came from. Only you see your transfers.",
                "De dónde vino cada mineral. Solo tú ves tus transferencias.",
              )}
            </p>
          </header>

          {readError ? (
            <LoadError
              lang={lang}
              onRetry={() => setAttempt((value) => value + 1)}
              what={tri(
                lang,
                "o histórico da carteira",
                "the wallet history",
                "el historial de la cartera",
              )}
            />
          ) : grants === null ? (
            <HistoryBodySkeleton />
          ) : entries.length === 0 ? (
            <EmptyState
              variant="inline"
              icon={History}
              title={tri(
                lang,
                "Nada por aqui ainda",
                "Nothing here yet",
                "Nada por aquí todavía",
              )}
              lead={tri(
                lang,
                "O que você registra no uloggd vai sorteando minérios, e cada um aparece aqui.",
                "What you log on uloggd keeps drawing minerals, and each one shows up here.",
                "Lo que registras en uloggd va sorteando minerales, y cada uno aparece aquí.",
              )}
            />
          ) : (
            <div className="grid min-w-0 gap-4">
              {/* A filter over one list, so toggle buttons (the look follows
                  `aria-pressed`) rather than tabs with panels of their own. */}
              <div
                className={tabBarClass()}
                role="group"
                aria-label={tri(
                  lang,
                  "Mostrar no histórico",
                  "Show in the history",
                  "Mostrar en el historial",
                )}
              >
                {(
                  [
                    ["all", tri(lang, "Tudo", "All", "Todo")],
                    ["grant", tri(lang, "Sorteios", "Draws", "Sorteos")],
                    [
                      "transfer",
                      tri(
                        lang,
                        "Transferências",
                        "Transfers",
                        "Transferencias",
                      ),
                    ],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={show === value}
                    className={tabClass()}
                    onClick={() => {
                      setShow(value);
                      setLimit(HISTORY_PAGE);
                    }}
                    data-ui
                  >
                    {label}
                    <span className={tabCountClass({ count: counts[value] })}>
                      {counts[value]}
                    </span>
                  </button>
                ))}
              </div>

              {visible.length === 0 ? (
                <EmptyState
                  variant="inline"
                  title={
                    show === "grant"
                      ? tri(
                          lang,
                          "Nenhum sorteio ainda. O que você registra no uloggd vai sorteando minérios.",
                          "No draws yet. What you log on uloggd keeps drawing minerals.",
                          "Ningún sorteo todavía. Lo que registras en uloggd va sorteando minerales.",
                        )
                      : tri(
                          lang,
                          "Nenhuma transferência ainda. Para enviar minérios, abra a carteira ou o perfil de outra pessoa.",
                          "No transfers yet. To send minerals, open someone else's wallet or profile.",
                          "Ninguna transferencia todavía. Para enviar minerales, abre la cartera o el perfil de otra persona.",
                        )
                  }
                />
              ) : (
                <div className="grid min-w-0 gap-5">
                  {months.map((month) => (
                    <div key={month.key} className={historyMonthClass}>
                      <h3 className={historyMonthTitleClass}>{month.label}</h3>
                      <ol className={historyPanelClass}>
                        {month.entries.map((entry) => (
                          <HistoryRow
                            key={historyKey(entry)}
                            entry={entry}
                            lang={lang}
                            profileId={profileId}
                          />
                        ))}
                      </ol>
                    </div>
                  ))}
                </div>
              )}

              {visible.length > limit && (
                <button
                  type="button"
                  className={buttonClass({
                    className: "justify-self-center max-sm:w-full",
                  })}
                  onClick={() => setLimit((value) => value + HISTORY_MORE)}
                  data-ui
                >
                  {tri(lang, "Mostrar mais", "Show more", "Mostrar más")}
                  <ChevronDown size={15} aria-hidden />
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/**
 * A mineral that changed hands: its picture and the amount, in the success
 * colour coming in and the dim one going out, its name in a tooltip and in
 * the picture's text.
 */
function MineralChip({
  mineral,
  amount,
  incoming,
  lang,
}: {
  mineral: MineralKind;
  amount: number;
  incoming: boolean;
  lang: UiLang;
}) {
  const name = mineralName(mineral, lang);
  return (
    <Tooltip label={name}>
      <span
        className={cn(historyChipClass, incoming ? "text-success" : "text-dim")}
      >
        <Image
          src={MINERAL_ART[mineral]}
          alt={name}
          width={16}
          height={16}
          className="size-4 object-contain"
        />
        {incoming ? "+" : "−"}
        {amount.toLocaleString(lang)}
      </span>
    </Tooltip>
  );
}

/** One line of the history: a draw, or minerals changing hands. */
function HistoryRow({
  entry,
  lang,
  profileId,
}: {
  entry: HistoryEntry;
  lang: UiLang;
  profileId: string;
}) {
  if (entry.kind === "grant") {
    const { grant } = entry;
    const name = mineralName(grant.mineral, lang);
    return (
      <li className={historyRowClass}>
        <span
          className={cn(historyTileClass, mineralTileClass)}
          style={mineralTint(grant.mineral)}
          aria-hidden
        >
          <MineralArt
            mineral={grant.mineral}
            className="size-6"
            halo={false}
            pixels={24}
          />
        </span>
        {/* What it drew and when, as a transfer's row names the other
            account; the second line says it was a draw. */}
        <strong className={historyTitleClass}>{name}</strong>
        <RelativeTime
          className={historyTimeClass}
          value={grant.created_at}
          lang={lang}
        />
        <span className={historySubClass}>
          <span className="min-w-0 truncate">
            {tri(lang, "Sorteio", "Draw", "Sorteo")}
          </span>
          <span className={historyChipsClass}>
            <MineralChip
              mineral={grant.mineral}
              amount={1}
              incoming
              lang={lang}
            />
          </span>
        </span>
      </li>
    );
  }

  const { transfer } = entry;
  const outgoing = transfer.sender_id === profileId;
  const username = outgoing
    ? transfer.recipient_username
    : transfer.sender_username;
  const display = outgoing
    ? transfer.recipient_display_name
    : transfer.sender_display_name;
  const avatar = outgoing
    ? transfer.recipient_avatar_url
    : transfer.sender_avatar_url;
  const Arrow = outgoing ? ArrowUpRight : ArrowDownLeft;
  // Received and still wrapped at the top of the wallet.
  const wrapped = !outgoing && transfer.opened_at === null;
  return (
    <li
      className={cn(
        historyRowClass,
        username &&
          "transition-colors duration-(--motion-quick) hover:bg-hover",
      )}
    >
      {/* The other person's face, which says who at a glance where a name
          can be copied, with the direction in a ring over its corner as a
          notification draws what happened. */}
      <span
        className={cn(historyTileClass, "relative border-transparent")}
        aria-hidden
      >
        <Avatar
          person={{
            username,
            display_name: display,
            avatar_url: avatar ?? null,
          }}
          size="lg"
        />
        <span
          className={cn(
            "absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border-2 border-panel",
            outgoing ? "bg-inset text-dim" : "bg-brand text-white",
          )}
        >
          <Arrow size={11} />
        </span>
      </span>
      <strong className={historyTitleClass}>
        {outgoing
          ? tri(lang, "Enviado para ", "Sent to ", "Enviado a ")
          : tri(lang, "Recebido de ", "Received from ", "Recibido de ")}
        {username ? (
          <Link
            className={rowLinkClass}
            href={`/${lang}/u/${username}`}
            data-ui
          >
            {display || `@${username}`}
          </Link>
        ) : (
          tri(lang, "conta removida", "removed account", "cuenta eliminada")
        )}
      </strong>
      <RelativeTime
        className={historyTimeClass}
        value={transfer.created_at}
        lang={lang}
      />
      <span className={historySubClass}>
        <span className="flex min-w-0 items-center gap-1.5">
          {wrapped && (
            <span className={statusPillClass({ tone: "brand" })}>
              {tri(
                lang,
                "Presente fechado",
                "Unopened gift",
                "Regalo sin abrir",
              )}
            </span>
          )}
          <span className={cn("min-w-0 truncate", transfer.note && "text-dim")}>
            {transfer.note
              ? `“${transfer.note}”`
              : outgoing
                ? tri(lang, "Você enviou", "You sent", "Enviaste")
                : tri(lang, "Você recebeu", "You received", "Recibiste")}
          </span>
        </span>
        <span className={historyChipsClass}>
          {(transfer.items ?? []).map((item) => (
            <MineralChip
              key={item.mineral}
              mineral={item.mineral}
              amount={item.amount}
              incoming={!outgoing}
              lang={lang}
            />
          ))}
        </span>
      </span>
    </li>
  );
}
