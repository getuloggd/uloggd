"use client";

import { useParams } from "next/navigation";
import type { UiLang } from "@/shared/i18n/ui-text";
import { DRAFT_KINDS } from "@/features/drafts/drafts";
import {
  DraftsHeader,
  DraftsListSkeleton,
  DraftsTabsSkeleton,
  draftsPageClass,
} from "@/features/drafts/components/drafts-skeleton";

export default function Loading() {
  const { lang } = useParams<{ lang: string }>();
  // The dictionaries are server-only; the three tags are all this needs.
  const ui: UiLang = lang === "en" || lang === "es" ? lang : "pt-BR";
  return (
    <main className={draftsPageClass} aria-busy="true">
      <DraftsHeader lang={ui} />
      <section className="drafts-workspace">
        <DraftsTabsSkeleton count={DRAFT_KINDS.length + 1} />
        <DraftsListSkeleton />
      </section>
    </main>
  );
}
