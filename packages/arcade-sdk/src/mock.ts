/**
 * A stand-in for the Arcade player, for `npm run dev` and tests.
 *
 * It implements the same interface as the real client, with fixtures for
 * every command. Its identity tokens are signed with an ephemeral key under
 * `iss: "mock"`; `verifyIdentityToken` refuses them unless `allowMock`.
 *
 * `?mock_player=2` in the page URL picks another fixture player, so several
 * tabs can play as different people.
 */
import type { ArcadeCommands, ArcadeSDK } from "./client.ts";
import { ArcadeSDKError, errorCodeOf } from "./errors.ts";
import {
  checkArgs,
  COMMAND_NAMES,
  PROTOCOL_VERSION,
  SUBSCRIBABLE_EVENTS,
  UUID_PATTERN,
  type Command,
  type CommandArgs,
  type CommandResult,
  type EventName,
  type Events,
  type Locale,
  type Mode,
  type Platform,
  type ReadyContext,
  type ReadyData,
  type SubscribableEvent,
} from "./protocol.ts";

export type { ArcadeCommands, ArcadeSDK } from "./client.ts";

export interface ArcadeSDKMockOptions {
  appId: string;
  mode?: Mode;
  locale?: Locale;
  platform?: Platform;
  /** Scopes already granted, as for a returning player. */
  scopes?: string[];
  player?: { id?: string; nickname?: string };
}

type CommandImpl<K extends Command> = (
  args: CommandArgs[K],
) => CommandResult[K] | Promise<CommandResult[K]>;

const MOCK_ISSUER = "mock";
const TOKEN_LIFETIME_S = 300;

function playerIndex(): number {
  if (typeof location === "undefined") return 1;
  const value = Number(new URLSearchParams(location.search).get("mock_player"));
  return Number.isInteger(value) && value >= 1 && value <= 99 ? value : 1;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function encodeJson(value: unknown): string {
  return base64url(new TextEncoder().encode(JSON.stringify(value)));
}

function uuid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

let mockKey: Promise<CryptoKeyPair> | null = null;

/**
 * Signs like uloggd does (ES256, raw r||s), with a key made for this page.
 * The `kid` carries the public key, so a verifier that allows mock tokens can
 * still check the signature; it proves nothing about who made the token.
 */
async function signMockToken(claims: Record<string, unknown>): Promise<string> {
  mockKey ??= crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  ) as Promise<CryptoKeyPair>;
  const pair = await mockKey;
  const raw = new Uint8Array(
    await crypto.subtle.exportKey("raw", pair.publicKey),
  );
  const header = {
    alg: "ES256",
    typ: "uloggd-arcade-id+jwt",
    kid: `mock-${base64url(raw)}`,
  };
  const input = `${encodeJson(header)}.${encodeJson(claims)}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    pair.privateKey,
    new TextEncoder().encode(input),
  );
  return `${input}.${base64url(new Uint8Array(signature))}`;
}

export class ArcadeSDKMock implements ArcadeSDK {
  readonly appId: string;
  readonly commands: ArcadeCommands;
  context: ReadyContext | null = null;

  private readonly data: ReadyData;
  private player: { id: string; nickname: string };
  private readonly granted: Set<string>;
  private readonly listeners = new Map<string, Set<(data: unknown) => void>>();
  private readonly overrides = new Map<Command, (args: never) => unknown>();
  private fullscreen = false;
  private closed = false;

  constructor(options: ArcadeSDKMockOptions) {
    if (typeof options?.appId !== "string" || !UUID_PATTERN.test(options.appId))
      throw new ArcadeSDKError(
        "invalid_args",
        "appId must be the app's id, a lowercase uuid",
      );
    this.appId = options.appId;
    const index = playerIndex();
    this.player = {
      id:
        options.player?.id ??
        `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
      nickname: options.player?.nickname ?? `Mock Player ${index}`,
    };
    this.granted = new Set(options.scopes ?? []);
    const game = { appId: this.appId, slug: "mock-game", name: "Mock game" };
    this.data = {
      protocol: PROTOCOL_VERSION,
      commands: [...COMMAND_NAMES],
      context: {
        appId: this.appId,
        instanceId: uuid(),
        mode: options.mode ?? "live",
        locale: options.locale ?? "en",
        platform: options.platform ?? "desktop",
        layout: {
          width: typeof innerWidth === "number" ? innerWidth : 1280,
          height: typeof innerHeight === "number" ? innerHeight : 720,
          fullscreen: false,
          safeArea: { top: 0, right: 0, bottom: 0, left: 0 },
        },
        game,
      },
    };
    this.commands = {
      authorize: (args) =>
        this.run("authorize", args, () => {
          for (const scope of args.scopes) this.granted.add(scope);
          this.emit("GRANT_UPDATE", { scopes: [...this.granted] });
          return { scopes: [...this.granted] };
        }),
      getPlayer: () =>
        this.run("getPlayer", {}, () => {
          this.need("identify");
          return { ...this.player };
        }),
      getIdentityToken: (args) =>
        this.run("getIdentityToken", args, async () => {
          this.need("identify");
          const iat = Math.floor(Date.now() / 1000);
          const context = this.data.context;
          const token = await signMockToken({
            iss: MOCK_ISSUER,
            aud: this.appId,
            sub: this.player.id,
            nickname: this.player.nickname,
            scope: "identify",
            iid: context.instanceId,
            mode: context.mode,
            nonce: args.nonce,
            iat,
            exp: iat + TOKEN_LIFETIME_S,
            jti: uuid(),
          });
          return {
            token,
            expiresAt: new Date((iat + TOKEN_LIFETIME_S) * 1000).toISOString(),
          };
        }),
      getGame: () => this.run("getGame", {}, () => ({ ...game })),
      requestFullscreen: () =>
        this.run("requestFullscreen", {}, () => this.setFullscreen(true)),
      exitFullscreen: () =>
        this.run("exitFullscreen", {}, () => this.setFullscreen(false)),
    };
  }

  ready(): Promise<ReadyData> {
    if (this.closed) return Promise.reject(new ArcadeSDKError("closed"));
    this.context = this.data.context;
    return Promise.resolve(this.data);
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
    const entry = listener as (data: unknown) => void;
    set.add(entry);
    const override = this.overrides.get("subscribe");
    if (override) {
      // Lets a test make the host refuse a subscription, as the real one may.
      Promise.resolve()
        .then(() => override({ evt } as never))
        .catch((error: unknown) => {
          set.delete(entry);
          onError?.(
            error instanceof ArcadeSDKError
              ? error
              : new ArcadeSDKError(errorCodeOf(error)),
          );
        });
    }
    return () => {
      set.delete(entry);
    };
  }

  supports(command: string): boolean {
    return (COMMAND_NAMES as readonly string[]).indexOf(command) >= 0;
  }

  close(options: { code: number; message?: string }): void {
    const problem = checkArgs("close", options);
    if (problem) throw new ArcadeSDKError("invalid_args", `close: ${problem}`);
    this.closed = true;
  }

  destroy(): void {
    this.closed = true;
    this.listeners.clear();
  }

  /** Replaces the fixture player; the next getPlayer and token use it. */
  setPlayer(player: { id?: string; nickname: string }): void {
    this.player = {
      id: player.id ?? this.player.id,
      nickname: player.nickname,
    };
  }

  /** Replaces a command's fixture, to simulate a refusal or a slow host. */
  overrideCommand<K extends Command>(
    name: K,
    implementation: CommandImpl<K>,
  ): void {
    this.overrides.set(name, implementation as (args: never) => unknown);
  }

  /** Delivers an event to the game's listeners, as the host would. */
  emit<E extends EventName>(evt: E, data: Events[E]): void {
    if (this.closed) return;
    if (evt === "LAYOUT_UPDATE")
      this.data.context.layout = data as Events["LAYOUT_UPDATE"];
    if (evt === "LOCALE_UPDATE")
      this.data.context.locale = (data as Events["LOCALE_UPDATE"]).locale;
    for (const listener of [...(this.listeners.get(evt) ?? [])]) listener(data);
  }

  private need(scope: string): void {
    if (!this.granted.has(scope))
      throw new ArcadeSDKError(
        "missing_scope",
        `call authorize({ scopes: ["${scope}"] }) first`,
      );
  }

  private setFullscreen(on: boolean): { fullscreen: boolean } {
    if (this.fullscreen !== on) {
      this.fullscreen = on;
      this.emit("LAYOUT_UPDATE", {
        ...this.data.context.layout,
        fullscreen: on,
      });
    }
    return { fullscreen: on };
  }

  private run<K extends Command>(
    cmd: K,
    args: unknown,
    fixture: () => CommandResult[K] | Promise<CommandResult[K]>,
  ): Promise<CommandResult[K]> {
    if (this.closed) return Promise.reject(new ArcadeSDKError("closed"));
    const problem = checkArgs(cmd, args);
    if (problem)
      return Promise.reject(
        new ArcadeSDKError("invalid_args", `${cmd}: ${problem}`),
      );
    const override = this.overrides.get(cmd);
    return Promise.resolve()
      .then(() =>
        override ? (override(args as never) as CommandResult[K]) : fixture(),
      )
      .catch((error: unknown) => {
        throw error instanceof ArcadeSDKError
          ? error
          : new ArcadeSDKError(
              errorCodeOf(error),
              error instanceof Error ? error.message : String(error),
            );
      });
  }
}
