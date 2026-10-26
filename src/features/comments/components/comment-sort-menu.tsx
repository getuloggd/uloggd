"use client";

import {
  ArrowDownUp,
  Check,
  ChevronDown,
  Clock,
  Heart,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import {
  DEFAULT_REPLY_SORT,
  isReplySort,
  REPLY_SORTS,
  type ReplySort,
} from "@/features/comments/comment-tree";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  commentSortTitleClass,
  commentSortTriggerClass,
} from "./comment-page-classes";

/**
 * The order of a comment's replies, Twitter's "Ordenar respostas": a menu
 * with its title and the three orders, the chosen one ticked in the accent.
 * The order itself is plain logic (`compareReplies` in `comment-tree.ts`),
 * so an item's thread can take the same control later.
 *
 * The choice is kept on this browser for each reader (a visitor is one
 * reader), read without a second render and without a server/client
 * mismatch: the server, and a browser that refuses storage, draw the
 * default; a refused write lasts the page.
 */

const SORT_KEY = "uloggd:comment-reply-sort";
const SORT_EVENT = "uloggd:comment-reply-sort";

/**
 * A choice the browser refused to keep. It is read before storage: a
 * browser can refuse a write and still answer reads (storage full, an old
 * Safari's private window), and storage then holds nothing, or an older
 * choice, which would undo the reader's pick at once.
 */
const memory = new Map<string, ReplySort>();

const keyFor = (viewerId: string | null) =>
  `${SORT_KEY}:${viewerId ?? "visitor"}`;

/** The reader's kept order (`viewerId` null for a visitor), or the default. */
export function readReplySort(viewerId: string | null): ReplySort {
  const key = keyFor(viewerId);
  const refused = memory.get(key);
  if (refused) return refused;
  try {
    const stored = window.localStorage.getItem(key);
    return isReplySort(stored) ? stored : DEFAULT_REPLY_SORT;
  } catch {
    return DEFAULT_REPLY_SORT;
  }
}

/** Keeps the reader's order, and tells this tab's pages. */
export function keepReplySort(viewerId: string | null, sort: ReplySort) {
  const key = keyFor(viewerId);
  try {
    window.localStorage.setItem(key, sort);
    // Kept, so storage answers again, and a choice made in another tab
    // reaches this one.
    memory.delete(key);
  } catch {
    memory.set(key, sort);
  }
  window.dispatchEvent(new Event(SORT_EVENT));
}

function subscribeSort(changed: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key?.startsWith(SORT_KEY)) changed();
  };
  window.addEventListener("storage", storage);
  window.addEventListener(SORT_EVENT, changed);
  return () => {
    window.removeEventListener("storage", storage);
    window.removeEventListener(SORT_EVENT, changed);
  };
}

const serverSort = () => DEFAULT_REPLY_SORT;

/** The reader's order for the replies, and the way to change it. */
export function useReplySort(viewerId: string | null) {
  const sort = useSyncExternalStore(
    subscribeSort,
    () => readReplySort(viewerId),
    serverSort,
  );
  const choose = useCallback(
    (next: ReplySort) => keepReplySort(viewerId, next),
    [viewerId],
  );
  return [sort, choose] as const;
}

/** An order's name, in the trigger and in the menu. */
export function replySortLabel(sort: ReplySort, lang: UiLang) {
  switch (sort) {
    case "relevant":
      return tri(lang, "Relevantes", "Relevant", "Relevantes");
    case "recent":
      return tri(lang, "Recentes", "Recent", "Recientes");
    case "liked":
      return tri(lang, "Mais curtidas", "Most liked", "Más gustadas");
  }
}

const SORT_ICONS: Record<ReplySort, LucideIcon> = {
  relevant: Sparkles,
  recent: Clock,
  liked: Heart,
};

export function CommentSortMenu({
  value,
  onChange,
  lang,
}: {
  value: ReplySort;
  onChange: (next: ReplySort) => void;
  lang: UiLang;
}) {
  const title = tri(
    lang,
    "Ordenar respostas",
    "Sort replies",
    "Ordenar respuestas",
  );
  const current = replySortLabel(value, lang);
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-ui
          data-comment-sort=""
          className={commentSortTriggerClass}
          // The order's name is on screen; the name says what it orders.
          aria-label={`${title}: ${current}`}
        >
          <ArrowDownUp size={14} aria-hidden />
          <span className="truncate">{current}</span>
          <ChevronDown size={13} aria-hidden />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="min-w-52">
          <DropdownMenu.Label className={commentSortTitleClass}>
            {title}
          </DropdownMenu.Label>
          <DropdownMenu.RadioGroup
            value={value}
            aria-label={title}
            onValueChange={(next: unknown) => {
              if (isReplySort(next)) onChange(next);
            }}
          >
            {REPLY_SORTS.map((option) => {
              const Icon = SORT_ICONS[option];
              return (
                <DropdownMenu.RadioItem
                  key={option}
                  value={option}
                  closeOnClick
                  className="data-checked:text-fg"
                >
                  <Icon size={15} aria-hidden />
                  {/* In a span, so the tick is the row's last element and
                      the menu's rule puts it at the end. */}
                  <span>{replySortLabel(option, lang)}</span>
                  {option === value && (
                    <Check
                      size={15}
                      aria-hidden
                      className="text-brand-bright"
                    />
                  )}
                </DropdownMenu.RadioItem>
              );
            })}
          </DropdownMenu.RadioGroup>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
