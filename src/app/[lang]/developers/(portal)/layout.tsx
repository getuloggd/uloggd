import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import {
  PortalFrame,
  type PortalAccount,
} from "@/features/developers/components/portal/portal-frame";
import { serverApi, settleServer } from "@/server/api/api-server";
import { privatePageMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";

export const metadata = privatePageMetadata;

/**
 * The developer portal: signed in only, in a frame of its own. Signed out,
 * the sign-in page, and back here after it.
 */
export default async function PortalLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { data: me } = await settleServer(
    serverApi.get<{ owner: PortalAccount }>("/me"),
  );
  if (!me) redirect(`/${lang}/login?next=/${lang}/developers/home`);
  if (!me.owner.username) redirect(`/${lang}/onboarding/username`);
  return (
    <PortalFrame lang={lang} account={me.owner}>
      {children}
    </PortalFrame>
  );
}
