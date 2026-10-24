"use client";

import { Picker } from "emoji-mart";
import { useEffect, useEffectEvent, useRef } from "react";
import { THEME_CHANGE_EVENT } from "@/features/settings/components/theme-manager";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  emojiImageUrl,
  emojiSheetUrl,
  pickerHeightClass,
  pickerLocale,
  pickerTheme,
  rgbTriplet,
  type PickerLocale,
} from "./emoji-picker-options";
import { loadEmojiData } from "./emoji-data";

/** The custom element `new Picker()` returns, with the one method used. */
type PickerElement = HTMLElement & {
  update(props: Record<string, unknown>): void;
};

/*
 * The data and the words are our own chunks (Next emits each JSON as one),
 * passed in whole, so emoji-mart never fetches its CDN: nothing new for the
 * content security policy, whose `connect-src` would refuse it anyway.
 * English is built into emoji-mart.
 */
// The `:` list's own loader (`emoji-data.ts`): one download for both.
const loadData = loadEmojiData;
const loadWords = (locale: PickerLocale) =>
  locale === "pt"
    ? import("@emoji-mart/data/i18n/pt.json").then((module) => module.default)
    : locale === "es"
      ? import("@emoji-mart/data/i18n/es.json").then((module) => module.default)
      : Promise.resolve(undefined);

/** Starts the downloads the picker waits on, before it is asked for. */
export function preloadEmojiPicker(lang: UiLang) {
  void loadData();
  void loadWords(pickerLocale(lang));
}

/** A token's colour where the picker is, as emoji-mart's "r, g, b". */
function tokenTriplet(where: HTMLElement, token: string) {
  const probe = document.createElement("span");
  probe.hidden = true;
  probe.style.color = `var(${token})`;
  where.append(probe);
  const triplet = rgbTriplet(getComputedStyle(probe).color);
  probe.remove();
  return triplet;
}

/**
 * emoji-mart's colours from the site's tokens: the popup's surface, the
 * text, the bright accent (3:1 for the focused search box's ring in every
 * theme) and the field fill. They are computed rather than named because its
 * stylesheet reads them as "r, g, b" channels. The rest of its variables are
 * the host's classes, below.
 */
function paint(picker: PickerElement, where: HTMLElement) {
  for (const [property, token] of [
    ["--rgb-background", "--color-overlay"],
    ["--rgb-color", "--color-fg"],
    ["--rgb-accent", "--color-brand-bright"],
    ["--rgb-input", "--field-fill"],
  ]) {
    const triplet = tokenTriplet(where, token);
    if (triplet) picker.style.setProperty(property, triplet);
    else picker.style.removeProperty(property);
  }
}

/*
 * emoji-mart's other variables, set on its element, which wins over its
 * shadow root's `:host` rule: the hover fill (it also fills the search box
 * at rest), the scrollbar's hover, the interface font and type, a corner
 * inside the popup's 10 px one and no shadow of its own, since the popup
 * draws one.
 */
const hostClass = cn(
  pickerHeightClass,
  "[--border-radius:9px] [--shadow:none] [--font-size:var(--text-13)]",
  "[--font-family:var(--font-interface)]",
  "[--color-border:var(--color-hover)] [--color-border-over:var(--color-line-strong)]",
);

/**
 * emoji-mart's transitions are its own, inside its shadow root, where the
 * site's reduced-motion switch (`data-reduce-motion` on the root) cannot
 * reach; it follows the system's setting itself.
 */
const STILL = "#root{--duration:0s;--duration-fast:0s;--duration-instant:0s}";

/**
 * emoji-mart's picker, mounted as its web component (`@emoji-mart/react`
 * does not accept React 19), drawing Twemoji 17 from our own sheets. It
 * loads with its chunk, from `EmojiButton`, which owns the popover, the
 * placeholder and where focus goes.
 *
 * `onSelect` gets the emoji as Unicode, skin tone included.
 */
export function EmojiPicker({
  lang,
  perLine,
  autoFocus,
  onSelect,
  onReady,
}: {
  lang: UiLang;
  /** Emoji per row (`pickerPerLine`), fixed while it is open. */
  perLine: number;
  /** Focus the search box once drawn; off under a finger, where it would open the keyboard. */
  autoFocus: boolean;
  onSelect: (emoji: string) => void;
  /** Called once the grid is drawn, to take the placeholder away. */
  onReady: () => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const select = useEffectEvent((emoji: string) => onSelect(emoji));
  const ready = useEffectEvent(() => onReady());

  useEffect(() => {
    const where = mount.current;
    if (!where) return;
    const root = document.documentElement;
    const locale = pickerLocale(lang);
    let picker: PickerElement | null = null;
    let drawn: MutationObserver | null = null;
    let cancelled = false;

    const restyle = () => {
      if (!picker) return;
      picker.update({ theme: pickerTheme(root.dataset.theme) });
      paint(picker, where);
    };
    // The theme can change while the picker is open: from Settings or
    // another tab (the event), or with the system's while it is automatic,
    // which changes the attribute without one.
    const themes = new MutationObserver(restyle);

    void Promise.all([loadData(), loadWords(locale)]).then(([data, words]) => {
      if (cancelled) return;
      picker = new Picker({
        data,
        i18n: words,
        locale,
        set: "twitter",
        theme: pickerTheme(root.dataset.theme),
        getSpritesheetURL: () => emojiSheetUrl(window.devicePixelRatio),
        getImageURL: (_set: string, unified: string) => emojiImageUrl(unified),
        onEmojiSelect: (emoji: { native?: string }) => {
          if (emoji.native) select(emoji.native);
        },
        // emoji-mart focuses its search box on mount with a bare focus(),
        // which scrolled the page to the top when the picker opened from a
        // comment field low on a list's page (2026-10-24). The box is
        // focused here instead, once drawn, without scrolling.
        autoFocus: false,
        perLine,
        maxFrequentRows: 2,
        emojiButtonRadius: "6px",
      }) as unknown as PickerElement;
      picker.className = hostClass;
      paint(picker, where);
      if (root.dataset.reduceMotion === "true") {
        const still = document.createElement("style");
        still.textContent = STILL;
        picker.shadowRoot?.append(still);
      }
      // The grid is drawn into the shadow root once emoji-mart has read its
      // data; until then the placeholder stays.
      const shadow = picker.shadowRoot;
      if (shadow) {
        drawn = new MutationObserver(() => {
          if (!shadow.querySelector("#root")) return;
          drawn?.disconnect();
          if (autoFocus)
            shadow
              .querySelector<HTMLInputElement>('input[type="search"]')
              ?.focus({ preventScroll: true });
          ready();
        });
        drawn.observe(shadow, { childList: true });
      }
      where.append(picker);
      themes.observe(root, {
        attributes: true,
        attributeFilter: ["data-theme"],
      });
      window.addEventListener(THEME_CHANGE_EVENT, restyle);
    });

    return () => {
      cancelled = true;
      drawn?.disconnect();
      themes.disconnect();
      window.removeEventListener(THEME_CHANGE_EVENT, restyle);
      picker?.remove();
    };
  }, [lang, perLine, autoFocus]);

  return <div ref={mount} className="col-start-1 row-start-1 flex min-w-0" />;
}
