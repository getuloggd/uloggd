import { randomUUID } from "node:crypto";

/**
 * Finished share images, shared by every worker of every replica.
 *
 * A link previewer asks for a card, and a card costs reads, picture fetches
 * and a render. Each web worker used to keep its own copies (the drawn PNG,
 * the card's data with its pictures inside, the source pictures), so two
 * replicas of two workers drew every card four times an hour and held it
 * four times in memory. This keeps the finished bytes once, in Redis, and
 * nothing in the process but the renders still running.
 *
 * What the store holds is a cache: losing it costs a render, never a wrong
 * card. Nothing here is once-only work either, since drawing a card twice is
 * harmless, so the lease only spares the fleet the duplicate renders when a
 * link is pasted in a busy chat and every member's client asks at once: the
 * worker that creates the lease draws, the others look for its result for a
 * few seconds, and draw it themselves if it never comes.
 */

/** Where the finished bytes live (Redis in production; see the Redis store). */
export type ShareImageStore = {
  read(member: string): Promise<Buffer | null>;
  /** False when the store refused it: over its budget, or Redis near full. */
  write(member: string, value: Buffer, ttlMs: number): Promise<boolean>;
  claim(member: string, token: string, ttlMs: number): Promise<boolean>;
  release(member: string, token: string): Promise<void>;
};

export type ShareImage = {
  bytes: Buffer;
  /**
   * A card that is not the real one: the plain card drawn for a subject that
   * could not be read, or a card drawn without a picture it should have had.
   * Kept for a minute rather than for its kind's hours, so a bad minute of
   * an image host never sticks.
   */
  brief: boolean;
};

/** A render may hand back the real card later, to replace a fallback. */
export type RenderedImage = ShareImage & {
  later?: Promise<ShareImage | null>;
};

const BRIEF = 1;

/** One flags byte, then the image. */
export function packShareImage(image: ShareImage) {
  return Buffer.concat([Buffer.from([image.brief ? BRIEF : 0]), image.bytes]);
}

export function unpackShareImage(value: Buffer): ShareImage | null {
  if (value.length < 2) return null;
  return { brief: (value[0] & BRIEF) !== 0, bytes: value.subarray(1) };
}

export function createShareImageCache({
  store,
  briefSeconds = 60,
  leaseMs = 10_000,
  waitMs = 4_000,
  pollMs = 100,
  maxPending = 64,
  now = Date.now,
  sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms)),
  token = randomUUID,
  warn = (message: string) => console.warn(message),
}: {
  store: ShareImageStore | null;
  briefSeconds?: number;
  leaseMs?: number;
  waitMs?: number;
  pollMs?: number;
  maxPending?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  token?: () => string;
  warn?: (message: string) => void;
}) {
  // Renders in progress in this process, so concurrent requests for one card
  // share one render. Promises, not images: an entry leaves when its render
  // settles, a failed one included, so nothing is kept and no failure is
  // remembered.
  const pending = new Map<string, Promise<ShareImage>>();
  // One line a minute while the store fails, not one per request.
  let quietUntil = 0;
  function complain(what: string) {
    if (now() < quietUntil) return;
    quietUntil = now() + 60_000;
    warn(`[og] the share image store failed to ${what}; drawing without it`);
  }

  async function read(member: string) {
    if (!store) return null;
    try {
      const value = await store.read(member);
      return value ? unpackShareImage(value) : null;
    } catch {
      complain("read");
      return null;
    }
  }

  /** True when held, false when somebody else holds it, null without a store. */
  async function claim(member: string, id: string) {
    if (!store) return null;
    try {
      return await store.claim(member, id, leaseMs);
    } catch {
      complain("lease");
      return null;
    }
  }

  async function keep(member: string, image: ShareImage, seconds: number) {
    if (!store) return;
    try {
      await store.write(
        member,
        packShareImage(image),
        (image.brief ? Math.min(briefSeconds, seconds) : seconds) * 1000,
      );
    } catch {
      complain("write");
    }
  }

  async function renderAndKeep(
    member: string,
    seconds: number,
    render: () => Promise<RenderedImage>,
  ) {
    // A render that throws stores nothing: the next request tries again.
    const rendered = await render();
    const image = { bytes: rendered.bytes, brief: rendered.brief };
    await keep(member, image, seconds);
    // Written after the fallback above, so the real card is what stays.
    rendered.later?.then(
      (late) => (late ? keep(member, late, seconds) : undefined),
      () => undefined,
    );
    return image;
  }

  async function produce(
    member: string,
    seconds: number,
    render: () => Promise<RenderedImage>,
  ): Promise<ShareImage> {
    const id = token();
    let held = await claim(member, id);
    if (held === false) {
      const until = now() + waitMs;
      while (now() < until) {
        await sleep(pollMs);
        const image = await read(member);
        if (image) return image;
        // The holder went away without leaving a card (it died, or the store
        // refused the write): whoever takes the lease next draws it.
        held = await claim(member, id);
        if (held !== false) break;
      }
    }
    try {
      if (held) {
        // The lease may have been free because its holder had just finished.
        const image = await read(member);
        if (image) return image;
      }
      return await renderAndKeep(member, seconds, render);
    } finally {
      if (held && store)
        await store.release(member, id).catch(() => complain("release"));
    }
  }

  return {
    /**
     * The stored card when there is one; otherwise one render across the
     * fleet, kept for `seconds` (a brief card for a minute at most).
     */
    async get(
      member: string,
      seconds: number,
      render: () => Promise<RenderedImage>,
    ): Promise<ShareImage> {
      const stored = await read(member);
      if (stored) return stored;
      const running = pending.get(member);
      if (running) return running;
      const work = produce(member, seconds, render).finally(() => {
        if (pending.get(member) === work) pending.delete(member);
      });
      // Bounded, like the map it replaces: past it, a request simply renders.
      if (pending.size < maxPending) pending.set(member, work);
      return work;
    },
  };
}
