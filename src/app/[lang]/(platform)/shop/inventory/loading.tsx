"use client";

import { useParams } from "next/navigation";
import type { UiLang } from "@/shared/i18n/ui-text";
import {
  InventoryHeader,
  InventorySkeleton,
  shopPageClass,
} from "@/features/shop/components/shop-header";

export default function Loading() {
  const { lang } = useParams<{ lang: string }>();
  // The dictionaries are server-only; the three tags are all this needs.
  const ui: UiLang = lang === "en" || lang === "es" ? lang : "pt-BR";
  return (
    <main className={shopPageClass} aria-busy="true">
      <InventoryHeader lang={ui} />
      <InventorySkeleton />
    </main>
  );
}
