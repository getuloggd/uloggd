"use client";

import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { flagEmoji } from "@/shared/constants/countries";
import { withEmoji } from "@/shared/text/emoji";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A language is shown as its flag and its name.
 *
 * `region` is the country whose flag stands for the language, not the
 * language itself: a flag is a place and a language is not, which is why it
 * is written down here instead of being derived from the locale. The letters
 * stay in the menu beside each name, because a flag on its own is a guess.
 *
 * The flags go through the same twemoji pass as the rest of the site: a
 * Windows browser draws a flag emoji as the two letters it is made of, which
 * would have made the change do nothing there.
 *
 * It lives in the footer, under its own label, as a field the width of the
 * column: choosing a language is done once, and the header is for what is
 * done on every visit.
 */
export const LANGUAGES = [
  { locale: "pt-BR", short: "PT", region: "BR", label: "Português (Brasil)" },
  { locale: "en", short: "EN", region: "US", label: "English" },
  { locale: "es", short: "ES", region: "ES", label: "Español" },
] as const;

export function LocaleSwitcher({
  locale,
  labelId,
}: {
  locale: UiLang;
  /** The id of the visible label that names the field. */
  labelId?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const current = LANGUAGES.find((language) => language.locale === locale)!;

  function hrefFor(nextLocale: UiLang) {
    const segments = pathname.split("/");
    segments[1] = nextLocale;
    return segments.join("/") || `/${nextLocale}`;
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="group flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-10 border border-line bg-panel px-3.5 text-left text-13 font-semibold text-fg transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright data-popup-open:border-brand-bright"
        aria-labelledby={labelId}
        aria-label={
          labelId
            ? undefined
            : tri(locale, "Mudar idioma", "Change language", "Cambiar idioma")
        }
        data-ui
      >
        <span
          className="inline-flex flex-none items-center [&_.twemoji]:size-[17px] [&_.twemoji]:rounded-[3px]"
          aria-hidden
        >
          {withEmoji(flagEmoji(current.region))}
        </span>
        <span className="min-w-0 flex-1 truncate">{current.label}</span>
        <ChevronDown
          className="flex-none text-muted transition-transform duration-(--motion-quick) group-data-popup-open:rotate-180"
          size={16}
          aria-hidden
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="min-w-(--anchor-width) p-1.5"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
        >
          <DropdownMenu.Label>
            {tri(locale, "Idioma", "Language", "Idioma")}
          </DropdownMenu.Label>
          {LANGUAGES.map((language) => (
            <DropdownMenu.Item
              className="grid min-h-10 grid-cols-[auto_1fr_auto_16px] gap-2.5 font-normal [&>svg]:text-brand-bright"
              key={language.locale}
              onSelect={() => router.push(hrefFor(language.locale))}
            >
              <span
                className="inline-flex flex-none items-center [&_.twemoji]:size-4 [&_.twemoji]:rounded-[3px]"
                aria-hidden
              >
                {withEmoji(flagEmoji(language.region))}
              </span>
              <span>{language.label}</span>
              <small className="text-11 font-semibold text-muted">
                {language.short}
              </small>
              {language.locale === locale && (
                <Check
                  size={15}
                  aria-label={tri(
                    locale,
                    "Selecionado",
                    "Selected",
                    "Seleccionado",
                  )}
                />
              )}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
