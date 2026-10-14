import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { getAuth } from "./auth";
import { hasAuthSessionCookie } from "@/integrations/better-auth/cookies";
import { serverApi, settleServer } from "@/server/api/api-server";

export type AuthUser = {
  id: string;
  email: string | null;
  sessionId: string;
  mfaVerified: boolean;
  /** This session signed in with a passkey (Arcade staff review needs it). */
  passkeyVerified: boolean;
};
export type AuthSession = {
  user: AuthUser;
  twoFactorEnabled: boolean;
  legacyMfaReenrollment: boolean;
  legacyPasskeyReenrollment: boolean;
  /** When this session started: a recent sign-in is a proof of presence. */
  signedInAt: Date;
};

export async function sessionFromHeaders(
  requestHeaders: Headers,
): Promise<AuthSession | null> {
  if (!hasAuthSessionCookie(requestHeaders.get("cookie"))) return null;
  const current = await getAuth().api.getSession({ headers: requestHeaders });
  if (!current) return null;
  return {
    user: {
      id: current.user.id,
      email: current.user.email,
      sessionId: current.session.id,
      mfaVerified: current.session.mfaVerified === true,
      passkeyVerified: current.session.passkeyVerified === true,
    },
    twoFactorEnabled: current.user.twoFactorEnabled === true,
    legacyMfaReenrollment: current.user.legacyMfaReenrollment === true,
    legacyPasskeyReenrollment: current.user.legacyPasskeyReenrollment === true,
    signedInAt: new Date(current.session.createdAt),
  };
}

export const getAuthSession = cache(async () =>
  sessionFromHeaders(new Headers(await headers())),
);
export const getAuthUser = cache(
  async (): Promise<AuthUser | null> => (await getAuthSession())?.user ?? null,
);

export const getNavigationAccount = cache(async () => {
  const user = await getAuthUser();
  if (!user) return null;
  const { data } = await settleServer(
    serverApi.get<{
      owner: {
        username: string | null;
        display_name: string | null;
        avatar_url: string | null;
        verified: boolean;
        role: "USER" | "MODERATOR" | "ADMIN";
      };
    }>("/me"),
  );
  const profile = data?.owner;
  return {
    id: user.id,
    email: user.email ?? "",
    username: profile?.username ?? null,
    displayName: profile?.display_name ?? null,
    avatarUrl: profile?.avatar_url ?? null,
    verified: profile?.verified ?? false,
    role: profile?.role ?? "USER",
  };
});
