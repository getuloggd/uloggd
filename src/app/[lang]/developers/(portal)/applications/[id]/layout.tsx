import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppIcon } from "@/features/developers/components/portal/app-icon";
import { AppTabs } from "@/features/developers/components/portal/app-tabs";
import { readPortalApp } from "@/features/developers/server/read-app";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

export default async function PortalAppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string; id: string }>;
}) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  const app = await readPortalApp(id);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center gap-4">
        <AppIcon name={app.name} iconUrl={app.icon_url} size={64} />
        <div className="flex min-w-0 flex-col gap-1">
          <Link
            className="w-fit text-12 font-semibold text-muted no-underline hover:text-brand-bright"
            href={`/${lang}/developers/applications`}
            data-ui
          >
            {tri(lang, "Aplicativos", "Applications", "Aplicaciones")}
          </Link>
          <h1 className="truncate text-[clamp(1.5rem,3vw,2rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-fg">
            {app.name}
          </h1>
        </div>
      </header>
      <AppTabs lang={lang} appId={app.id} />
      {children}
    </div>
  );
}
