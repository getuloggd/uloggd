import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { PortalShell } from "@/features/developers/components/portal/portal-shell";
import { getAuthUser } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";

export const metadata = privatePageMetadata;

/**
 * The developer portal: signed in only. The server checks the session (the
 * token that came with the request, nothing more) and the portal reads the
 * rest in the browser, so its pages appear at once and fill in.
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
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=/${lang}/developers/home`);
  return (
    <PortalShell lang={lang} email={user.email ?? ""}>
      {children}
    </PortalShell>
  );
}
