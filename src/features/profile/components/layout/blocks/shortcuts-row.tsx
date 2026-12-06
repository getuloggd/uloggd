"use client";

import type { ReactNode } from "react";
import { useScrollFade } from "@/shared/hooks/use-scroll-fade";
import { cn } from "@/shared/utils/utils";
import { ALIGNED_ROW } from "../layout-grid";

/**
 * The row of shortcuts under the header (`.profile-stats`), which scrolls
 * sideways when its circles are wider than the column: on a phone, and at
 * 768px, where it was cut hard through "Retrospectiva" with nothing saying
 * there was more. It fades the edge with more beyond it, as the settings,
 * search and library tab rows do.
 */
export function ShortcutsRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const { ref, fade } = useScrollFade<HTMLElement>();
  return (
    <nav
      ref={ref}
      className={cn("profile-stats", ALIGNED_ROW, fade)}
      aria-label={label}
    >
      {children}
    </nav>
  );
}
