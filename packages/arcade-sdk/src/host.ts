/**
 * The host's end of the protocol: uloggd's player, and later the emulator.
 *
 * It owns everything that does not depend on the page around the frame: the
 * handshake checks, the MessagePort, the limits, the pings and the CLOSE
 * codes. Building the iframe, watching it for navigation and answering the
 * commands belong to the caller, through the options.
 *
 * Before the handshake it listens to window messages from the frame's window
 * only, at most 5 of them; after it, only to the port. Every way the session
 * can end goes through one function, which drops the frame (`onEnd`) before
 * telling anyone why.
 */
import { ArcadeSDKError, errorCodeOf } from "./errors.ts";
import {
  COMMAND_NAMES,
  COMMAND_TIMEOUT_MS,
  HostCloseCode,
  isPlainObject,
  MAX_MESSAGE_BYTES,
  MAX_NONCE_LENGTH,
  Opcode,
  PLAYER_COMMANDS,
  PLAYER_COMMAND_TIMEOUT_MS,
  PROTOCOL_VERSION,
  SDK_VERSION_PATTERN,
  type Command,
  type EventName,
  type HostMessage,
  type ReadyContext,
} from "./protocol.ts";

export * from "./protocol.ts";
export { ArcadeSDKError, errorCodeOf } from "./errors.ts";

export type HostStage =
  "connecting" | "ready" | "silent" | "navigated" | "closed" | "failed";
export type HostViolation = "frame-src" | "navigation" | "flood" | "handshake";
/** The commands the caller answers; the host itself answers the others. */
export type HostHandledCommand = Exclude<
  Command,
  "subscribe" | "unsubscribe" | "close"
>;

export interface HostMessageEvent {
  source: unknown;
  origin: string;
  data: unknown;
}

/** The page's window, where the frame's handshake arrives. */
export interface HostWindow {
  addEventListener(
    type: "message",
    listener: (event: HostMessageEvent) => void,
  ): void;
  removeEventListener(
    type: "message",
    listener: (event: HostMessageEvent) => void,
  ): void;
}

/** The frame's window (`iframe.contentWindow`). */
export interface FrameWindow {
  postMessage(
    message: unknown,
    targetOrigin: string,
    transfer?: Transferable[],
  ): void;
}

export interface ArcadeHostOptions {
  window: HostWindow;
  /** Read on every message, so a replaced window is never mistaken for the frame. */
  frame(): FrameWindow | null;
  /** The pinned origin: from the server, never from a message. */
  origin: string;
  appId: string;
  frameId: string;
  /** Commands announced in READY and accepted; defaults to every phase 1 command. */
  commands?: readonly Command[];
  /** Built when READY is sent. */
  context(): ReadyContext;
  /** Parses a command's arguments, throwing when they are invalid. Runs on every command. */
  validate(cmd: Command, args: unknown): unknown;
  /** Answers a command. Rejections become ERROR replies (see `errorCodeOf`). */
  handle(cmd: HostHandledCommand, args: unknown): Promise<unknown>;
  onStage(stage: HostStage): void;
  /** The game's own CLOSE: its code, and its message when it gave one (text, never markup). */
  onGuestClose(code: number, message?: string): void;
  onViolation(kind: HostViolation): void;
  /** Called once, first, whenever the session ends by itself: remove the frame. */
  onEnd(): void;
  createChannel?(): MessageChannel;
}

export interface ArcadeHost {
  readonly stage: HostStage;
  /** Sends an event the guest subscribed to; READY is the host's own. */
  dispatch(evt: EventName, data: unknown): void;
  /** Sends CLOSE with a host code and ends the session. */
  close(code: HostCloseCode): void;
  /** Ends the session on evidence the caller found (a second load, a CSP report). */
  end(
    stage: "navigated" | "failed" | "closed",
    violation?: HostViolation,
  ): void;
  /** Ends the session without callbacks. */
  destroy(): void;
}

export const HOST_LIMITS = {
  preHandshakeMessages: 5,
  handshakeTimeoutMs: 30_000,
  pingIntervalMs: 1_000,
  silenceMs: 2_000,
  maxPending: 32,
  ratePerSecond: 20,
  burst: 50,
} as const;

export function isValidNonce(nonce: unknown): nonce is string {
  return (
    typeof nonce === "string" &&
    nonce.length >= 1 &&
    nonce.length <= MAX_NONCE_LENGTH
  );
}

/**
 * UTF-8 bytes of the message as JSON, or Infinity when it is not plain data
 * (a Map, a buffer, a class instance) or exceeds `limit`.
 */
export function serializedBytes(
  value: unknown,
  limit = MAX_MESSAGE_BYTES,
): number {
  let json: string | undefined;
  try {
    json = JSON.stringify(value, (_key, item: unknown) => {
      if (
        item !== null &&
        typeof item === "object" &&
        !Array.isArray(item) &&
        !isPlainObject(item)
      )
        throw new TypeError("not plain data");
      return item;
    });
  } catch {
    return Infinity;
  }
  if (json === undefined || json.length > limit) return Infinity;
  let bytes = 0;
  for (let i = 0; i < json.length; i++) {
    const code = json.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4;
      i++;
    } else bytes += 3;
    if (bytes > limit) return Infinity;
  }
  return bytes;
}

/** A token bucket: `rate` per second, holding at most `burst`. */
export function tokenBucket(rate: number, burst: number): () => boolean {
  let tokens = burst;
  let last = Date.now();
  return () => {
    const now = Date.now();
    tokens = Math.min(burst, tokens + ((now - last) * rate) / 1000);
    last = now;
    if (tokens < 1) return false;
    tokens -= 1;
    return true;
  };
}

function messageOf(error: unknown, code: string): string {
  // Only the host's own errors carry their words to the game; anything else
  // could hold internal detail.
  return error instanceof ArcadeSDKError ? error.message : code;
}

export function createArcadeHost(options: ArcadeHostOptions): ArcadeHost {
  const origin = options.origin;
  const commands: readonly string[] = options.commands ?? COMMAND_NAMES;
  // Each pending command's timeout, so ending the session clears them all.
  const pending = new Map<string, ReturnType<typeof setTimeout>>();
  const subscriptions = new Set<string>();
  const take = tokenBucket(HOST_LIMITS.ratePerSecond, HOST_LIMITS.burst);
  let stage: HostStage = "connecting";
  let ended = false;
  let port: MessagePort | null = null;
  let received = 0;
  let lastSeen = 0;
  let pings = 0;
  let silent = false;
  let pingTimer: ReturnType<typeof setInterval> | undefined;

  const setStage = (next: HostStage) => {
    if (stage === next) return;
    stage = next;
    options.onStage(next);
  };

  const send = (message: HostMessage) => port?.postMessage(message);
  const reply = (cmd: string, nonce: string, data: unknown) =>
    send([Opcode.FRAME, { cmd, nonce, data }] as HostMessage);
  const replyError = (
    cmd: string,
    nonce: string,
    code: ArcadeSDKError["code"],
    message?: string,
  ) =>
    send([
      Opcode.FRAME,
      { cmd, nonce, evt: "ERROR", data: { code, message: message ?? code } },
    ]);

  const onPortClose = () => end("navigated", "navigation");
  const onWindowMessage = (event: HostMessageEvent) => windowMessage(event);

  function teardown() {
    ended = true;
    options.window.removeEventListener("message", onWindowMessage);
    clearTimeout(handshakeTimer);
    clearInterval(pingTimer);
    if (port) {
      port.onmessage = null;
      port.removeEventListener("close", onPortClose);
      port.close();
      port = null;
    }
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
    subscriptions.clear();
  }

  function end(
    next: HostStage,
    violation?: HostViolation,
    guest?: { code: number; message?: string },
  ) {
    if (ended) return;
    teardown();
    // The frame goes first, so it is gone whatever the callbacks do.
    options.onEnd();
    if (violation) options.onViolation(violation);
    if (guest) options.onGuestClose(guest.code, guest.message);
    setStage(next);
  }

  function closeWith(
    code: HostCloseCode,
    next: HostStage,
    violation?: HostViolation,
  ) {
    if (ended) return;
    const message: HostMessage = [Opcode.CLOSE, { code }];
    // Before the handshake there is no port; posting to the pinned origin
    // means a frame on any other origin never receives it.
    if (port) port.postMessage(message);
    else options.frame()?.postMessage(message, origin);
    end(next, violation);
  }

  function windowMessage(event: HostMessageEvent) {
    if (ended || port) return;
    const frame = options.frame();
    // Messages from anything but the frame's own window are not counted.
    if (!frame || event.source !== frame) return;
    if (++received > HOST_LIMITS.preHandshakeMessages)
      return end("failed", "flood");
    if (event.origin !== origin)
      return closeWith(HostCloseCode.INVALID_ORIGIN, "failed", "handshake");
    const data = event.data;
    if (!Array.isArray(data) || data[0] !== Opcode.HANDSHAKE) return;
    const body = data[1];
    if (isPlainObject(body) && body.v !== PROTOCOL_VERSION)
      return closeWith(
        HostCloseCode.UNSUPPORTED_PROTOCOL,
        "failed",
        "handshake",
      );
    if (
      !isPlainObject(body) ||
      body.appId !== options.appId ||
      body.frameId !== options.frameId ||
      typeof body.sdkVersion !== "string" ||
      !SDK_VERSION_PATTERN.test(body.sdkVersion)
    )
      return closeWith(HostCloseCode.INVALID_FRAME, "failed", "handshake");
    connect(frame);
  }

  function connect(frame: FrameWindow) {
    // Built before the port leaves: if it throws, the session is still
    // connecting with its handshake timer armed, and ends as "failed".
    const context = options.context();
    options.window.removeEventListener("message", onWindowMessage);
    clearTimeout(handshakeTimer);
    const channel = options.createChannel
      ? options.createChannel()
      : new MessageChannel();
    const own = channel.port1;
    port = own;
    own.onmessage = (event: MessageEvent) => portMessage(event.data);
    own.addEventListener("close", onPortClose);
    frame.postMessage(
      [Opcode.HANDSHAKE, { v: PROTOCOL_VERSION, frameId: options.frameId }],
      origin,
      [channel.port2],
    );
    lastSeen = Date.now();
    send([
      Opcode.FRAME,
      {
        cmd: "DISPATCH",
        evt: "READY",
        data: {
          protocol: PROTOCOL_VERSION,
          commands: [...commands],
          context,
        },
      },
    ]);
    pingTimer = setInterval(ping, HOST_LIMITS.pingIntervalMs);
    setStage("ready");
  }

  function ping() {
    if (ended) return;
    if (!silent && Date.now() - lastSeen > HOST_LIMITS.silenceMs) {
      silent = true;
      setStage("silent");
    }
    send([Opcode.PING, { n: ++pings }]);
  }

  function portMessage(data: unknown) {
    if (ended) return;
    // Every message counts, junk included, so a flood of anything closes.
    if (!take())
      return closeWith(HostCloseCode.RATE_LIMITED, "closed", "flood");
    lastSeen = Date.now();
    if (silent) {
      silent = false;
      setStage("ready");
    }
    if (!Array.isArray(data) || data.length !== 2 || !isPlainObject(data[1]))
      return;
    const body = data[1];
    if (serializedBytes(data) > MAX_MESSAGE_BYTES) {
      if (
        data[0] === Opcode.FRAME &&
        typeof body.cmd === "string" &&
        body.cmd.length <= 64 &&
        isValidNonce(body.nonce)
      )
        replyError(
          body.cmd,
          body.nonce,
          "invalid_args",
          "message larger than 64 KiB",
        );
      return;
    }
    if (data[0] === Opcode.CLOSE) guestClose(body);
    else if (data[0] === Opcode.FRAME) command(body);
    // A PING is the guest's pong: it already counted as a sign of life.
  }

  function guestClose(args: unknown) {
    let parsed: { code: number; message?: string };
    try {
      parsed = options.validate("close", args) as typeof parsed;
    } catch {
      // A game cannot borrow a host code to change what the page says.
      return;
    }
    end("closed", undefined, {
      code: parsed.code,
      ...(typeof parsed.message === "string"
        ? { message: parsed.message }
        : {}),
    });
  }

  function command(body: Record<string, unknown>) {
    const { cmd, nonce } = body;
    if (typeof cmd !== "string" || cmd.length > 64 || !isValidNonce(nonce))
      return;
    if (cmd === "close") return guestClose(body.args);
    if (pending.has(nonce))
      return replyError(cmd, nonce, "invalid_args", "nonce already pending");
    if (commands.indexOf(cmd) < 0)
      return replyError(cmd, nonce, "unknown_command");
    if (pending.size >= HOST_LIMITS.maxPending)
      return replyError(
        cmd,
        nonce,
        "rate_limited",
        "too many pending commands",
      );
    let args: unknown;
    try {
      args = options.validate(cmd as Command, body.args);
    } catch {
      return replyError(cmd, nonce, "invalid_args");
    }
    if (cmd === "subscribe" || cmd === "unsubscribe") {
      const evt = (args as { evt: string }).evt;
      if (cmd === "subscribe") subscriptions.add(evt);
      else subscriptions.delete(evt);
      return reply(cmd, nonce, { evt });
    }
    const settle = (answer: () => void) => {
      const timer = pending.get(nonce);
      if (timer === undefined) return; // answered already, or the session ended
      clearTimeout(timer);
      pending.delete(nonce);
      answer();
    };
    pending.set(
      nonce,
      setTimeout(
        () =>
          settle(() => replyError(cmd, nonce, "timeout", `${cmd} timed out`)),
        PLAYER_COMMANDS.indexOf(cmd as Command) >= 0
          ? PLAYER_COMMAND_TIMEOUT_MS
          : COMMAND_TIMEOUT_MS,
      ),
    );
    Promise.resolve()
      .then(() => options.handle(cmd as HostHandledCommand, args))
      .then(
        (data) => settle(() => reply(cmd, nonce, data)),
        (error: unknown) => {
          const code = errorCodeOf(error);
          settle(() => replyError(cmd, nonce, code, messageOf(error, code)));
        },
      );
  }

  // Set before the listener exists, so nothing can end the session before it.
  const handshakeTimer = setTimeout(
    () => end("failed"),
    HOST_LIMITS.handshakeTimeoutMs,
  );
  options.window.addEventListener("message", onWindowMessage);
  // Announced after the caller holds the returned session.
  Promise.resolve().then(() => {
    if (!ended && stage === "connecting") options.onStage("connecting");
  });

  return {
    get stage() {
      return stage;
    },
    dispatch(evt, data) {
      if (ended || !port || evt === "READY" || !subscriptions.has(evt)) return;
      send([Opcode.FRAME, { cmd: "DISPATCH", evt, data }] as HostMessage);
    },
    close(code) {
      closeWith(code, "closed");
    },
    end(next, violation) {
      end(next, violation);
    },
    destroy() {
      if (!ended) teardown();
    },
  };
}
