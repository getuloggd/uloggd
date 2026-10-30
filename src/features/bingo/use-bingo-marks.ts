"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { api, ApiError } from "@/shared/api/api-client";

/**
 * How the saving of a signed-in reader's marks stands: nothing on its way,
 * on its way, refused, or refused for marking too much too fast (the
 * database's `bingo_mark` limit).
 */
export type BingoMarksSave = "idle" | "saving" | "failed" | "limited";

/** A visitor's marks on one card, in this browser. */
const storageKey = (listId: string) => `uloggd:bingo-marks:${listId}`;

const listeners = new Set<() => void>();

/** Told of a visitor's marks changing here, or in another tab. */
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readStored(listId: string) {
  try {
    return window.localStorage.getItem(storageKey(listId)) ?? "";
  } catch {
    // Storage switched off (a private window, a full quota): no marks.
    return "";
  }
}

function writeStored(listId: string, ids: readonly string[]) {
  try {
    if (ids.length)
      window.localStorage.setItem(storageKey(listId), JSON.stringify(ids));
    else window.localStorage.removeItem(storageKey(listId));
  } catch {
    // Not kept, as above; the marks still change for this visit.
  }
  for (const listener of listeners) listener();
}

function parseStored(raw: string): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string")
      : [];
  } catch {
    return [];
  }
}

/** How long marking waits for the next change before it is sent. */
const SEND_AFTER_MS = 450;

/**
 * The reader's own marks on a bingo card, by item id: every reader marks
 * their own card, and nobody else sees it.
 *
 * - Signed in, they are the account's (`list_bingo_marks`): the page draws
 *   them from the list's read (`viewer_marks`), each change is shown at once
 *   and the whole set is sent a moment after the last one
 *   (`PUT /lists/{id}/marks`), one request at a time, the newest set sent
 *   again when it changed while one was on its way. A refusal keeps the
 *   marks on screen and says so, with a way to send them again.
 * - Signed out, they are this browser's, in local storage per card. They are
 *   read once the page is in the browser (`useSyncExternalStore`, whose
 *   server answer is no marks), so the server's drawing and the first one in
 *   the browser agree, and only the stamps change after: nothing moves.
 *
 * `cardIds` are the items on the card now: a mark on a game taken off is
 * neither shown nor sent (the database would refuse the whole set).
 */
export function useBingoMarks({
  listId,
  signedIn,
  initial,
  cardIds,
}: {
  listId: string;
  signedIn: boolean;
  /** The signed-in reader's marks, as the list's read returned them. */
  initial: readonly string[];
  cardIds: ReadonlySet<string>;
}) {
  const router = useRouter();
  const raw = useSyncExternalStore(
    subscribe,
    () => (signedIn ? "" : readStored(listId)),
    () => "",
  );
  const stored = useMemo(() => new Set(parseStored(raw)), [raw]);

  const [own, setOwn] = useState(() => new Set(initial));
  const [seen, setSeen] = useState(initial);
  const [save, setSave] = useState<BingoMarksSave>("idle");
  // A newer read of the list (the page asked for again): its marks are the
  // account's, unless the reader has changed theirs since and they are not
  // all sent, in which case the screen is newer than the read.
  if (initial !== seen) {
    setSeen(initial);
    if (save === "idle") setOwn(new Set(initial));
  }

  const marks = signedIn ? own : stored;

  // What sending needs between renders: the newest set, a count of changes
  // (so a send knows whether the screen moved on while it was out), the
  // timer, and whether a send is on its way.
  const latest = useRef<ReadonlySet<string>>(own);
  const version = useRef(0);
  const timer = useRef<number | null>(null);
  const sending = useRef(false);
  const ids = useRef(cardIds);
  useEffect(() => {
    ids.current = cardIds;
  }, [cardIds]);

  async function send() {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (sending.current) return;
    sending.current = true;
    const sent = version.current;
    const body = [...latest.current].filter((id) => ids.current.has(id));
    try {
      await api.put(`/lists/${listId}/marks`, { item_ids: body });
      sending.current = false;
      if (version.current !== sent) return void send();
      setSave("idle");
    } catch (error) {
      sending.current = false;
      if (version.current !== sent) return void send();
      // A game taken off the card since the page was drawn: the page is
      // asked for again, and the marks start from the account's.
      if (error instanceof ApiError && error.extra.reason === "not_on_card") {
        setSave("idle");
        router.refresh();
        return;
      }
      setSave(
        error instanceof ApiError && error.status === 429
          ? "limited"
          : "failed",
      );
    }
  }

  // Leaving the page with a change not sent yet sends it now, once.
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  useEffect(
    () => () => {
      if (timer.current === null) return;
      window.clearTimeout(timer.current);
      timer.current = null;
      void sendRef.current();
    },
    [],
  );

  /** Replaces the reader's marks with `next`. */
  function change(next: ReadonlySet<string>) {
    const kept = [...next].filter((id) => cardIds.has(id));
    if (!signedIn) {
      writeStored(listId, kept);
      return;
    }
    const set = new Set(kept);
    setOwn(set);
    latest.current = set;
    version.current += 1;
    setSave("saving");
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void send(), SEND_AFTER_MS);
  }

  return {
    /** The item ids the reader marked, on this card. */
    marks,
    save,
    /** Marks a game, or takes its mark off. */
    toggle(itemId: string) {
      const next = new Set(marks);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      change(next);
    },
    /** Adds these to the marks ("Marcar os que joguei"). */
    add(itemIds: readonly string[]) {
      change(new Set([...marks, ...itemIds]));
    },
    /** Sends the marks again after a refusal. */
    retry() {
      setSave("saving");
      void send();
    },
  };
}
