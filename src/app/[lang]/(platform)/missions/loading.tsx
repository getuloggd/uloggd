"use client";

import { useParams } from "next/navigation";
import type { UiLang } from "@/shared/i18n/ui-text";
import {
  MissionsHeader,
  MissionsSkeleton,
  missionsPageClass,
} from "@/features/missions/components/missions-header";

export default function Loading() {
  const { lang } = useParams<{ lang: string }>();
  // The dictionaries are server-only; the three tags are all this needs.
  const ui: UiLang = lang === "en" || lang === "es" ? lang : "pt-BR";
  return (
    <main className={missionsPageClass} aria-busy="true">
      <MissionsHeader lang={ui} />
      <MissionsSkeleton />
    </main>
  );
}
