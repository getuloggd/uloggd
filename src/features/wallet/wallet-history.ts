import type { MineralKind } from "@/features/wallet/minerals";
import type { UiLang } from "@/shared/i18n/ui-text";
import { localFormatter } from "@/shared/utils/dates";

/**
 * The wallet's history and odds, worked out without React, so the page, its
 * placeholder and the unit tests read one answer. A plain module.
 */

/**
 * A draw: one mineral, and when. `level` is the ledger's key (one draw per
 * threshold of the points the database keeps behind the scenes), read as
 * the row's identity and never shown.
 */
export type WalletGrant = {
  level: number;
  mineral: MineralKind;
  created_at: string;
};

/** Minerals changing hands, as `/minerals` answers with it. */
export type WalletTransfer = {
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
  // Since 0146. Optional, so an answer from the build before still reads.
  /** When the recipient unwrapped it; null while it waits as a gift. */
  opened_at?: string | null;
  /** The sender proved it was them (a large send). */
  confirmed?: boolean;
  sender_avatar_url?: string | null;
  recipient_avatar_url?: string | null;
};

export type HistoryEntry =
  | { kind: "grant"; at: string; grant: WalletGrant }
  | { kind: "transfer"; at: string; transfer: WalletTransfer };

/**
 * What arrived and was not unwrapped yet, oldest first, so the wallet hands
 * the gifts over in the order they came. Only what the owner received: a
 * send of their own is never a gift to them. An answer without `opened_at`
 * (the build before 0146) has no gifts at all.
 */
export function closedGifts(transfers: WalletTransfer[], profileId: string) {
  return transfers
    .filter(
      (transfer) =>
        transfer.recipient_id === profileId && transfer.opened_at === null,
    )
    .sort((a, b) => moment(a.created_at) - moment(b.created_at));
}

/** What the history shows: everything, the draws, or the transfers. */
export type HistoryFilter = "all" | "grant" | "transfer";

/** How many history rows show before "Mostrar mais", and how many it adds. */
export const HISTORY_PAGE = 8;
export const HISTORY_MORE = HISTORY_PAGE * 2;

/** When an entry happened, as a number to sort by (0 when unreadable). */
function moment(at: string) {
  const time = Date.parse(at);
  return Number.isNaN(time) ? 0 : time;
}

/**
 * Draws and transfers in one list, newest first. By the time itself rather
 * than the string: the two come from different queries and the same instant
 * can be written with more or fewer digits of a second.
 */
export function historyEntries(
  grants: WalletGrant[] | null,
  transfers: WalletTransfer[],
): HistoryEntry[] {
  const all: HistoryEntry[] = [
    ...(grants ?? []).map((grant): HistoryEntry => ({
      kind: "grant",
      at: grant.created_at,
      grant,
    })),
    ...transfers.map((transfer): HistoryEntry => ({
      kind: "transfer",
      at: transfer.created_at,
      transfer,
    })),
  ];
  return all.sort((a, b) => moment(b.at) - moment(a.at));
}

export function filterHistory(entries: HistoryEntry[], show: HistoryFilter) {
  return show === "all"
    ? entries
    : entries.filter((entry) => entry.kind === show);
}

/** The count beside each filter. */
export function historyCounts(
  grants: WalletGrant[] | null,
  transfers: WalletTransfer[],
): Record<HistoryFilter, number> {
  const grant = grants?.length ?? 0;
  return { all: grant + transfers.length, grant, transfer: transfers.length };
}

/** A row's key: a draw's ledger key, a transfer's own id. */
export function historyKey(entry: HistoryEntry) {
  return entry.kind === "grant" ? `g${entry.grant.level}` : entry.transfer.id;
}

export type HistoryMonth = {
  /** `2026-10`, unique per month and stable across languages. */
  key: string;
  /** "Outubro de 2026", "October 2026", "Octubre de 2026". */
  label: string;
  entries: HistoryEntry[];
};

/**
 * The entries under the month they happened in, in the reader's own time
 * zone (`localFormatter`: a draw and a transfer are moments that happened).
 * The history is read and drawn in the browser after the page arrives, so
 * the zone is the reader's, never the server's. The order of the entries is
 * kept, so the months come newest first too.
 */
export function historyMonths(
  entries: HistoryEntry[],
  lang: UiLang,
): HistoryMonth[] {
  const labelFormat = localFormatter(lang, "monthYear");
  const months: HistoryMonth[] = [];
  for (const entry of entries) {
    const date = new Date(moment(entry.at));
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const last = months.at(-1);
    if (last?.key === key) {
      last.entries.push(entry);
      continue;
    }
    const label = labelFormat.format(date);
    months.push({
      key,
      label: label.charAt(0).toLocaleUpperCase(lang) + label.slice(1),
      entries: [entry],
    });
  }
  return months;
}

/**
 * The chance of a mineral, as a percentage written in the reader's
 * language: two decimals at the rare end (ruby is 0,20%, and 0% would read
 * as broken), one under 10%, none above. `toFixed` wrote "8.0%" in
 * Portuguese.
 */
export function formatOdds(odds: number, lang: UiLang) {
  const digits = odds < 1 ? 2 : odds < 10 ? 1 : 0;
  return `${odds.toLocaleString(lang, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

/**
 * An odds bar's width, in percent of the likeliest mineral's: as the list
 * statistics draw their bars, against the longest one, never under 3% so
 * the rarest still shows, never past the whole.
 */
export function oddsBarPercent(odds: number, peak: number) {
  if (peak <= 0) return 3;
  return Math.min(100, Math.max(3, Math.round((odds / peak) * 100)));
}

/**
 * How near the next draw is, as a whole percentage: floored, and never 100
 * before the draw has happened, so the figure never says done when it is
 * not. The bar is drawn at the same figure, so the two always agree.
 */
export function drawPercent(position: { progress: number }) {
  return Math.min(99, Math.max(0, Math.floor(position.progress * 100)));
}
