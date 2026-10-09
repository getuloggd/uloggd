"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  THEME_STORAGE_KEY,
  type ThemePreference,
} from "@/features/settings/theme";
import { THEME_CHANGE_EVENT, saveThemePreference } from "./theme-manager";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

function readPreference(): ThemePreference | null {
  try {
    return (
      (localStorage.getItem(THEME_STORAGE_KEY) as ThemePreference) ?? "auto"
    );
  } catch {
    return "auto";
  }
}
function subscribe(changed: () => void) {
  window.addEventListener(THEME_CHANGE_EVENT, changed);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, changed);
    window.removeEventListener("storage", changed);
  };
}

/**
 * System, light or dark, as three icons: the quick switch for pages that
 * have no settings of their own (the developer docs and portal). It saves
 * the same preference Configurações → Aparência does; a gray, onyx or custom
 * theme chosen there simply shows no icon lit here.
 */
export function ThemeSwitch({
  lang,
  className,
}: {
  lang: UiLang;
  className?: string;
}) {
  const current = useSyncExternalStore(subscribe, readPreference, () => null);
  const options = [
    {
      value: "auto",
      icon: Monitor,
      label: tri(lang, "Sistema", "System", "Sistema"),
    },
    { value: "light", icon: Sun, label: tri(lang, "Claro", "Light", "Claro") },
    { value: "dark", icon: Moon, label: tri(lang, "Escuro", "Dark", "Oscuro") },
  ] as const;
  return (
    <div
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full border border-line bg-panel p-0.5",
        className,
      )}
      role="radiogroup"
      aria-label={tri(lang, "Tema", "Theme", "Tema")}
    >
      {options.map(({ value, icon: Icon, label }) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={current === value}
          aria-label={label}

          className={cn(
            "grid size-7 cursor-pointer place-items-center rounded-full transition-colors duration-(--motion-quick) focus-visible:outline-2 focus-visible:outline-brand-bright",
            current === value ? "bg-hover text-fg" : "text-muted hover:text-fg",
          )}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            saveThemePreference(value);
          }}
          data-ui
        >
          <Icon size={15} aria-hidden />
        </button>
      ))}
    </div>
  );
}
