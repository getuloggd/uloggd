export type ApiIdentity =
  // A key never carries a passkey sign-in: it acts as its owner, but nobody
  // signed in to make the request.
  | { kind: "key"; keyId: string; profileId: string; scopes: string[] }
  | {
      kind: "session";
      profileId: string;
      sessionId: string;
      mfaVerified: boolean;
      passkeyVerified: boolean;
    };

export function holdsScope(identity: ApiIdentity, scope: string) {
  return identity.kind === "session" || identity.scopes.includes(scope);
}
