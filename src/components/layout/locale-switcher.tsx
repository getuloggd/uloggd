"use client";

import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { flagEmoji } from "@/shared/constants/countries";
import { withEmoji } from "@/shared/text/emoji";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A language is shown as its flag rather than as two letters.
 *
 * `region` is the country whose flag stands for the language, not the
 * language itself: a flag is a place and a language is not, which is why it
 * is written down here instead of being derived from the locale. The letters
 * stay in the menu beside each name, because a flag on its own is a guess
 * and this is the one place with room to say which is which.
 *
 * The flags go through the same twemoji pass as the rest of the site: a
 * Windows browser draws a flag emoji as the two letters it is made of, which
 * would have made the change do nothing there.
 */
const languages = [
  { locale: "pt-BR", short: "PT", region: "BR", label: "Português" },
  { locale: "en", short: "EN", region: "US", label: "English" },
  { locale: "es", short: "ES", region: "ES", label: "Español" },
] as const;

export function LocaleSwitcher({ locale }: { locale: UiLang }) {
  const pathname = usePathname();
  const router = useRouter();
  const current = languages.find((language) => language.locale === locale)!;

  function hrefFor(nextLocale: UiLang) {
    const segments = pathname.split("/");
    segments[1] = nextLocale;
    return segments.join("/") || `/${nextLocale}`;
  }

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="locale-switcher-trigger"
        aria-label={tri(
          locale,
          "Mudar idioma",
          "Change language",
          "Cambiar idioma",
        )}
      >
        <span
          className="locale-flag [&_.twemoji]:size-[17px] [&_.twemoji]:rounded-[3px]"
          aria-hidden
        >
          {withEmoji(flagEmoji(current.region))}
        </span>
        <span>{current.label}</span>
        <ChevronDown size={14} aria-hidden />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="p-1.5"
          align="end"
          sideOffset={8}
          collisionPadding={12}
        >
          <DropdownMenu.Label>
            {tri(locale, "Idioma", "Language", "Idioma")}
          </DropdownMenu.Label>
          {languages.map((language) => (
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
