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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";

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
 * the same preference Configurações → Aparência does; a gray or onyx theme
 * chosen there simply shows no icon lit here.
 *
 * Built on the shared radio group, so it is one tab stop that the arrow keys
 * move within, as a radio group is everywhere else. The buttons it replaced
 * wore the radio roles without the behaviour: three tab stops, and arrows
 * that did nothing. Each option is 32px, and 40px on a touch screen.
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
    <RadioGroup
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full border border-line bg-panel p-0.5",
        className,
      )}
      value={current}
      onValueChange={(value) => saveThemePreference(value as ThemePreference)}
      aria-label={tri(lang, "Tema", "Theme", "Tema")}
    >
      {options.map(({ value, icon: Icon, label }) => (
        <RadioGroupItem
          key={value}
          value={value}
          aria-label={label}
          className="group grid size-8 place-items-center rounded-full pointer-coarse:size-10"
          // Inside the portal's account menu: a click here chooses a theme,
          // it is not a click on the menu.
          onClick={(event) => event.stopPropagation()}
        >
          <span className="grid size-7 place-items-center rounded-full text-muted transition-colors duration-(--motion-quick) group-hover:text-fg group-data-checked:bg-hover group-data-checked:text-fg pointer-coarse:size-9">
            <Icon size={15} aria-hidden />
          </span>
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}
