"use client";

import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Minus,
  Search,
  X,
} from "lucide-react";
import { useRef, useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import { buttonClass } from "@/components/ui/button";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { languageTag } from "@/features/catalog/catalog-languages";
import { flagEmoji } from "@/shared/constants/countries";
import { withEmoji } from "@/shared/text/emoji";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

export type GameLanguage = {
  name: string;
  /** The name in the reader's language (`gameLanguageName`), named on the server. */
  label: string;
  nativeName: string | null;
  locale: string | null;
  support: string[];
};

/** How many rows read as a list rather than as a wall. */
const SHOWN = 8;

const SUPPORTS = ["Interface", "Audio", "Subtitles"] as const;
type Support = (typeof SUPPORTS)[number];

/**
 * The region half of a locale, which is the flag to draw.
 *
 * A language is not a place, so the country comes from the catalogue's own
 * locale rather than from the language's name: "Spanish (Spain)" and
 * "Spanish (Mexico)" are the same word and two different flags, and no
 * mapping written here would have known which.
 */
function region(locale: string | null) {
  const part = locale?.split(/[-_]/)[1];
  return part && /^[A-Za-z]{2}$/.test(part) ? part.toUpperCase() : null;
}

/** The native name, when it says something the reader's name does not. */
function nativeLine(language: GameLanguage) {
  const native = language.nativeName?.trim();
  return native && native.toLowerCase() !== language.label.toLowerCase()
    ? native
    : null;
}

function supportName(support: Support, lang: UiLang) {
  if (support === "Interface")
    return tri(lang, "Interface", "Interface", "Interfaz");
  if (support === "Audio") return tri(lang, "Áudio", "Audio", "Audio");
  return tri(lang, "Legendas", "Subtitles", "Subtítulos");
}

/** What each kind of support means, in plain words. */
function supportMeaning(support: Support, lang: UiLang) {
  if (support === "Interface")
    return tri(
      lang,
      "Menus, textos e telas do jogo neste idioma.",
      "The game's menus, text and screens in this language.",
      "Los menús, textos y pantallas del juego en este idioma.",
    );
  if (support === "Audio")
    return tri(
      lang,
      "Vozes e falas dubladas neste idioma.",
      "Voices and dialogue spoken in this language.",
      "Voces y diálogos doblados en este idioma.",
    );
  return tri(
    lang,
    "Legendas das falas e das cenas neste idioma.",
    "Subtitles for the dialogue and cutscenes in this language.",
    "Subtítulos de los diálogos y las escenas en este idioma.",
  );
}

/**
 * What a game is playable in, and in how much of it.
 *
 * The table used to print every row IGDB had. A big release carries thirty
 * languages, and thirty rows of three ticks each pushed the rest of the page
 * off the screen for something almost nobody reads to the end. It opens at
 * eight now, with the count of what is left on the button, and the rows the
 * reader's own language is in are never among the hidden ones.
 *
 * Each row opens a dialog on its language, as the age ratings in the rail
 * do: the name in the reader's language, the native one and the locale,
 * each kind of support with what it means, and the catalogue's search for
 * games in that language. The name is the row's button, so the keyboard
 * and screen readers reach it; a press anywhere else on the row opens the
 * same dialog.
 */
export function GameLanguageTable({
  languages,
  gameName,
  lang,
}: {
  languages: GameLanguage[];
  gameName: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [open, setOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [active, setActive] = useState<GameLanguage | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  // The reader's own language first, then the site's other two, then the
  // catalogue's order. Somebody checking whether a game speaks their language
  // should not have to open anything to find out.
  const priority = [lang.slice(0, 2), "en", "pt", "es"];
  const ordered = [...languages].sort((a, b) => {
    const rank = (one: GameLanguage) => {
      const at = priority.indexOf((one.locale ?? "").slice(0, 2).toLowerCase());
      return at === -1 ? priority.length : at;
    };
    return rank(a) - rank(b);
  });
  const rows = open ? ordered : ordered.slice(0, SHOWN);
  const hidden = ordered.length - rows.length;

  function show(language: GameLanguage, from: HTMLButtonElement | null) {
    opener.current = from;
    setActive(language);
    setDetailOpen(true);
  }

  const searchTag = active?.locale ? languageTag(active.locale) : null;
  const activeCountry = active ? region(active.locale) : null;
  const activeNative = active ? nativeLine(active) : null;

  return (
    <>
      <div className="game-language-table-wrap">
        <table className="game-language-table">
          <thead>
            <tr>
              <th scope="col">{tri(lang, "Idioma", "Language", "Idioma")}</th>
              {SUPPORTS.map((support) => (
                <th scope="col" key={support}>
                  {supportName(support, lang)}
                </th>
              ))}
              <th data-more aria-hidden />
            </tr>
          </thead>
          <tbody>
            {rows.map((language) => {
              const country = region(language.locale);
              const native = nativeLine(language);
              return (
                <tr
                  key={language.name}
                  className="cursor-pointer transition-colors duration-(--motion-quick) hover:bg-quiet-hover"
                  onClick={(event) =>
                    show(language, event.currentTarget.querySelector("button"))
                  }
                >
                  <th scope="row">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      className="flex min-h-10.5 w-full min-w-0 cursor-pointer items-center rounded-6 border-0 bg-transparent p-0 text-left font-[inherit] text-inherit focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
                      onClick={(event) => {
                        event.stopPropagation();
                        show(language, event.currentTarget);
                      }}
                      data-ui
                    >
                      <span className="game-language-name">
                        {country && (
                          <span className="game-language-flag" aria-hidden>
                            {withEmoji(flagEmoji(country))}
                          </span>
                        )}
                        <span className="min-w-0 wrap-break-word">
                          {language.label}
                          {native && <small>{native}</small>}
                        </span>
                      </span>
                    </button>
                  </th>
                  {SUPPORTS.map((support) => {
                    const supported = language.support.includes(support);
                    return (
                      <td key={support}>
                        <span className="game-language-status">
                          {supported ? (
                            <Check size={14} aria-hidden />
                          ) : (
                            <span aria-hidden>-</span>
                          )}
                        </span>
                        <span className="sr-only">
                          {supported
                            ? tri(lang, "Disponível", "Available", "Disponible")
                            : tri(
                                lang,
                                "Indisponível",
                                "Unavailable",
                                "No disponible",
                              )}
                        </span>
                      </td>
                    );
                  })}
                  <td data-more aria-hidden>
                    <ChevronRight size={15} className="mx-auto block" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(hidden > 0 || open) && (
        <button
          type="button"
          className="game-language-more"
          data-open={open || undefined}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {open
            ? tri(lang, "Ver menos", "Show less", "Ver menos")
            : tri(
                lang,
                `Ver mais ${hidden}`,
                `Show ${hidden} more`,
                `Ver ${hidden} más`,
              )}
          <ChevronDown size={14} aria-hidden />
        </button>
      )}
      <Dialog.Root open={detailOpen} onOpenChange={setDetailOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "md" })}
            finalFocus={opener}
            data-game-language-dialog
          >
            <header className={dialogHeaderClass}>
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {tri(lang, "Idioma", "Language", "Idioma")}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {tri(
                    lang,
                    `Suporte de ${gameName} a este idioma, informado pela IGDB.`,
                    `${gameName}'s support for this language, as provided by IGDB.`,
                    `Soporte de ${gameName} para este idioma, proporcionado por IGDB.`,
                  )}
                </Dialog.Description>
              </div>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                data-ui
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </header>
            {active && (
              <div className="grid min-w-0 gap-4.5">
                <div className="flex min-w-0 items-center gap-4">
                  {activeCountry && (
                    <span
                      className="grid size-14 flex-none place-items-center rounded-12 border border-control bg-inset text-30 leading-none [&_.twemoji]:size-8"
                      aria-hidden
                    >
                      {withEmoji(flagEmoji(activeCountry))}
                    </span>
                  )}
                  <div className="min-w-0">
                    <h3 className="m-0 text-17 leading-tight font-[650] tracking-[-0.02em] wrap-break-word text-fg">
                      {active.label}
                    </h3>
                    {activeNative && (
                      <p className="m-0 mt-1 text-12 leading-snug wrap-break-word text-dim">
                        {activeNative}
                      </p>
                    )}
                    {active.locale && (
                      <p className="m-0 mt-0.5 text-12 leading-snug text-muted">
                        {active.locale}
                      </p>
                    )}
                  </div>
                </div>
                <section className="min-w-0">
                  <h4 className={cn(eyebrowClass, "m-0")}>
                    {tri(lang, "No jogo", "In the game", "En el juego")}
                  </h4>
                  <ul className="m-0 mt-2 grid list-none gap-2 p-0">
                    {SUPPORTS.map((support) => {
                      const supported = active.support.includes(support);
                      return (
                        <li
                          key={support}
                          className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] items-start gap-2.5 rounded-8 border border-edge bg-inset px-3 py-2.5"
                        >
                          <span
                            className={cn(
                              "grid size-7 place-items-center rounded-full",
                              supported
                                ? "bg-success/15 text-success"
                                : "bg-raised text-muted",
                            )}
                            aria-hidden
                          >
                            {supported ? (
                              <Check size={15} strokeWidth={2.5} />
                            ) : (
                              <Minus size={15} />
                            )}
                          </span>
                          <span className="grid min-w-0 gap-0.5">
                            <strong className="text-13 leading-snug font-[620] text-fg">
                              {supportName(support, lang)}
                              <span
                                className={cn(
                                  "ml-1.5 text-11 font-medium",
                                  supported ? "text-success" : "text-muted",
                                )}
                              >
                                {supported
                                  ? tri(
                                      lang,
                                      "Disponível",
                                      "Available",
                                      "Disponible",
                                    )
                                  : tri(
                                      lang,
                                      "Não informado",
                                      "Not listed",
                                      "No informado",
                                    )}
                              </span>
                            </strong>
                            <span className="text-12 leading-relaxed text-pretty text-dim">
                              {supportMeaning(support, lang)}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
                {searchTag && (
                  <Link
                    href={`/${lang}/search?language=${encodeURIComponent(searchTag)}`}
                    prefetch={false}
                    className={buttonClass({
                      tone: "neutral",
                      size: "sm",
                      className: "w-fit max-w-full",
                    })}
                    data-ui
                  >
                    <Search size={13} aria-hidden className="flex-none" />
                    <span className="min-w-0 truncate">
                      {tri(
                        lang,
                        "Ver jogos neste idioma",
                        "See games in this language",
                        "Ver juegos en este idioma",
                      )}
                    </span>
                  </Link>
                )}
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
