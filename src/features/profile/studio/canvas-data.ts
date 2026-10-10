"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import type {
  BlockOf,
  BlockType,
} from "@/features/profile/layout/layout-blocks";
import {
  blockRequests,
  requestKey,
  shapeBlockData,
  type BlockDataMap,
  type BlockRequest,
  type ProfileBundle,
} from "@/features/profile/layout/block-data";
import { readBlockRequestInBrowser } from "@/features/profile/components/layout/read-block-in-browser";

/**
 * The canvas's block data: the renderer's requests and shaping, with one
 * answer per request for the whole editing session.
 *
 * The renderer's own hook keeps answers per mounted block, which suits a page
 * that mounts once. The canvas remounts blocks all the time (a block moved to
 * another column, a removal undone, the preview switched) and would ask again
 * and flash a skeleton each time. Here an answer belongs to its request, so a
 * block asks only when what it reads changes: a new source or count, never a
 * new title, and two blocks reading the same thing share one answer. What is
 * drawn is still `shapeBlockData`, the public page's own step.
 */

type Entry =
  | { state: "loading"; n: number }
  | { state: "ready"; n: number; value: unknown }
  | { state: "error"; n: number; error: unknown };

export class CanvasReads {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private n = 0;

  constructor(
    private readonly read: (
      request: BlockRequest,
    ) => Promise<unknown> = readBlockRequestInBrowser,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private set(key: string, entry: Entry) {
    this.entries.set(key, entry);
    for (const listener of this.listeners) listener();
  }

  entry(request: BlockRequest) {
    return this.entries.get(requestKey(request));
  }

  /** Sends the requests nobody has sent yet. */
  request(requests: readonly BlockRequest[]) {
    for (const request of requests) {
      const key = requestKey(request);
      if (this.entries.has(key)) continue;
      this.set(key, { state: "loading", n: ++this.n });
      this.read(request).then(
        (value) => this.set(key, { state: "ready", n: ++this.n, value }),
        (error: unknown) =>
          this.set(
            key,
            // An optional read that fails is an answer of nothing, as on the
            // public page.
            request.optional
              ? { state: "ready", n: ++this.n, value: null }
              : { state: "error", n: ++this.n, error },
          ),
      );
    }
  }

  /** Asks again for the requests that failed. */
  retry(requests: readonly BlockRequest[]) {
    for (const request of requests) {
      const key = requestKey(request);
      if (this.entries.get(key)?.state === "error") this.entries.delete(key);
    }
    this.request(requests);
  }

  /** A string that changes exactly when one of these answers does. */
  signature(requests: readonly BlockRequest[]) {
    return requests
      .map((request) => this.entries.get(requestKey(request))?.n ?? 0)
      .join(",");
  }
}

export type CanvasData = {
  /** What the blocks read with: the owner's own, as the page read it. */
  bundle: ProfileBundle;
  reads: CanvasReads;
  /**
   * What the blocks are drawn with: while editing, the owner's without their
   * links out of the editor; in the preview, a visitor's, so the owner's own
   * controls are gone and a visitor's (Follow) are there, inert.
   */
  views: { editing: ProfileBundle; preview: ProfileBundle };
};

export const CanvasDataContext = createContext<CanvasData | null>(null);

export type CanvasBlockData<T extends BlockType> =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  /** `data` null: nothing to show, which the public page leaves out. */
  | { status: "ready"; data: BlockDataMap[T] | null };

export type CanvasRead<T> =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "ready"; value: T };

/**
 * One read through the session's cache, for the panels' pickers: the owner's
 * screenshots and list folders are asked once however often a block that
 * uses them is selected again.
 */
export function useCanvasRead<T>(request: BlockRequest): CanvasRead<T> {
  const context = useContext(CanvasDataContext);
  if (!context) throw new Error("useCanvasRead outside the studio");
  const { reads } = context;
  const key = requestKey(request);
  const requests = useMemo(
    () => [request],
    // The key is the request; a new object for the same read is the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );
  useEffect(() => reads.request(requests), [reads, requests]);
  useSyncExternalStore(
    reads.subscribe,
    () => reads.signature(requests),
    () => "",
  );
  const entry = reads.entry(requests[0]);
  if (!entry || entry.state === "loading") return { status: "loading" };
  if (entry.state === "error")
    return { status: "error", retry: () => reads.retry(requests) };
  return { status: "ready", value: entry.value as T };
}

export function useCanvasBlockData<T extends BlockType>(
  block: BlockOf<T>,
): CanvasBlockData<T> {
  const context = useContext(CanvasDataContext);
  if (!context) throw new Error("useCanvasBlockData outside the canvas");
  const { bundle, reads } = context;
  const named = useMemo(
    () => Object.entries(blockRequests(block, bundle)),
    [block, bundle],
  );
  const requests = useMemo(() => named.map(([, request]) => request), [named]);

  // A title edit makes new request objects for the same reads; the cache
  // knows them by key and sends nothing.
  useEffect(() => reads.request(requests), [reads, requests]);

  const signature = useSyncExternalStore(
    reads.subscribe,
    () => reads.signature(requests),
    () => "",
  );

  return useMemo((): CanvasBlockData<T> => {
    // The signature stands for the answers below; reading it here keeps the
    // shape in step with them.
    void signature;
    const entries = requests.map((request) => reads.entry(request));
    if (entries.some((entry) => entry?.state === "error"))
      return { status: "error", retry: () => reads.retry(requests) };
    if (entries.some((entry) => !entry || entry.state === "loading"))
      return { status: "loading" };
    const answers = Object.fromEntries(
      named.map(([name], index) => {
        const entry = entries[index];
        return [name, entry?.state === "ready" ? entry.value : null];
      }),
    );
    return { status: "ready", data: shapeBlockData(block, answers, bundle) };
  }, [block, bundle, named, reads, requests, signature]);
}
