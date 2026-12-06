"use client";

import { useParams } from "next/navigation";
import type { UiLang } from "@/shared/i18n/ui-text";
import {
  ReleasesHeader,
  ReleasesSkeleton,
  releasesPageClass,
} from "@/features/library/components/releases-header";

export default function Loading() {
  const { lang } = useParams<{ lang: string }>();
  // The dictionaries are server-only; the three tags are all this needs.
  const ui: UiLang = lang === "en" || lang === "es" ? lang : "pt-BR";
  return (
    <main className={releasesPageClass} aria-busy="true">
      <ReleasesHeader lang={ui} />
      <ReleasesSkeleton />
    </main>
  );
}
