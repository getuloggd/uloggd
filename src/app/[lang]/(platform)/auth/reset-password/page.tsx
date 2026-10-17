import { notFound } from "next/navigation";
import { ResetPasswordPanel } from "@/features/auth/components/reset-password-panel";
import { AuthStepFrame } from "@/features/auth/components/auth-step-frame";
import { hasLocale } from "@/shared/i18n/dictionaries";
export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <AuthStepFrame>
      <ResetPasswordPanel lang={lang} />
    </AuthStepFrame>
  );
}
