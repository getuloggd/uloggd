"use client";

import { useSearchParams } from "next/navigation";
import { SettingsSkeleton } from "@/features/settings/components/settings-skeleton";
import { parseSettingsTab } from "@/features/settings/settings-tabs";

/** The shape of the tab that was asked for, not always General's. */
export default function Loading() {
  const params = useSearchParams();
  return <SettingsSkeleton tab={parseSettingsTab(params.get("tab"))} />;
}
