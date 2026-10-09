import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MfaChallenge } from "@/features/auth/components/mfa-challenge";
import { getAuthSession } from "@/server/auth/session";
import { headers } from "next/headers";
import { hasMfaChallengeCookie } from "@/integrations/better-auth/cookies";
import { mfaChallengeRequired } from "@/features/auth/mfa-challenge";
import { hasLocale } from "@/shared/i18n/dictionaries";

export const metadata: Metadata = { title: "Verificação em duas etapas" };

export default async function MfaPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const current = await getAuthSession();
  const pending = hasMfaChallengeCookie((await headers()).get("cookie"));
  if (!current && !pending) redirect(`/${lang}/login`);
  if (!pending && !mfaChallengeRequired(current)) redirect(`/${lang}`);

  return (
    <main className="mfa-challenge-page">
      <MfaChallenge lang={lang} />
    </main>
  );
}
