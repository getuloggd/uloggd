"use client";

import type { CSSProperties, ReactNode } from "react";
import { useScrollFade } from "@/shared/hooks/use-scroll-fade";
import { cn } from "@/shared/utils/utils";

/**
 * The row of shortcuts under the header (`.profile-stats`), which scrolls
 * sideways when its circles are wider than the column: on a phone, and at
 * 768px, where it was cut hard through "Retrospectiva" with nothing saying
 * there was more. It fades the edge with more beyond it, as the settings,
 * search and library tab rows do. In a canvas the row wraps (`style`), so
 * nothing scrolls and nothing fades.
 */
export function ShortcutsRow({
  label,
  style,
  children,
}: {
  label: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const { ref, fade } = useScrollFade<HTMLElement>();
  return (
    <nav
      ref={ref}
      className={cn("profile-stats", fade)}
      aria-label={label}
      style={style}
    >
      {children}
    </nav>
  );
}
