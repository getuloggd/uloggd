import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MfaChallenge } from "@/features/auth/components/mfa-challenge";
import { MfaChallengeFrame } from "@/features/auth/components/mfa-challenge-frame";
import { getAuthSession } from "@/server/auth/session";
import { headers } from "next/headers";
import { hasMfaChallengeCookie } from "@/integrations/better-auth/cookies";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { safeInternalNext } from "@/features/auth/auth-validation";
import { tri } from "@/shared/i18n/ui-text";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: tri(
      lang,
      "Verificação em duas etapas",
      "Two-factor authentication",
      "Verificación en dos pasos",
    ),
  };
}

export default async function MfaPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { next } = await searchParams;
  const destination = safeInternalNext(
    typeof next === "string" ? next : null,
    lang,
  );
  const current = await getAuthSession();
  const pending = hasMfaChallengeCookie((await headers()).get("cookie"));
  if (!current && !pending)
    redirect(`/${lang}/login?next=${encodeURIComponent(destination)}`);
  // Nothing owed (already verified, or no second factor): straight to where
  // the sign-in was going, not the home page.
  if (!pending && !mfaChallengeRequired(current)) redirect(destination);

  // Better Auth reads "trust this device" only on the pending challenge an
  // email and password sign-in leaves (the cookie, no session yet). A session
  // that exists is verified first and on its own path, which ignores it, and
  // giving up the code signs it out.
  return (
    <MfaChallengeFrame>
      <MfaChallenge
        lang={lang}
        canTrustDevice={pending && !current}
        signedIn={current !== null}
      />
    </MfaChallengeFrame>
  );
}
