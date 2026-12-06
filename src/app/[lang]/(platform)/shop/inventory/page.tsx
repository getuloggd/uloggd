import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { ReloadError } from "@/components/ui/reload-error";
import {
  InventoryHeader,
  shopPageClass,
} from "@/features/shop/components/shop-header";
import { InventoryView } from "@/features/shop/components/inventory-view";
import {
  inventorySearch,
  readInventoryQuery,
} from "@/features/shop/inventory-query";
import type { ShopInventoryAnswer } from "@/features/shop/shop-types";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const ui = lang === "en" || lang === "es" ? lang : "pt-BR";
  return {
    ...privatePageMetadata,
    title: tri(ui, "Meu inventário", "My inventory", "Mi inventario"),
  };
}

/**
 * `/shop/inventory`: everything the reader holds or held from the shop,
 * filtered by category, state and a search, newest first or by name. The
 * filters live in the address, so a filtered view can be reloaded and
 * shared with oneself; the first page is read here, the next ones in the
 * browser.
 */
export default async function InventoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=/${lang}/shop/inventory`);
  const asked = await searchParams;
  const query = readInventoryQuery((name) => {
    const value = asked[name];
    return Array.isArray(value) ? value[0] : value;
  });
  const answer = await settleServer(
    serverApi.get<{ data: ShopInventoryAnswer; next_cursor: string | null }>(
      `/shop/inventory${inventorySearch(query, { lang })}`,
    ),
  );
  return (
    <main className={shopPageClass}>
      <InventoryHeader lang={lang} />
      {answer.data ? (
        <InventoryView
          key={inventorySearch({ ...query, q: "" })}
          lang={lang}
          query={query}
          answer={answer.data.data}
          nextCursor={answer.data.next_cursor}
        />
      ) : (
        <ReloadError lang={lang} />
      )}
    </main>
  );
}
