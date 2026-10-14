/**
 * Every command's arguments, as the player receives them from a game.
 *
 * The SDK checks what it sends (`checkArgs` in the protocol); the host does
 * not trust that and parses every inbound payload again here. Each schema is
 * declared against the SDK's own type, and a unit test proves both sides list
 * the same commands, so neither can drift from `@arcade-sdk/protocol`.
 */
import { z } from "zod";
import {
  IDENTITY_NONCE_PATTERN,
  isGuestCloseCode,
  MAX_CLOSE_MESSAGE_LENGTH,
  SCOPES,
  SUBSCRIBABLE_EVENTS,
  type Command,
  type CommandArgs,
} from "@arcade-sdk/protocol";

const noArgs = z.strictObject({});
const subscription = z.strictObject({ evt: z.enum(SUBSCRIBABLE_EVENTS) });

export const commandSchemas = {
  subscribe: subscription satisfies z.ZodType<CommandArgs["subscribe"]>,
  unsubscribe: subscription satisfies z.ZodType<CommandArgs["unsubscribe"]>,
  authorize: z.strictObject({
    scopes: z
      .array(z.enum(SCOPES))
      .min(1)
      .max(SCOPES.length)
      .refine((scopes) => new Set(scopes).size === scopes.length),
  }) satisfies z.ZodType<CommandArgs["authorize"]>,
  getPlayer: noArgs satisfies z.ZodType<CommandArgs["getPlayer"]>,
  getIdentityToken: z.strictObject({
    nonce: z.string().regex(IDENTITY_NONCE_PATTERN),
  }) satisfies z.ZodType<CommandArgs["getIdentityToken"]>,
  getGame: noArgs satisfies z.ZodType<CommandArgs["getGame"]>,
  requestFullscreen: noArgs satisfies z.ZodType<
    CommandArgs["requestFullscreen"]
  >,
  exitFullscreen: noArgs satisfies z.ZodType<CommandArgs["exitFullscreen"]>,
  close: z.strictObject({
    code: z.int().refine(isGuestCloseCode),
    message: z.string().max(MAX_CLOSE_MESSAGE_LENGTH).optional(),
  }) satisfies z.ZodType<CommandArgs["close"]>,
} satisfies { [K in Command]: z.ZodType<CommandArgs[K]> };

/** Parses a command's arguments; throws a ZodError when they are invalid. */
export function parseCommandArgs<K extends Command>(
  cmd: K,
  args: unknown,
): CommandArgs[K] {
  return commandSchemas[cmd].parse(args) as CommandArgs[K];
}
