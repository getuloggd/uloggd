import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { ReloadError } from "@/components/ui/reload-error";
import {
  ShopHeader,
  shopPageClass,
} from "@/features/shop/components/shop-header";
import { ShopView } from "@/features/shop/components/shop-view";
import type {
  ShopAnswer,
  ShopInventoryAnswer,
} from "@/features/shop/shop-types";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const ui = lang === "en" || lang === "es" ? lang : "pt-BR";
  return {
    ...privatePageMetadata,
    title: tri(ui, "Loja", "Shop", "Tienda"),
  };
}

/**
 * `/shop`: the reader's minerals, the week's featured item, the shelves
 * and every item to browse, with a line on what they hold. Open to
 * visitors, who see the items and a way to sign in. Read per request
 * through the API, never cached: the ceilings and the balance are
 * somebody's own.
 */
export default async function ShopPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  const [shop, inventory] = await Promise.all([
    settleServer(serverApi.get<{ data: ShopAnswer }>("/shop")),
    user
      ? settleServer(
          serverApi.get<{ data: ShopInventoryAnswer }>(
            "/shop/inventory?limit=1",
          ),
        )
      : Promise.resolve({ data: null, error: null }),
  ]);
  return (
    <main className={shopPageClass}>
      <ShopHeader lang={lang} signedIn={user !== null} />
      {shop.data ? (
        <ShopView
          lang={lang}
          shop={shop.data.data}
          summary={inventory.data?.data.summary ?? null}
          signedIn={user !== null}
        />
      ) : (
        <ReloadError lang={lang} />
      )}
    </main>
  );
}
