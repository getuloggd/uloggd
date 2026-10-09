import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalHome } from "@/features/developers/components/portal/portal-home";
import type { DeveloperApp } from "@/features/developers/app-types";
import type { PortalAccount } from "@/features/developers/components/portal/portal-frame";
import { serverApi } from "@/server/api/api-server";
import { hasLocale } from "@/shared/i18n/dictionaries";

export const metadata: Metadata = { title: "Developer Portal" };

export default async function PortalHomePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const [{ owner }, { data: apps }] = await Promise.all([
    serverApi.get<{ owner: PortalAccount }>("/me"),
    serverApi.get<{ data: DeveloperApp[] }>("/account/apps"),
  ]);
  return (
    <PortalHome
      lang={lang}
      name={owner.display_name || owner.username || ""}
      apps={apps}
    />
  );
}
