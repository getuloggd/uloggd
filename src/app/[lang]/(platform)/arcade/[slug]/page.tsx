import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ARCADE_SLUG, type AppPageResponse } from "@/features/arcade/contracts";
import {
  ArcadeStorePage,
  type StoreApp,
} from "@/features/arcade/components/store/store-page";
import { arcadeColumnClass } from "@/features/arcade/components/store/directory";
import { ServerReadError } from "@/components/ui/server-read-error";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";
import { socialMetadata } from "@/server/seo/seo";
import { isReadAccessFailure } from "@/shared/api/api-client";
import { getSiteConfig } from "@/shared/constants/site-config";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = { params: Promise<{ lang: string; slug: string }> };

/** The approved listing, read once for the metadata and the page. */
const readApp = cache((slug: string) =>
  settleServer(
    serverApi.get<AppPageResponse>(`/arcade/apps/${encodeURIComponent(slug)}`),
  ),
);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!hasLocale(lang) || !ARCADE_SLUG.test(slug)) return {};
  const { data } = await readApp(slug);
  if (!data) return { title: "Arcade" };
  const app = data.data;
  return {
    title: app.name,
    description: app.tagline,
    ...socialMetadata({
      lang,
      path: `/arcade/${app.slug}`,
      title: app.name,
      description: app.tagline,
      // The card beside this page (opengraph-image.tsx) answers: its cover
      // drawn wide, where the raw upload was a small summary picture.
      image: null,
    }),
  };
}

export default async function ArcadeStoreRoute({ params }: Props) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  // A slug no game could have (upper case, one letter, a dot): the API
  // refuses it as a bad request, which would read as a failed load.
  if (!ARCADE_SLUG.test(slug)) notFound();
  const [{ data, error }, user] = await Promise.all([
    readApp(slug),
    getAuthUser(),
  ]);
  // Not listed, hidden, suspended or never there: the same 404 for all.
  if (!data && isReadAccessFailure(error)) notFound();
  if (!data)
    return (
      <main className={arcadeColumnClass}>
        <ServerReadError
          lang={lang}
          what={tri(lang, "este jogo", "this game", "este juego")}
        />
      </main>
    );
  return (
    <ArcadeStorePage
      app={data.data as StoreApp}
      lang={lang}
      signedIn={Boolean(user)}
      contactEmail={getSiteConfig().contactEmail}
    />
  );
}
