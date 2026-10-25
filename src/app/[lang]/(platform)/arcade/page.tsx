import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { DirectoryResponse } from "@/features/arcade/contracts";
import { ArcadeDirectory } from "@/features/arcade/components/store/directory";
import { DIRECTORY_PAGE_SIZE } from "@/features/arcade/components/store/store-words";
import { serverApi, settleServer } from "@/server/api/api-server";
import { socialMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function searchOf(value: string | string[] | undefined) {
  return (typeof value === "string" ? value : "").trim().slice(0, 80);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = "Arcade";
  const description = tri(
    lang,
    "Jogos de navegador feitos pela comunidade e revisados pelo uloggd.",
    "Browser games made by the community and reviewed by uloggd.",
    "Juegos de navegador hechos por la comunidad y revisados por uloggd.",
  );
  return {
    title,
    description,
    // The card beside this page (opengraph-image.tsx) answers.
    ...socialMetadata({
      lang,
      path: "/arcade",
      title,
      description,
      image: null,
    }),
  };
}

export default async function ArcadeDirectoryPage({
  params,
  searchParams,
}: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const query = searchOf((await searchParams).q);
  const read = new URLSearchParams({ limit: String(DIRECTORY_PAGE_SIZE) });
  if (query) read.set("q", query);
  const { data } = await settleServer(
    serverApi.get<DirectoryResponse>(`/arcade/apps?${read}`),
  );
  return <ArcadeDirectory lang={lang} query={query} page={data} />;
}
