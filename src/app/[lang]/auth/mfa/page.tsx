import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { MfaChallenge } from "@/features/auth/components/mfa-challenge";
import { getAuthUser, getSupabase } from "@/integrations/supabase/auth/session";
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
  const supabase = await getSupabase();
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login`);
  const challenge = await mfaChallengeRequired(supabase);
  if (challenge !== true) redirect(`/${lang}`);

  return (
    <main className="mfa-challenge-page">
      <MfaChallenge lang={lang} />
    </main>
  );
}
