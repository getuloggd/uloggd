/**
 * The wire protocol between a game (the guest, in a cross-site iframe) and
 * the page that frames it (the host, uloggd's player).
 *
 * The guest posts one HANDSHAKE to its parent window, aimed at the host's
 * origin; the host answers that exact origin with a MessagePort, and from
 * then on both sides speak only over the port. Wire payloads are camelCase;
 * the launch URL's query parameters are snake_case.
 *
 * Everything here is shared by the client, the host and the mock, so the two
 * ends cannot drift. uloggd's player imports this file from source.
 */

export const PROTOCOL_VERSION = 1;

export const Opcode = {
  HANDSHAKE: 0,
  FRAME: 1,
  CLOSE: 2,
  PING: 3,
} as const;
export type Opcode = (typeof Opcode)[keyof typeof Opcode];

export type Scope = "identify";
export type Platform = "desktop" | "mobile";
export type Locale = "pt-BR" | "en" | "es";
export type Mode = "live" | "test";

export const SCOPES = ["identify"] as const satisfies readonly Scope[];
export const PLATFORMS = [
  "desktop",
  "mobile",
] as const satisfies readonly Platform[];
export const LOCALES = [
  "pt-BR",
  "en",
  "es",
] as const satisfies readonly Locale[];
export const MODES = ["live", "test"] as const satisfies readonly Mode[];

export interface SafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Layout {
  width: number;
  height: number;
  fullscreen: boolean;
  safeArea: SafeArea;
}

export interface GameInfo {
  appId: string;
  /** Null while the app has no listing slug (owner tests of a new app). */
  slug: string | null;
  name: string;
}

export interface ReadyContext {
  appId: string;
  instanceId: string;
  mode: Mode;
  locale: Locale;
  platform: Platform;
  layout: Layout;
  game: GameInfo;
}

export interface ReadyData {
  protocol: typeof PROTOCOL_VERSION;
  /** Every command the host understands; may name commands newer than this SDK. */
  commands: string[];
  context: ReadyContext;
}

/** Data carried by each event the host dispatches. */
export interface Events {
  /** Always sent once, right after the handshake, without subscribing. */
  READY: ReadyData;
  VISIBILITY_UPDATE: { visible: boolean };
  LAYOUT_UPDATE: Layout;
  LOCALE_UPDATE: { locale: Locale };
  CLOSING: { reason: "user" | "hidden" | "suspended"; deadlineMs: number };
  GRANT_UPDATE: { scopes: string[] };
}
export type EventName = keyof Events;
export type SubscribableEvent = Exclude<EventName, "READY">;

export const EVENT_NAMES = [
  "READY",
  "VISIBILITY_UPDATE",
  "LAYOUT_UPDATE",
  "LOCALE_UPDATE",
  "CLOSING",
  "GRANT_UPDATE",
] as const satisfies readonly EventName[];

export const SUBSCRIBABLE_EVENTS = [
  "VISIBILITY_UPDATE",
  "LAYOUT_UPDATE",
  "LOCALE_UPDATE",
  "CLOSING",
  "GRANT_UPDATE",
] as const satisfies readonly SubscribableEvent[];

/** Commands that take no arguments send `{}`. */
export type NoArgs = Record<string, never>;

/** Arguments and result of each command, phase 1. */
export interface Commands {
  /** Reference-counted by the client; the host only sends subscribed events. */
  subscribe: {
    args: { evt: SubscribableEvent };
    result: { evt: SubscribableEvent };
  };
  unsubscribe: {
    args: { evt: SubscribableEvent };
    result: { evt: SubscribableEvent };
  };
  /** Shows the host's notice and consent; waits on the player for up to 5 minutes. */
  authorize: { args: { scopes: Scope[] }; result: { scopes: string[] } };
  /** Unverified: send an identity token to the game's server instead. */
  getPlayer: { args: NoArgs; result: { id: string; nickname: string } };
  getIdentityToken: {
    args: { nonce: string };
    result: { token: string; expiresAt: string };
  };
  getGame: { args: NoArgs; result: GameInfo };
  requestFullscreen: { args: NoArgs; result: { fullscreen: boolean } };
  exitFullscreen: { args: NoArgs; result: { fullscreen: boolean } };
  /** Sent as the CLOSE opcode; never answered. */
  close: { args: { code: number; message?: string }; result: never };
}
export type Command = keyof Commands;
export type CommandArgs = { [K in Command]: Commands[K]["args"] };
export type CommandResult = { [K in Command]: Commands[K]["result"] };

// Keyed by `Command`, so a command added to `Commands` and not here (or the
// reverse) fails to compile.
const COMMAND_SET: { [K in Command]: true } = {
  subscribe: true,
  unsubscribe: true,
  authorize: true,
  getPlayer: true,
  getIdentityToken: true,
  getGame: true,
  requestFullscreen: true,
  exitFullscreen: true,
  close: true,
};
export const COMMAND_NAMES = Object.keys(COMMAND_SET) as readonly Command[];

export const ERROR_CODES = [
  "not_embedded",
  "unknown_command",
  "invalid_args",
  "missing_scope",
  "user_cancelled",
  "requires_gesture",
  "rate_limited",
  "timeout",
  "closed",
  "unavailable",
  "internal",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

/** Close codes only the host sends. Host UI shows uloggd's own words for each. */
export const HostCloseCode = {
  INVALID_FRAME: 4000,
  INVALID_ORIGIN: 4001,
  RATE_LIMITED: 4002,
  GRANT_REVOKED: 4003,
  UNSUPPORTED_PROTOCOL: 4004,
  SUSPENDED: 4010,
} as const;
export type HostCloseCode = (typeof HostCloseCode)[keyof typeof HostCloseCode];

/** Close codes a game may send: 1000, or its own codes from 4500 to 4599. */
export const GuestCloseCode = {
  NORMAL: 1000,
  GAME_MIN: 4500,
  GAME_MAX: 4599,
} as const;
export type GuestCloseCode = number;

export function isGuestCloseCode(code: unknown): code is GuestCloseCode {
  return (
    code === GuestCloseCode.NORMAL ||
    (typeof code === "number" &&
      Number.isInteger(code) &&
      code >= GuestCloseCode.GAME_MIN &&
      code <= GuestCloseCode.GAME_MAX)
  );
}

// Messages. The first element is the opcode, the second always a plain object.
export type HandshakeRequest = [
  typeof Opcode.HANDSHAKE,
  { v: number; appId: string; frameId: string; sdkVersion: string },
];
export type HandshakeReply = [
  typeof Opcode.HANDSHAKE,
  { v: number; frameId: string },
];
export type CommandRequest<K extends Command = Command> = [
  typeof Opcode.FRAME,
  { cmd: K; nonce: string; args: CommandArgs[K] },
];
export type CommandReply<K extends Command = Command> = [
  typeof Opcode.FRAME,
  { cmd: K; nonce: string; data: CommandResult[K] },
];
export type CommandError = [
  typeof Opcode.FRAME,
  {
    cmd: string;
    nonce: string;
    evt: "ERROR";
    data: { code: ErrorCode; message: string };
  },
];
export type EventMessage<E extends EventName = EventName> = [
  typeof Opcode.FRAME,
  { cmd: "DISPATCH"; evt: E; data: Events[E] },
];
export type CloseMessage = [
  typeof Opcode.CLOSE,
  { code: number; message?: string },
];
export type PingMessage = [typeof Opcode.PING, { n: number }];

export type GuestMessage =
  HandshakeRequest | CommandRequest | CloseMessage | PingMessage;
export type HostMessage =
  | HandshakeReply
  | CommandReply
  | CommandError
  | EventMessage
  | CloseMessage
  | PingMessage;

// Limits both ends apply.
export const MAX_MESSAGE_BYTES = 64 * 1024;
export const MAX_NONCE_LENGTH = 64;
export const MAX_CLOSE_MESSAGE_LENGTH = 200;
export const MAX_SDK_VERSION_LENGTH = 32;
/** Every command times out; these wait on nothing but the host. */
export const COMMAND_TIMEOUT_MS = 10_000;
/** Commands that wait on the player (a consent dialog) get longer. */
export const PLAYER_COMMAND_TIMEOUT_MS = 5 * 60_000;
export const PLAYER_COMMANDS: readonly Command[] = ["authorize"];

export const FRAME_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
export const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The nonce a game's server issues for an identity token. */
export const IDENTITY_NONCE_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
export const SDK_VERSION_PATTERN =
  /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,16})?$/;

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function onlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowed.indexOf(key) >= 0);
}

/**
 * Checks a command's arguments. Returns why they are invalid, or null.
 *
 * The client runs it on what it sends, so a mistake fails at the call site
 * instead of as a round trip; the host runs a zod mirror of it on what it
 * receives. Unknown keys are refused on both ends.
 */
export function checkArgs(cmd: string, args: unknown): string | null {
  if (!isPlainObject(args)) return "args must be a plain object";
  switch (cmd) {
    case "subscribe":
    case "unsubscribe":
      return onlyKeys(args, ["evt"]) &&
        (SUBSCRIBABLE_EVENTS as readonly unknown[]).indexOf(args.evt) >= 0
        ? null
        : "evt must be a subscribable event";
    case "authorize": {
      const scopes = args.scopes;
      return onlyKeys(args, ["scopes"]) &&
        Array.isArray(scopes) &&
        scopes.length > 0 &&
        scopes.every(
          (scope, index) =>
            (SCOPES as readonly unknown[]).indexOf(scope) >= 0 &&
            scopes.indexOf(scope) === index,
        )
        ? null
        : 'scopes must list known scopes, such as ["identify"]';
    }
    case "getIdentityToken":
      return onlyKeys(args, ["nonce"]) &&
        typeof args.nonce === "string" &&
        IDENTITY_NONCE_PATTERN.test(args.nonce)
        ? null
        : "nonce must match [A-Za-z0-9_-]{16,128}";
    case "close":
      return onlyKeys(args, ["code", "message"]) &&
        isGuestCloseCode(args.code) &&
        (args.message === undefined ||
          (typeof args.message === "string" &&
            args.message.length <= MAX_CLOSE_MESSAGE_LENGTH))
        ? null
        : "code must be 1000 or 4500 to 4599, message at most 200 characters";
    case "getPlayer":
    case "getGame":
    case "requestFullscreen":
    case "exitFullscreen":
      return Object.keys(args).length === 0 ? null : "takes no arguments";
    default:
      return "unknown command";
  }
}

/** Checks a reply's data against the command's result shape. */
export function checkResult(cmd: string, data: unknown): boolean {
  if (!isPlainObject(data)) return false;
  const text = (key: string) => typeof data[key] === "string";
  switch (cmd) {
    case "subscribe":
    case "unsubscribe":
      return text("evt");
    case "authorize":
      return (
        Array.isArray(data.scopes) &&
        data.scopes.every((scope) => typeof scope === "string")
      );
    case "getPlayer":
      return text("id") && text("nickname");
    case "getIdentityToken":
      return text("token") && text("expiresAt");
    case "getGame":
      return (
        text("appId") && text("name") && (data.slug === null || text("slug"))
      );
    case "requestFullscreen":
    case "exitFullscreen":
      return typeof data.fullscreen === "boolean";
    default:
      return false;
  }
}
