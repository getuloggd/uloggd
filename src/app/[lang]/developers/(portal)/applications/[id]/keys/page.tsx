import { notFound } from "next/navigation";
import { AppKeysPanel } from "@/features/developers/components/portal/app-keys-panel";
import { readPortalApp } from "@/features/developers/server/read-app";
import { hasLocale } from "@/shared/i18n/dictionaries";

export default async function PortalAppKeysPage({
  params,
}: {
  params: Promise<{ lang: string; id: string }>;
}) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  const app = await readPortalApp(id);
  return (
    <AppKeysPanel
      lang={lang}
      appId={app.id}
      keys={app.keys}
      hasScopes={app.scopes.length > 0}
    />
  );
}
