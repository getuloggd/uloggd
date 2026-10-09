import { notFound } from "next/navigation";
import { AppPermissionsForm } from "@/features/developers/components/portal/app-permissions-form";
import { readPortalApp } from "@/features/developers/server/read-app";
import { hasLocale } from "@/shared/i18n/dictionaries";

export default async function PortalAppPermissionsPage({
  params,
}: {
  params: Promise<{ lang: string; id: string }>;
}) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  const app = await readPortalApp(id);
  return (
    <AppPermissionsForm
      lang={lang}
      appId={app.id}
      initial={app.scopes}
      activeKeys={app.active_keys}
    />
  );
}
