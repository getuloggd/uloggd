"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import type {
  BlockOf,
  BlockType,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import type { ImageSource } from "@/features/profile/layout/profile-layout";
import {
  achievementsRequest,
  blockRequests,
  imageSourceRequest,
  layoutBackgrounds,
  requestKey,
  shapeAchievements,
  shapeBlockData,
  shapeImageSource,
  type BlockDataMap,
  type BlockRequest,
  type IdentityAchievements,
  type ProfileBundle,
  type ResolvedImage,
} from "@/features/profile/layout/block-data";
import type { ResolvedImages } from "@/features/profile/components/layout/layout-grid";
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
  /** The document's background images, resolved (`useLayoutBackgroundImages`). */
  images: ResolvedImages;
};

/**
 * The images behind the document's backgrounds, as the public renderer
 * resolves them before its first pass, but through the session's cache: a
 * layout media needs no read (the bundle holds it), a screenshot or a cover
 * is asked once and kept. A spoiler is not drawn as a background, as on the
 * public page.
 */
export function useLayoutBackgroundImages(
  layout: ProfileLayout,
  bundle: ProfileBundle,
  reads: CanvasReads,
): ResolvedImages {
  // Keyed by the images the document names, not by the document: an edit
  // that touches no background keeps the same map, so the canvas's context
  // (and with it every block that reads it) does not change on a keystroke.
  const backgrounds = layoutBackgrounds(layout);
  const sourceKey = [...new Set(backgrounds.map(({ key }) => key))].join("|");
  const sources = useMemo(
    () => {
      const found = new Map<string, ImageSource>();
      for (const { key, background } of backgrounds)
        if (background.media) found.set(key, background.media);
      return found;
    },
    // The key stands for the backgrounds' images.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sourceKey],
  );
  const requests = useMemo(
    () =>
      [...sources].flatMap(([key, source]) => {
        const request = imageSourceRequest(source, bundle);
        return request ? [{ key, request }] : [];
      }),
    [sources, bundle],
  );
  const only = useMemo(
    () => requests.map(({ request }) => request),
    [requests],
  );
  useEffect(() => reads.request(only), [reads, only]);
  const signature = useSyncExternalStore(
    reads.subscribe,
    () => reads.signature(only),
    () => "",
  );
  return useMemo(() => {
    void signature;
    const resolved = new Map<string, ResolvedImage>();
    for (const [key, source] of sources) {
      const asked = requests.find((one) => one.key === key);
      const entry = asked ? reads.entry(asked.request) : undefined;
      const answer = entry?.state === "ready" ? entry.value : null;
      const image = shapeImageSource(source, answer, bundle);
      if (image && !image.veiled) resolved.set(key, image);
    }
    return resolved;
  }, [bundle, reads, requests, signature, sources]);
}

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

type Shaped<D> =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "ready"; data: D | null };

/**
 * The shared half of the two hooks below: the named requests sent through
 * the cache, and their answers shaped once every one has landed.
 */
function useShapedReads<D>(
  named: [string, BlockRequest][],
  shape: (answers: Record<string, unknown>) => D | null,
): Shaped<D> {
  const context = useContext(CanvasDataContext);
  if (!context) throw new Error("useCanvasBlockData outside the canvas");
  const { reads } = context;
  const requests = useMemo(() => named.map(([, request]) => request), [named]);

  // A title edit makes new request objects for the same reads; the cache
  // knows them by key and sends nothing.
  useEffect(() => reads.request(requests), [reads, requests]);

  const signature = useSyncExternalStore(
    reads.subscribe,
    () => reads.signature(requests),
    () => "",
  );

  return useMemo((): Shaped<D> => {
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
    return { status: "ready", data: shape(answers) };
  }, [named, reads, requests, shape, signature]);
}

export function useCanvasBlockData<T extends BlockType>(
  block: BlockOf<T>,
): CanvasBlockData<T> {
  const context = useContext(CanvasDataContext);
  if (!context) throw new Error("useCanvasBlockData outside the canvas");
  const { bundle } = context;
  const named = useMemo(
    () => Object.entries(blockRequests(block, bundle)),
    [block, bundle],
  );
  const shape = useCallback(
    (answers: Record<string, unknown>) =>
      shapeBlockData(block, answers, bundle),
    [block, bundle],
  );
  return useShapedReads(named, shape);
}

/**
 * The header's achievements strip on the canvas: the badge block's own
 * request through the session's cache (one answer for both), shaped as the
 * public renderer shapes it. Null while it loads and when there is nothing
 * to show: the header draws without it, as on the public page.
 */
export function useCanvasAchievements(): IdentityAchievements | null {
  const context = useContext(CanvasDataContext);
  if (!context) throw new Error("useCanvasAchievements outside the canvas");
  const { bundle } = context;
  const named = useMemo((): [string, BlockRequest][] => {
    const request = achievementsRequest(bundle);
    return request ? [["badges", request]] : [];
  }, [bundle]);
  const shape = useCallback(
    (answers: Record<string, unknown>) =>
      shapeAchievements(answers.badges ?? null, bundle),
    [bundle],
  );
  const state = useShapedReads(named, shape);
  return state.status === "ready" ? state.data : null;
}
