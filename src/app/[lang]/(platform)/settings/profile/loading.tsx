"use client";

import { useSearchParams } from "next/navigation";
import { SettingsSkeleton } from "@/features/settings/components/settings-skeleton";
import { parseSettingsTab } from "@/features/settings/settings-tabs";

/** This address only forwards to ?tab=, Perfil unless it names another. */
export default function Loading() {
  const params = useSearchParams();
  return (
    <SettingsSkeleton tab={parseSettingsTab(params.get("tab") ?? "profile")} />
  );
}
