export type ApiIdentity =
  | { kind: "key"; keyId: string; profileId: string; scopes: string[] }
  | {
      kind: "session";
      profileId: string;
      sessionId: string;
      mfaVerified: boolean;
    };

export function holdsScope(identity: ApiIdentity, scope: string) {
  return identity.kind === "session" || identity.scopes.includes(scope);
}
