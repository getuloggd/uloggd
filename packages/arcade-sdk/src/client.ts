/**
 * The game's side: `createArcadeSDK` connects to uloggd's player through one
 * handshake to the parent window and a MessagePort after it.
 *
 * Safe to import anywhere, server rendering included: nothing touches
 * `window` until `createArcadeSDK` is called, and without a window `ready()`
 * rejects with `not_embedded`.
 *
 * Over Discord's guest code: every command times out, every rejection is an
 * `ArcadeSDKError`, a reply that fails to parse rejects its own nonce, CLOSE
 * and `destroy()` reject everything pending, outgoing arguments are checked,
 * and no network function is ever patched.
 */
import { ArcadeSDKError, errorCodeOf } from "./errors.ts";
import { ArcadeSDKMock } from "./mock.ts";
import {
  checkArgs,
  checkResult,
  COMMAND_TIMEOUT_MS,
  FRAME_ID_PATTERN,
  isPlainObject,
  Opcode,
  PLAYER_COMMANDS,
  PLAYER_COMMAND_TIMEOUT_MS,
  PROTOCOL_VERSION,
  SUBSCRIBABLE_EVENTS,
  UUID_PATTERN,
  type Command,
  type CommandArgs,
  type CommandResult,
  type Events,
  type Layout,
  type ReadyContext,
  type ReadyData,
  type SubscribableEvent,
} from "./protocol.ts";
import { SDK_VERSION } from "./version.ts";

export { ArcadeSDKError } from "./errors.ts";
export type { TokenErrorCode } from "./errors.ts";
export { SDK_VERSION } from "./version.ts";
export {
  ERROR_CODES,
  GuestCloseCode,
  HostCloseCode,
  PROTOCOL_VERSION,
  SUBSCRIBABLE_EVENTS,
} from "./protocol.ts";
export type {
  Command,
  CommandArgs,
  CommandResult,
  Commands,
  ErrorCode,
  EventName,
  Events,
  GameInfo,
  Layout,
  Locale,
  Mode,
  Platform,
  ReadyContext,
  ReadyData,
  SafeArea,
  Scope,
  SubscribableEvent,
} from "./protocol.ts";

export const DEFAULT_HOST_ORIGIN = "https://uloggd.com";

/** How long the parent has to answer the handshake and send READY. */
const HANDSHAKE_TIMEOUT_MS = 10_000;

export interface ArcadeSDKOptions {
  /** The app's id, from the developer portal. */
  appId: string;
  /** The page allowed to frame the game. `http://localhost:…` only from a loopback game. */
  hostOrigin?: string;
  /** Standalone on a loopback origin, return the mock instead of failing. */
  mockWhenStandalone?: boolean;
}

/** The commands a game calls. `subscribe` and `close` have their own methods. */
export interface ArcadeCommands {
  authorize(
    args: CommandArgs["authorize"],
  ): Promise<CommandResult["authorize"]>;
  getPlayer(): Promise<CommandResult["getPlayer"]>;
  getIdentityToken(
    args: CommandArgs["getIdentityToken"],
  ): Promise<CommandResult["getIdentityToken"]>;
  getGame(): Promise<CommandResult["getGame"]>;
  requestFullscreen(): Promise<CommandResult["requestFullscreen"]>;
  exitFullscreen(): Promise<CommandResult["exitFullscreen"]>;
}

export interface ArcadeSDK {
  readonly appId: string;
  /** Null until `ready()` resolves. */
  readonly context: ReadyContext | null;
  readonly commands: ArcadeCommands;
  /** Resolves with READY; rejects with `not_embedded`, `timeout` or `closed`. */
  ready(): Promise<ReadyData>;
  /**
   * Listens to a host event and returns the function that stops listening.
   * The first listener of an event subscribes, the last one unsubscribes. A
   * subscribe the host refuses removes its listeners and calls `onError`.
   */
  subscribe<E extends SubscribableEvent>(
    evt: E,
    listener: (data: Events[E]) => void,
    onError?: (error: ArcadeSDKError) => void,
  ): () => void;
  /** Whether the host announced the command in READY. */
  supports(command: string): boolean;
  /** Ends the session: code 1000, or the game's own 4500 to 4599. */
  close(options: { code: number; message?: string }): void;
  /**
   * Ends the session normally (code 1000), as `close` does, and rejects
   * everything pending. For an effect cleanup or a hot reload: a new SDK
   * cannot join a session that already has a port.
   */
  destroy(): void;
}

interface Pending {
  cmd: Command;
  resolve(data: unknown): void;
  reject(error: ArcadeSDKError): void;
  timer: ReturnType<typeof setTimeout>;
}

interface Listener {
  listener(data: unknown): void;
  onError?: (error: ArcadeSDKError) => void;
}

const LOOPBACK_HOST =
  /^(?:localhost|[a-z0-9.-]+\.localhost|127(?:\.\d{1,3}){3}|\[::1\])$/;

function isLoopback(hostname: string): boolean {
  return LOOPBACK_HOST.test(hostname);
}

function report(error: unknown): void {
  // A listener's exception must not stop the others; rethrown on its own turn
  // it still reaches the console and error trackers.
  setTimeout(() => {
    throw error;
  });
}

function writeSafeArea(layout: Layout | undefined): void {
  const root =
    typeof document === "undefined" ? null : document.documentElement;
  if (!root || !layout || !isPlainObject(layout.safeArea)) return;
  for (const side of ["top", "right", "bottom", "left"] as const) {
    const value = Number(layout.safeArea[side]);
    root.style.setProperty(
      `--uloggd-safe-area-inset-${side}`,
      `${Number.isFinite(value) ? value : 0}px`,
    );
  }
}

class ArcadeClient implements ArcadeSDK {
  readonly appId: string;
  readonly commands: ArcadeCommands;
  context: ReadyContext | null = null;

  private readonly hostOrigin: string;
  private readonly readyPromise: Promise<ReadyData>;
  private settleReady!: (data: ReadyData | ArcadeSDKError) => void;
  private readyData: ReadyData | null = null;
  private port: MessagePort | null = null;
  private ended: ArcadeSDKError | null = null;
  private frameId = "";
  private seq = 0;
  private readonly pending = new Map<string, Pending>();
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly subscribed = new Set<string>();
  private readonly chains = new Map<string, Promise<void>>();
  private handshakeTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly onWindowMessage = (event: MessageEvent) =>
    this.windowMessage(event);

  constructor(
    appId: string,
    hostOrigin: string,
    failure: ArcadeSDKError | null,
  ) {
    this.appId = appId;
    this.hostOrigin = hostOrigin;
    this.readyPromise = new Promise<ReadyData>((resolve, reject) => {
      this.settleReady = (result) =>
        result instanceof ArcadeSDKError ? reject(result) : resolve(result);
    });
    // Nobody may ever call ready(); a failure is still reported to those who do.
    this.readyPromise.catch(() => undefined);
    this.commands = {
      authorize: (args) => this.request("authorize", args),
      getPlayer: () => this.request("getPlayer", {}),
      getIdentityToken: (args) => this.request("getIdentityToken", args),
      getGame: () => this.request("getGame", {}),
      requestFullscreen: () => this.request("requestFullscreen", {}),
      exitFullscreen: () => this.request("exitFullscreen", {}),
    };
    if (failure) this.finish(failure);
    else this.connect();
  }

  ready(): Promise<ReadyData> {
    return this.readyPromise;
  }

  supports(command: string): boolean {
    return !!this.readyData && this.readyData.commands.indexOf(command) >= 0;
  }

  subscribe<E extends SubscribableEvent>(
    evt: E,
    listener: (data: Events[E]) => void,
    onError?: (error: ArcadeSDKError) => void,
  ): () => void {
    if ((SUBSCRIBABLE_EVENTS as readonly string[]).indexOf(evt) < 0)
      throw new ArcadeSDKError(
        "invalid_args",
        `${String(evt)} is not a subscribable event`,
      );
    if (typeof listener !== "function")
      throw new ArcadeSDKError("invalid_args", "listener must be a function");
    let set = this.listeners.get(evt);
    if (!set) this.listeners.set(evt, (set = new Set()));
    const entry: Listener = {
      listener: listener as (data: unknown) => void,
      onError,
    };
    set.add(entry);
    this.sync(evt);
    return () => {
      if (set.delete(entry)) this.sync(evt);
    };
  }

  close(options: { code: number; message?: string }): void {
    const problem = checkArgs("close", options);
    if (problem) throw new ArcadeSDKError("invalid_args", `close: ${problem}`);
    if (this.ended) return;
    const body: { code: number; message?: string } = { code: options.code };
    if (options.message !== undefined) body.message = options.message;
    this.port?.postMessage([Opcode.CLOSE, body]);
    // The port stays open: closed now, the host could see the port's close
    // event as a navigation before it reads the CLOSE. The host removes the
    // frame, which closes it.
    this.finish(
      new ArcadeSDKError("closed", "the game closed the session", options.code),
      true,
    );
  }

  destroy(): void {
    // Closing the port would read to the host as the game's document going
    // away, a navigation; a normal CLOSE says what happened. The port stays
    // open for the reason given in close().
    if (!this.ended) this.port?.postMessage([Opcode.CLOSE, { code: 1000 }]);
    this.finish(new ArcadeSDKError("closed", "destroyed"), true);
  }

  private connect(): void {
    const w = window;
    const params = new URLSearchParams(w.location.search);
    const frameId = params.get("frame_id") ?? "";
    // Where the browser names the parent's origin, a different one means the
    // game was framed by someone else: fail now instead of waiting.
    const ancestor = w.location.ancestorOrigins?.[0];
    if (
      !FRAME_ID_PATTERN.test(frameId) ||
      (ancestor && ancestor !== "null" && ancestor !== this.hostOrigin)
    ) {
      this.finish(
        new ArcadeSDKError("not_embedded", "not framed by the Arcade player"),
      );
      return;
    }
    this.frameId = frameId;
    w.addEventListener("message", this.onWindowMessage);
    this.handshakeTimer = setTimeout(
      () =>
        this.finish(
          new ArcadeSDKError(
            "timeout",
            "the host did not complete the handshake",
          ),
        ),
      HANDSHAKE_TIMEOUT_MS,
    );
    // Aimed at the host's origin: a parent on any other origin receives nothing.
    w.parent.postMessage(
      [
        Opcode.HANDSHAKE,
        {
          v: PROTOCOL_VERSION,
          appId: this.appId,
          frameId,
          sdkVersion: SDK_VERSION,
        },
      ],
      this.hostOrigin,
    );
  }

  private windowMessage(event: MessageEvent): void {
    if (event.source !== window.parent || event.origin !== this.hostOrigin)
      return;
    const data: unknown = event.data;
    if (!Array.isArray(data) || !isPlainObject(data[1])) return;
    const body = data[1];
    if (data[0] === Opcode.CLOSE) {
      this.finish(
        new ArcadeSDKError(
          "closed",
          "the host refused the handshake",
          Number(body.code),
        ),
      );
      return;
    }
    const port = event.ports && event.ports[0];
    if (
      data[0] !== Opcode.HANDSHAKE ||
      body.v !== PROTOCOL_VERSION ||
      body.frameId !== this.frameId ||
      !port
    )
      return;
    window.removeEventListener("message", this.onWindowMessage);
    // The handshake timer keeps running until READY: a port alone is not a
    // session, and without READY no command would ever time out.
    this.port = port;
    port.onmessage = (message) => this.portMessage(message.data);
  }

  private portMessage(data: unknown): void {
    if (this.ended || !Array.isArray(data) || !isPlainObject(data[1])) return;
    const body = data[1];
    switch (data[0]) {
      case Opcode.PING:
        this.port?.postMessage([Opcode.PING, { n: body.n }]);
        return;
      case Opcode.CLOSE:
        this.finish(
          new ArcadeSDKError(
            "closed",
            typeof body.message === "string"
              ? body.message
              : "the host closed the session",
            Number(body.code),
          ),
        );
        return;
      case Opcode.FRAME:
        break;
      default:
        return;
    }
    if (body.cmd === "DISPATCH") {
      this.event(String(body.evt), body.data);
      return;
    }
    const pending =
      typeof body.nonce === "string" ? this.pending.get(body.nonce) : undefined;
    if (!pending) return;
    this.pending.delete(body.nonce as string);
    clearTimeout(pending.timer);
    if (body.cmd !== pending.cmd) {
      pending.reject(
        new ArcadeSDKError("internal", "the reply names another command"),
      );
    } else if (body.evt === "ERROR") {
      const error = isPlainObject(body.data) ? body.data : {};
      pending.reject(
        new ArcadeSDKError(
          errorCodeOf(error),
          typeof error.message === "string" ? error.message : undefined,
        ),
      );
    } else if (checkResult(pending.cmd, body.data)) {
      pending.resolve(body.data);
    } else {
      pending.reject(
        new ArcadeSDKError(
          "internal",
          `the reply to ${pending.cmd} failed to parse`,
        ),
      );
    }
  }

  private event(evt: string, data: unknown): void {
    if (!isPlainObject(data)) return;
    if (evt === "READY") {
      if (
        this.readyData ||
        data.protocol !== PROTOCOL_VERSION ||
        !Array.isArray(data.commands) ||
        !isPlainObject(data.context)
      )
        return;
      clearTimeout(this.handshakeTimer);
      this.readyData = data as unknown as ReadyData;
      this.context = this.readyData.context;
      writeSafeArea(this.context.layout);
      // The safe-area variables follow every layout change, whoever listens.
      this.subscribe("LAYOUT_UPDATE", writeSafeArea);
      this.settleReady(this.readyData);
      return;
    }
    if (this.context && evt === "LAYOUT_UPDATE")
      this.context.layout = data as unknown as Layout;
    if (
      this.context &&
      evt === "LOCALE_UPDATE" &&
      typeof data.locale === "string"
    )
      this.context.locale = data.locale as ReadyContext["locale"];
    for (const entry of [...(this.listeners.get(evt) ?? [])]) {
      try {
        entry.listener(data);
      } catch (error) {
        report(error);
      }
    }
  }

  private request<K extends Command>(
    cmd: K,
    args: unknown,
  ): Promise<CommandResult[K]> {
    const problem = checkArgs(cmd, args);
    if (problem)
      return Promise.reject(
        new ArcadeSDKError("invalid_args", `${cmd}: ${problem}`),
      );
    return this.readyPromise.then(
      () =>
        new Promise<CommandResult[K]>((resolve, reject) => {
          const port = this.port;
          if (this.ended || !port) {
            reject(this.ended ?? new ArcadeSDKError("closed"));
            return;
          }
          const nonce = String(++this.seq);
          const timeout =
            PLAYER_COMMANDS.indexOf(cmd) >= 0
              ? PLAYER_COMMAND_TIMEOUT_MS
              : COMMAND_TIMEOUT_MS;
          const timer = setTimeout(() => {
            this.pending.delete(nonce);
            reject(new ArcadeSDKError("timeout", `${cmd} timed out`));
          }, timeout);
          this.pending.set(nonce, {
            cmd,
            resolve: resolve as (data: unknown) => void,
            reject,
            timer,
          });
          port.postMessage([Opcode.FRAME, { cmd, nonce, args }]);
        }),
    );
  }

  /** Brings the host's subscription for `evt` in line with the listeners, one step at a time. */
  private sync(evt: SubscribableEvent): void {
    const step = async () => {
      const set = this.listeners.get(evt);
      const wanted = !!set && set.size > 0;
      if (wanted === this.subscribed.has(evt)) return;
      if (!wanted) {
        this.subscribed.delete(evt);
        await this.request("unsubscribe", { evt }).catch(() => undefined);
        return;
      }
      try {
        await this.request("subscribe", { evt });
        this.subscribed.add(evt);
      } catch (error) {
        const failed = [...(set ?? [])];
        set?.clear();
        const reason =
          error instanceof ArcadeSDKError
            ? error
            : new ArcadeSDKError(errorCodeOf(error));
        for (const entry of failed) entry.onError?.(reason);
      }
    };
    this.chains.set(
      evt,
      (this.chains.get(evt) ?? Promise.resolve()).then(step),
    );
  }

  private finish(error: ArcadeSDKError, keepPort = false): void {
    if (this.ended) return;
    this.ended = error;
    clearTimeout(this.handshakeTimer);
    if (typeof window !== "undefined")
      window.removeEventListener("message", this.onWindowMessage);
    if (this.port) {
      this.port.onmessage = null;
      if (!keepPort) this.port.close();
      this.port = null;
    }
    this.settleReady(error);
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
    this.subscribed.clear();
  }
}

/**
 * Connects to the Arcade player that frames this page.
 *
 * Standalone on a loopback origin with `mockWhenStandalone`, it returns the
 * mock. Anywhere else outside the player `ready()` rejects with
 * `not_embedded`, so a misdeployed game fails loudly.
 */
export function createArcadeSDK(options: ArcadeSDKOptions): ArcadeSDK {
  const appId = options?.appId;
  if (typeof appId !== "string" || !UUID_PATTERN.test(appId))
    throw new ArcadeSDKError(
      "invalid_args",
      "appId must be the app's id, a lowercase uuid",
    );
  const hostOrigin = options.hostOrigin ?? DEFAULT_HOST_ORIGIN;
  let host: URL;
  try {
    host = new URL(hostOrigin);
  } catch {
    throw new ArcadeSDKError(
      "invalid_args",
      "hostOrigin must be an origin, such as https://uloggd.com",
    );
  }
  if (host.origin !== hostOrigin)
    throw new ArcadeSDKError(
      "invalid_args",
      "hostOrigin must be an origin, such as https://uloggd.com",
    );
  if (typeof window === "undefined")
    return new ArcadeClient(
      appId,
      hostOrigin,
      new ArcadeSDKError("not_embedded", "no window"),
    );
  const local = isLoopback(window.location.hostname);
  if (
    host.protocol !== "https:" &&
    !(local && host.protocol === "http:" && isLoopback(host.hostname))
  )
    throw new ArcadeSDKError(
      "invalid_args",
      "hostOrigin must be https, except from a loopback game",
    );
  if (window.parent === window) {
    if (options.mockWhenStandalone && local)
      return new ArcadeSDKMock({ appId });
    return new ArcadeClient(
      appId,
      hostOrigin,
      new ArcadeSDKError("not_embedded", "not framed"),
    );
  }
  return new ArcadeClient(appId, hostOrigin, null);
}
