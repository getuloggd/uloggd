import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MfaChallenge } from "@/features/auth/components/mfa-challenge";
import { getAuthSession } from "@/server/auth/session";
import { headers } from "next/headers";
import { hasMfaChallengeCookie } from "@/integrations/better-auth/cookies";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { safeInternalNext } from "@/features/auth/auth-validation";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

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

  return (
    <main className="mfa-challenge-page">
      <MfaChallenge lang={lang} />
    </main>
  );
}
