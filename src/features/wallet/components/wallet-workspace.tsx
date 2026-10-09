"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  History,
  Sparkles,
} from "lucide-react";
import { LoadError } from "@/components/ui/load-error";
import { Tooltip } from "@/components/ui/tooltip";
import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import { RelativeTime } from "@/components/shared/relative-time";
import { IconTile } from "@/components/shared/page-sections";
import { api, settle, isReadAccessFailure } from "@/shared/api/api-client";
import {
  MINERAL_ART,
  MINERAL_TINT,
  mineralName,
  mineralOdds,
  totalWeight,
  type MineralHolding,
  type MineralKind,
} from "@/features/wallet/minerals";
import type { ProfileLevel } from "@/features/profile/profile-level";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Grant = { level: number; mineral: MineralKind; created_at: string };
type Transfer = {
  id: string;
  sender_id: string;
  recipient_id: string;
  note: string | null;
  created_at: string;
  // The names the route actually answers with: the aggregate as `items` and
  // the two accounts as flat columns. A nested shape from the old client
  // once made every ledger row throw and took the page down with it.
  items: { mineral: MineralKind; amount: number }[];
  sender_username: string | null;
  sender_display_name: string | null;
  recipient_username: string | null;
  recipient_display_name: string | null;
};

type Entry =
  | { kind: "grant"; at: string; grant: Grant }
  | { kind: "transfer"; at: string; transfer: Transfer };
type Show = "all" | "grant" | "transfer";

/** How many history rows show before "Mostrar mais". */
const PAGE = 8;

const panel = "rounded-14 border border-line bg-panel";

/** Two decimals at the rare end: ruby is 0.2%, and 0% would read as broken. */
function formatOdds(odds: number) {
  return odds < 1 ? odds.toFixed(2) : odds.toFixed(odds < 10 ? 1 : 0);
}

/** The mineral's art on a soft halo of its own colour. */
function MineralArt({
  mineral,
  size,
  missing = false,
}: {
  mineral: MineralKind;
  size: number;
  missing?: boolean;
}) {
  return (
    <span
      className="relative grid flex-none place-items-center"
      style={{ "--tint": MINERAL_TINT[mineral] } as CSSProperties}
      aria-hidden
    >
      {!missing && (
        <span className="absolute inset-[-18%] rounded-full bg-[radial-gradient(circle,color-mix(in_srgb,var(--tint)_34%,transparent)_0%,transparent_68%)]" />
      )}
      <Image
        className={cn(
          "relative object-contain",
          // Missing is one neutral silhouette, whatever the mineral:
          // brightness(0) removes the art's own luminance so ruby and copper
          // land on the same tone; dark themes lift it, light keeps it dark.
          missing &&
            "opacity-72 brightness-0 invert-72 [[data-theme=light]_&]:opacity-44 [[data-theme=light]_&]:invert-0",
        )}
        src={MINERAL_ART[mineral]}
        alt=""
        width={size}
        height={size}
        style={{ width: size, height: size }}
      />
    </span>
  );
}

/** Where the next level, and so the next draw, stands. */
function NextDraw({
  lang,
  standing,
}: {
  lang: UiLang;
  standing: ProfileLevel;
}) {
  const span = Math.max(1, standing.next_level_at - standing.level_floor);
  const done = Math.min(span, Math.max(0, standing.xp - standing.level_floor));
  const percent = Math.round((done / span) * 100);
  return (
    <section
      className={cn(panel, "flex items-center gap-4 p-4 sm:p-5")}
      aria-label={tri(lang, "Próximo sorteio", "Next draw", "Próximo sorteo")}
    >
      <IconTile icon={Sparkles} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <strong className="text-14 font-semibold text-fg">
            {tri(
              lang,
              `Próximo sorteio no nível ${standing.level + 1}`,
              `Next draw at level ${standing.level + 1}`,
              `Próximo sorteo en el nivel ${standing.level + 1}`,
            )}
          </strong>
          <span className="text-12 text-muted tabular-nums">
            {done.toLocaleString(lang)} / {span.toLocaleString(lang)} XP
          </span>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-inset"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <div
            className="h-full rounded-full bg-brand transition-[width] duration-(--motion-normal) ease-out"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </section>
  );
}

/**
 * The wallet body: the next draw, the collection, and (for its owner) where
 * every mineral came from.
 *
 * Six minerals always show, owned or not: a slot that is still empty is half
 * of what a collection is for. Rarest last, in the order the database ranks
 * them, with the odds it actually draws with.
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
  /** The wallet owner's level history, read with the page. */
  grants: Grant[];
  standing: ProfileLevel | null;
  lang: UiLang;
  profileId: string;
  canClaim: boolean;
}) {
  const [show, setShow] = useState<Show>("all");
  const [limit, setLimit] = useState(PAGE);
  // Null until the first read lands, so the history holds its place with a
  // skeleton instead of appearing after hydration and shoving the page.
  const [grants, setGrants] = useState<Grant[] | null>(
    canClaim ? null : ownerGrants,
  );
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [readError, setReadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const total = totalWeight(holdings);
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
      if (attempt === 0) await settle(api.post<{ data: unknown }>("/minerals"));
      const { data, error } = await settle(
        api.get<{ data: { grants: Grant[]; transfers: Transfer[] } }>(
          "/minerals",
        ),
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
  }, [profileId, canClaim, attempt]);

  const entries = useMemo<Entry[]>(() => {
    const all: Entry[] = [
      ...(grants ?? []).map((grant): Entry => ({
        kind: "grant",
        at: grant.created_at,
        grant,
      })),
      ...transfers.map((transfer): Entry => ({
        kind: "transfer",
        at: transfer.created_at,
        transfer,
      })),
    ];
    return all.sort((a, b) => b.at.localeCompare(a.at));
  }, [grants, transfers]);
  const visible = entries.filter(
    (entry) => show === "all" || entry.kind === show,
  );
  const counts = {
    all: entries.length,
    grant: grants?.length ?? 0,
    transfer: transfers.length,
  };

  return (
    <div className="flex flex-col gap-8">
      {standing && <NextDraw lang={lang} standing={standing} />}

      <section
        className="flex flex-col gap-4"
        aria-labelledby="wallet-collection"
      >
        <header className="flex flex-col gap-1">
          <h2 id="wallet-collection" className="text-17 font-semibold text-fg">
            {tri(lang, "Coleção", "Collection", "Colección")}
          </h2>
          <p className="text-13 text-dim">
            {tri(
              lang,
              "Os seis minérios, do mais comum ao mais raro, com a chance de cada um sair num nível.",
              "The six minerals, from the most common to the rarest, with the chance of each per level.",
              "Los seis minerales, del más común al más raro, con la probabilidad de cada uno por nivel.",
            )}
          </p>
        </header>
        <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {ranked.map((holding, index) => {
            const missing = holding.amount === 0;
            return (
              <li
                key={holding.mineral}
                className={cn(
                  "flex animate-[portal-card-in_260ms_cubic-bezier(0.2,0.8,0.2,1)_both] flex-col items-center gap-3 rounded-14 px-3 pt-6 pb-4 text-center motion-reduce:animate-none",
                  missing
                    ? "border border-dashed border-line-strong"
                    : "border border-line bg-panel",
                )}
                style={{ animationDelay: `${index * 40}ms` }}
              >
                <MineralArt
                  mineral={holding.mineral}
                  size={64}
                  missing={missing}
                />
                <div className="flex flex-col items-center gap-0.5">
                  <strong
                    className={cn(
                      "text-24 leading-none font-[740] tracking-[-0.03em] tabular-nums",
                      missing ? "text-muted" : "text-fg",
                    )}
                  >
                    {holding.amount}
                  </strong>
                  <span
                    className={cn(
                      "text-13 font-semibold",
                      missing ? "text-muted" : "text-dim",
                    )}
                  >
                    {mineralName(holding.mineral, lang)}
                  </span>
                </div>
                <span className="rounded-full bg-inset px-2 py-0.5 text-11 font-medium text-muted tabular-nums">
                  {formatOdds(mineralOdds(holding.weight, total))}
                  {tri(lang, "% por nível", "% per level", "% por nivel")}
                </span>
              </li>
            );
          })}
        </ol>
      </section>

      {canClaim && (
        <section
          className="flex flex-col gap-4"
          aria-labelledby="wallet-history"
        >
          <header className="flex flex-col gap-1">
            <h2 id="wallet-history" className="text-17 font-semibold text-fg">
              {tri(lang, "Histórico", "History", "Historial")}
            </h2>
            <p className="text-13 text-dim">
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
            <div className={cn(panel, "flex flex-col")} aria-busy="true">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="flex items-center gap-3 border-b border-line px-4 py-3.5 last:border-b-0"
                >
                  <span className="skeleton-block size-10 rounded-10" />
                  <span className="flex flex-1 flex-col gap-2">
                    <span className="skeleton-block h-3.5 w-40 rounded-4" />
                    <span className="skeleton-block h-3 w-24 rounded-4" />
                  </span>
                </div>
              ))}
            </div>
          ) : entries.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-14 border border-dashed border-line-strong px-6 py-12 text-center">
              <IconTile icon={History} />
              <strong className="text-15 font-semibold text-fg">
                {tri(
                  lang,
                  "Nada por aqui ainda",
                  "Nothing here yet",
                  "Nada por aquí todavía",
                )}
              </strong>
              <p className="max-w-[420px] text-13 text-dim">
                {tri(
                  lang,
                  "Cada nível que você alcança sorteia um minério, e ele aparece aqui.",
                  "Every level you reach draws a mineral, and it shows up here.",
                  "Cada nivel que alcanzas sortea un mineral, y aparece aquí.",
                )}
              </p>
            </div>
          ) : (
            <>
              <div
                className={tabBarClass()}
                role="tablist"
                aria-label={tri(lang, "Histórico", "History", "Historial")}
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
                    role="tab"
                    aria-selected={show === value}
                    className={tabClass()}
                    onClick={() => {
                      setShow(value);
                      setLimit(PAGE);
                    }}
                    data-ui
                  >
                    {label}
                    <span className={tabCountClass()}>{counts[value]}</span>
                  </button>
                ))}
              </div>
              {visible.length === 0 ? (
                <p className="rounded-14 border border-dashed border-line-strong px-6 py-8 text-center text-13 text-dim">
                  {tri(
                    lang,
                    "Nenhuma transferência ainda. Você pode enviar minérios pelo perfil de outra pessoa.",
                    "No transfers yet. You can send minerals from someone else's profile.",
                    "Ninguna transferencia todavía. Puedes enviar minerales desde el perfil de otra persona.",
                  )}
                </p>
              ) : (
                <ol className={cn(panel, "flex flex-col overflow-hidden")}>
                  {visible.slice(0, limit).map((entry) => (
                    <HistoryRow
                      key={
                        entry.kind === "grant"
                          ? `g${entry.grant.level}`
                          : entry.transfer.id
                      }
                      entry={entry}
                      lang={lang}
                      profileId={profileId}
                    />
                  ))}
                </ol>
              )}
              {visible.length > limit && (
                <button
                  type="button"
                  className="mx-auto inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-10 border border-line bg-panel px-4 text-13 font-semibold text-fg transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover"
                  onClick={() => setLimit((value) => value + PAGE * 2)}
                  data-ui
                >
                  {tri(lang, "Mostrar mais", "Show more", "Mostrar más")}
                  <ChevronDown size={15} aria-hidden />
                </button>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}

/** One line of the history: a level's draw, or minerals changing hands. */
function HistoryRow({
  entry,
  lang,
  profileId,
}: {
  entry: Entry;
  lang: UiLang;
  profileId: string;
}) {
  const row =
    "flex items-center gap-3 border-b border-line px-4 py-3.5 last:border-b-0";
  if (entry.kind === "grant") {
    const { grant } = entry;
    return (
      <li className={row}>
        <span className="grid size-10 flex-none place-items-center rounded-10 bg-inset">
          <MineralArt mineral={grant.mineral} size={24} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <strong className="truncate text-14 font-semibold text-fg">
            {tri(
              lang,
              `${mineralName(grant.mineral, lang)} no nível ${grant.level}`,
              `${mineralName(grant.mineral, lang)} at level ${grant.level}`,
              `${mineralName(grant.mineral, lang)} en el nivel ${grant.level}`,
            )}
          </strong>
          <span className="text-12 text-muted">
            {tri(lang, "Sorteio de nível", "Level draw", "Sorteo de nivel")}
          </span>
        </span>
        <RelativeTime
          className="flex-none text-12 text-muted"
          value={grant.created_at}
          lang={lang}
        />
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
  const Arrow = outgoing ? ArrowUpRight : ArrowDownLeft;
  return (
    <li className={cn(row, "flex-wrap sm:flex-nowrap")}>
      <span
        className={cn(
          "grid size-10 flex-none place-items-center rounded-10",
          outgoing ? "bg-inset text-dim" : "bg-brand-wash text-brand-bright",
        )}
        aria-hidden
      >
        <Arrow size={18} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="truncate text-14 font-semibold text-fg">
          {outgoing
            ? tri(lang, "Enviado para ", "Sent to ", "Enviado a ")
            : tri(lang, "Recebido de ", "Received from ", "Recibido de ")}
          {username ? (
            <Link
              className="text-brand-bright no-underline hover:underline"
              href={`/${lang}/u/${username}`}
              data-ui
            >
              {display || `@${username}`}
            </Link>
          ) : (
            tri(lang, "conta removida", "removed account", "cuenta eliminada")
          )}
        </strong>
        {transfer.note ? (
          <span className="truncate text-12 text-dim">“{transfer.note}”</span>
        ) : (
          <span className="text-12 text-muted">
            {tri(lang, "Transferência", "Transfer", "Transferencia")}
          </span>
        )}
      </span>
      <span className="flex flex-none items-center gap-3 max-sm:w-full max-sm:justify-between max-sm:pl-13">
        <span className="flex items-center gap-1.5">
          {(transfer.items ?? []).map((item) => (
            <Tooltip key={item.mineral} label={mineralName(item.mineral, lang)}>
              <span className="inline-flex items-center gap-1 rounded-full bg-inset py-0.5 pr-2 pl-1 text-12 font-semibold text-fg tabular-nums">
                <Image
                  src={MINERAL_ART[item.mineral]}
                  alt={mineralName(item.mineral, lang)}
                  width={16}
                  height={16}
                  style={{ width: 16, height: 16 }}
                />
                {outgoing ? "−" : "+"}
                {item.amount}
              </span>
            </Tooltip>
          ))}
        </span>
        <RelativeTime
          className="text-12 text-muted"
          value={transfer.created_at}
          lang={lang}
        />
      </span>
    </li>
  );
}
