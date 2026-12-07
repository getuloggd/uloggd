import Link from "next/link";
import { Package, Store } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export const shopPageClass =
  "w-full min-w-0 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18";

/**
 * The top of `/shop`. Its own file because the route's loading state draws
 * it too: it holds nothing that has to be fetched. A signed-in reader gets
 * the way to their inventory beside the title.
 */
export function ShopHeader({
  lang,
  signedIn = false,
}: {
  lang: UiLang;
  signedIn?: boolean;
}) {
  return (
    <PageHeader
      title={tri(lang, "Loja", "Shop", "Tienda")}
      lead={tri(
        lang,
        "Itens para a sua sequência de missões e molduras para o seu avatar, pagos com os minérios da sua carteira.",
        "Items for your mission streak and frames for your avatar, paid with the minerals in your wallet.",
        "Artículos para tu racha de misiones y marcos para tu avatar, pagados con los minerales de tu cartera.",
      )}
      actions={
        signedIn ? (
          <Link
            href={`/${lang}/shop/inventory`}
            className={buttonClass({ tone: "neutral", size: "md" })}
            data-shop-header-inventory
            data-ui
          >
            <Package size={15} aria-hidden />
            {tri(lang, "Meu inventário", "My inventory", "Mi inventario")}
          </Link>
        ) : undefined
      }
      className="mb-7 sm:mb-9"
    />
  );
}

/** The top of `/shop/inventory`, with the way back to the shop's items. */
export function InventoryHeader({ lang }: { lang: UiLang }) {
  return (
    <PageHeader
      title={tri(lang, "Meu inventário", "My inventory", "Mi inventario")}
      lead={tri(
        lang,
        "O que você comprou, ganhou de presente e deu na Loja, e o que cada item fez.",
        "What you bought, received and gave in the shop, and what each item did.",
        "Lo que compraste, recibiste y regalaste en la Tienda, y lo que hizo cada artículo.",
      )}
      actions={
        <Link
          href={`/${lang}/shop`}
          className={buttonClass({ tone: "neutral", size: "md" })}
          data-ui
        >
          <Store size={15} aria-hidden />
          {tri(lang, "Ver a Loja", "See the shop", "Ver la Tienda")}
        </Link>
      }
      className="mb-7 sm:mb-9"
    />
  );
}

/** The featured item, the shelves and the items, waiting. */
export function ShopSkeleton() {
  return (
    <div className="grid gap-8" aria-hidden>
      <span className="skeleton-block block h-24 rounded-12" />
      <span className="skeleton-block block h-56 rounded-12" />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <span key={index} className="skeleton-block block h-72 rounded-12" />
        ))}
      </div>
    </div>
  );
}

/** The holdings, the filters and the list, waiting. */
export function InventorySkeleton() {
  return (
    <div className="grid gap-6" aria-hidden>
      <div className="grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <span key={index} className="skeleton-block block h-20 rounded-12" />
        ))}
      </div>
      <span className="skeleton-block block h-10 rounded-10" />
      {Array.from({ length: 4 }, (_, index) => (
        <span key={index} className="skeleton-block block h-18 rounded-12" />
      ))}
    </div>
  );
}
