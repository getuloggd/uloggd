"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useEffect, useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

const STORAGE_KEY = "uloggd_sidebar_collapsed";

export function SidebarCollapseButton({ lang }: { lang: UiLang }) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let readyFrame = 0;
    const hydrate = window.setTimeout(() => {
      let saved = false;
      try {
        saved = window.localStorage.getItem(STORAGE_KEY) === "true";
      } catch {
        // Keep the expanded default when browser storage is unavailable.
      }
      setCollapsed(saved);
      document.documentElement.toggleAttribute("data-sidebar-collapsed", saved);
      readyFrame = window.requestAnimationFrame(() => {
        document.documentElement.setAttribute("data-sidebar-ready", "");
      });
    }, 0);
    return () => {
      window.clearTimeout(hydrate);
      window.cancelAnimationFrame(readyFrame);
    };
  }, []);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.documentElement.toggleAttribute("data-sidebar-collapsed", next);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next));
    } catch {
      // Collapsing still works for the current page without persistence.
    }
  }

  const label = collapsed
    ? tri(lang, "Expandir sidebar", "Expand sidebar", "Expandir barra lateral")
    : tri(
        lang,
        "Recolher sidebar",
        "Collapse sidebar",
        "Contraer barra lateral",
      );

  return (
    <Tooltip label={label} side="right">
      <button
        className={[
          "fixed top-4.5 left-[calc(var(--sidebar-width)-14px)] z-31 grid size-7 place-items-center",
          "rounded-7 border border-control bg-raised p-0 text-muted",
          "transition-[background-color,color,transform] duration-(--motion-instant) ease-out",
          "hover:bg-hover hover:text-fg active:scale-97",
          "sidebar-ready:[transition:left_var(--motion-normal)_var(--ease-out),background-color_var(--motion-instant)_var(--ease-out),color_var(--motion-instant)_var(--ease-out),transform_var(--motion-instant)_var(--ease-out)]",
          // Under 1100px the rail is not a choice, so nothing to toggle.
          "max-[1100px]:hidden",
        ].join(" ")}
        data-ui
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-pressed={collapsed}
      >
        {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
      </button>
    </Tooltip>
  );
}
