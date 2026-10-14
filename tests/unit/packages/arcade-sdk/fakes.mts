/**
 * Small stand-ins for the browser objects the Arcade SDK and the player's
 * bridge touch: an event target for windows and documents, a frame window
 * that records what is posted to it, and a way to wait for MessagePort
 * deliveries, which Node makes on later turns of the event loop.
 *
 * MessageChannel itself is real: Node ships the same structured-clone ports.
 */

type Listener = (event: never) => void;

export class FakeEventTarget {
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])])
      (listener as (event: unknown) => void)(event);
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

export type Posted = { message: unknown; origin: string; transfer?: unknown[] };

/** A frame's window, or a game's parent: records every postMessage. */
export class FakeFrameWindow {
  readonly posted: Posted[] = [];

  postMessage(message: unknown, origin: string, transfer?: unknown[]): void {
    this.posted.push({ message, origin, transfer });
  }
}

/** Waits for MessagePort messages and promise chains to land. */
export async function settle(turns = 12): Promise<void> {
  for (let i = 0; i < turns; i++)
    await new Promise((resolve) => setImmediate(resolve));
}

/** One end of a MessageChannel, with an inbox. */
export function endpoint(port: MessagePort) {
  const inbox: unknown[] = [];
  port.onmessage = (event: MessageEvent) => inbox.push(event.data);
  return {
    port,
    inbox,
    send: (message: unknown) => port.postMessage(message),
    close: () => port.close(),
    /** The messages with this opcode. */
    of: (opcode: number) =>
      inbox.filter(
        (message) => Array.isArray(message) && message[0] === opcode,
      ),
  };
}
