"use client";

import { Autocomplete } from "@base-ui/react/autocomplete";
import { Search } from "lucide-react";
import { usePathname } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { shallowNavigate } from "@/components/shared/shallow-link";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { useStill } from "@/shared/hooks/use-still";
import { cn } from "@/shared/utils/utils";
import {
  matchesSettingsSearch,
  settingsSearchItems,
  type SettingsSearchItem,
} from "../settings-search-index";

/** Parameters that belong to one visit of one tab, never carried to another. */
export const ONE_VISIT_PARAMS = ["twitch", "steam", "email", "error"];

/**
 * Scrolls to a card once its tab is on screen, and moves focus to its
 * heading so a screen reader announces where the reader arrived.
 *
 * The tab changes through the address, and the panel only exists (or stops
 * being hidden) on the render after that, so this waits for it a frame at a
 * time. A card whose heading has no id yet falls back to the top of its tab.
 */
export function revealSettingsCard(id: string, tab: string, still: boolean) {
  let frames = 0;
  const step = () => {
    const panel = document.getElementById(`settings-panel-${tab}`);
    const ready = panel && !panel.hidden;
    const target = ready
      ? (document.getElementById(id) ?? (frames > 20 ? panel : null))
      : null;
    if (!target) {
      if (++frames < 90) window.requestAnimationFrame(step);
      return;
    }
    target.scrollIntoView({
      block: "start",
      behavior: still ? "auto" : "smooth",
    });
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
  };
  window.requestAnimationFrame(step);
}

/**
 * Finds any setting by name and goes straight to its card.
 *
 * Nine tabs and some thirty cards, with most of the tabs off the edge of a
 * phone, is a lot to look through for "e-mail" or "bloqueados". Matches any
 * locale's title and a few other words for the same thing, so "2fa" or
 * "password" finds the card in Portuguese too.
 */
export function SettingsSearch({ lang }: { lang: UiLang }) {
  const pathname = usePathname();
  const still = useStill();
  const field = useRef<HTMLLabelElement>(null);
  const items = useMemo(() => settingsSearchItems(lang), [lang]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const matches = useMemo(
    () => items.filter((item) => matchesSettingsSearch(item, query)),
    [items, query],
  );

  function go(item: SettingsSearchItem) {
    setQuery("");
    setOpen(false);
    const params = new URLSearchParams(window.location.search);
    params.set("tab", item.tab);
    for (const key of ONE_VISIT_PARAMS) params.delete(key);
    shallowNavigate(`${pathname}?${params.toString()}#${item.id}`, {
      replace: true,
    });
    revealSettingsCard(item.id, item.tab, still);
  }

  return (
    <Autocomplete.Root
      items={matches}
      filter={null}
      itemToStringValue={(item: SettingsSearchItem) => item.title}
      value={query}
      onValueChange={(next, details) => {
        // Picking a result fills the field with its title, after the item's
        // own click has run `go`, which empties it; the field kept the title
        // of the card it had just gone to. The fill is ignored here.
        if (details.reason === "item-press") return;
        setQuery(next);
        setOpen(next.trim() !== "");
      }}
      open={open && query.trim() !== ""}
      onOpenChange={setOpen}
      autoHighlight
      limit={8}
    >
      <label
        ref={field}
        className={cn(
          "flex min-h-11 w-full min-w-0 cursor-text items-center gap-2 rounded-10 border border-field bg-(--field-fill) px-3 text-muted",
          "transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover focus-within:border-brand-bright",
          "has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright",
          // Narrower until 768px, where the rail leaves the title and the
          // field less room than "Configurações" and 288px take side by side.
          "sm:min-h-10 sm:w-60 md:w-72",
        )}
      >
        <Search size={15} aria-hidden className="flex-none" />
        <span className="sr-only">
          {tri(
            lang,
            "Buscar nas configurações",
            "Search settings",
            "Buscar en los ajustes",
          )}
        </span>
        <Autocomplete.Input
          className="h-full min-w-0 flex-1 bg-transparent text-13 text-fg outline-none placeholder:text-muted"
          placeholder={tri(
            lang,
            "Buscar configuração…",
            "Find a setting…",
            "Buscar un ajuste…",
          )}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
        />
      </label>
      <Autocomplete.Portal>
        <Autocomplete.Positioner
          className="z-(--layer-popover) outline-none"
          anchor={field}
          sideOffset={6}
          align="end"
        >
          <Autocomplete.Popup
            className={menuPanelClass(
              "w-(--anchor-width) max-w-(--available-width) min-w-0",
            )}
          >
            <Autocomplete.Empty>
              <p className="m-0 px-2.25 py-2.5 text-11 text-muted">
                {tri(
                  lang,
                  "Nenhuma configuração com esse nome.",
                  "No setting by that name.",
                  "Ningún ajuste con ese nombre.",
                )}
              </p>
            </Autocomplete.Empty>
            {/* The room Base UI measured, less the panel's padding and
                border around the list (12px), which had run past it. */}
            <Autocomplete.List className="flex max-h-[min(22rem,calc(var(--available-height)-12px))] flex-col overflow-y-auto overscroll-contain outline-none">
              {(item: SettingsSearchItem) => (
                <Autocomplete.Item
                  key={item.id}
                  value={item}
                  onClick={() => go(item)}
                  className={menuItemClass({
                    className: "justify-between gap-3",
                  })}
                >
                  <span className="min-w-0 truncate text-12 text-fg">
                    {item.title}
                  </span>
                  <span className="flex-none text-10 text-muted">
                    {item.section}
                  </span>
                </Autocomplete.Item>
              )}
            </Autocomplete.List>
          </Autocomplete.Popup>
        </Autocomplete.Positioner>
      </Autocomplete.Portal>
    </Autocomplete.Root>
  );
}
