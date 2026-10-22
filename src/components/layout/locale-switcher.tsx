"use client";

import { ChevronDown } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { selectTriggerClass } from "@/components/ui/field";
import * as Select from "@/components/ui/select";
import { FlagMark } from "@/components/shared/flag-mark";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A language is shown as its flag and its name.
 *
 * `region` is the country whose flag stands for the language, not the
 * language itself: a flag is a place and a language is not, which is why it
 * is written down here instead of being derived from the locale. The name
 * beside each flag is what says the language; the menu once added its two
 * letters after it as well, which repeated the name (removed 2026-10-21).
 *
 * It lives in the footer, under its own label, as a field the width of the
 * column: choosing a language is done once, and the header is for what is
 * done on every visit. It is a select like every other on the site (one
 * list, the chosen row marked by the accent tick, the flag as each row's
 * mark and the chosen one's in the field), where it was a menu with a look
 * of its own.
 */
export const LANGUAGES = [
  { locale: "pt-BR", region: "BR", label: "Português (Brasil)" },
  { locale: "en", region: "US", label: "English" },
  { locale: "es", region: "ES", label: "Español" },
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

  function hrefFor(nextLocale: UiLang) {
    const segments = pathname.split("/");
    segments[1] = nextLocale;
    return segments.join("/") || `/${nextLocale}`;
  }

  return (
    <Select.Root
      value={locale}
      onValueChange={(next) => {
        if (next && next !== locale) router.push(hrefFor(next as UiLang));
      }}
    >
      <Select.Trigger
        aria-labelledby={labelId}
        aria-label={
          labelId
            ? undefined
            : tri(locale, "Mudar idioma", "Change language", "Cambiar idioma")
        }
        className={selectTriggerClass({ size: "lg", className: "w-full" })}
        data-ui
      >
        <Select.ValueIcon />
        <Select.Value />
        <Select.Icon>
          <ChevronDown size={16} aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content side="top" align="start">
          <Select.Viewport>
            {LANGUAGES.map((language) => (
              <Select.Option
                key={language.locale}
                value={language.locale}
                label={language.label}
                icon={<FlagMark region={language.region} />}
              />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
