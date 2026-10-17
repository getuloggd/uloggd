/**
 * The state cookie of a Steam or Twitch connect, set when it starts and read
 * when the provider sends the browser back: the nonce the provider echoes,
 * the language to come back in, and the account that started it.
 *
 * The account is there because a browser can hold several ("Mudar de
 * conta"). Switching between the start and the provider's answer would
 * otherwise connect the Steam or Twitch account to whichever account is
 * active by then, so the callback refuses a state started by another one.
 */
export type ConnectState = {
  nonce: string;
  lang: string;
  /** Null for a state written before it named one: refused like a stranger. */
  profileId: string | null;
};

export function connectStateValue(state: {
  nonce: string;
  lang: string;
  profileId: string;
}) {
  return `${state.nonce}:${state.lang}:${state.profileId}`;
}

/**
 * The state a cookie holds, or null when it holds none. A value from before
 * the account was named (`nonce:lang`, left by the previous build while the
 * replicas roll) still gives its language, so the answer lands on the right
 * page, and no account, so the connect is refused.
 */
export function readConnectState(
  value: string | null | undefined,
): ConnectState | null {
  const [nonce, lang = "", profileId, ...rest] = (value ?? "").split(":");
  if (!nonce || rest.length) return null;
  return { nonce, lang, profileId: profileId || null };
}

/**
 * Whether the account signed in now is the one that started the connect.
 * The answer a refusal comes back with is `account_changed`.
 */
export function startedBy(state: ConnectState, profileId: string) {
  return state.profileId !== null && state.profileId === profileId;
}
