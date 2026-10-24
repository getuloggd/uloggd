"use client";

import Image from "next/image";
import { ChevronRight, ExternalLink, X } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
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
import { tabBarClass, tabClass } from "@/components/ui/tabs";
import type { AgeRatingView } from "@/features/age/age-rating-meanings";
import { getMediaUrl } from "@/features/media/media-url";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** How many ratings the rail lists; the dialog has every one. */
export const RAIL_RATINGS = 3;

/**
 * A rating in the rail, as a button that opens the dialog on it: the badge,
 * what it means at a glance ("A partir de 12 anos"), and the board, the
 * rating and the region on the line under it. A row of the panel's own
 * width with the similar games' hover, its target the badge's height.
 */
export const ageRatingRowClass = cn(
  "grid w-full min-w-0 grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-2.5",
  "rounded-9 border-0 bg-transparent px-1.5 py-1 text-left text-fg",
  "transition-colors duration-(--motion-quick) hover:bg-quiet-hover",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
  "[&>svg]:flex-none [&>svg]:text-muted",
);

/** A badge in a square frame: the picture contained, or the code. */
function RatingBadge({
  rating,
  pixels,
  className,
}: {
  rating: AgeRatingView;
  pixels: number;
  className: string;
}) {
  return (
    <span
      className={cn(
        "grid flex-none grid-cols-1 grid-rows-1 place-items-center overflow-hidden border border-control bg-inset",
        className,
      )}
    >
      {rating.imageUrl ? (
        <Image
          src={getMediaUrl(rating.imageUrl)}
          alt=""
          width={pixels}
          height={pixels}
          // The frame's one row and column give the picture a height to
          // be 100% of: in an auto row it did not resolve, so a tall badge
          // (ESRB) kept its own and the frame cut its top and bottom.
          className="size-full object-contain"
        />
      ) : (
        <strong className="px-1 text-center text-12 leading-none font-bold text-fg">
          {rating.code}
        </strong>
      )}
    </span>
  );
}

/**
 * One rating in the dialog: the badge large, the board's full name and
 * region, what the rating means in plain words, then what the board said
 * about this game (its content descriptors and synopsis, from IGDB, as the
 * board wrote them) when IGDB has it, and the board's own site.
 */
export function AgeRatingDetails({
  rating,
  lang,
}: {
  rating: AgeRatingView;
  lang: UiLang;
}) {
  const fromBoard = rating.descriptors.length > 0 || Boolean(rating.synopsis);
  return (
    <div className="grid min-w-0 gap-4.5" data-age-rating={rating.key}>
      <div className="flex min-w-0 items-center gap-4">
        <RatingBadge
          rating={rating}
          pixels={96}
          className="size-20 rounded-12 p-1.5 sm:size-24"
        />
        <div className="min-w-0">
          <h3 className="m-0 text-17 leading-tight font-[650] tracking-[-0.02em] text-fg">
            {rating.label}
          </h3>
          <p className="m-0 mt-1 text-12 leading-snug text-dim">
            {rating.organization}
          </p>
          <p className="m-0 mt-0.5 text-12 leading-snug text-muted">
            {rating.regionName
              ? `${rating.regionName} (${rating.region})`
              : rating.region}
          </p>
        </div>
      </div>
      <div className="min-w-0">
        {rating.summary && (
          <p className="m-0 text-14 leading-snug font-semibold text-fg">
            {rating.summary}
          </p>
        )}
        <p className="m-0 mt-1 text-13 leading-relaxed text-pretty text-dim">
          {rating.detail}
        </p>
      </div>
      {rating.descriptors.length > 0 && (
        <section className="min-w-0">
          <h4 className={cn(eyebrowClass, "m-0")}>
            {tri(
              lang,
              "Descritores de conteúdo",
              "Content descriptors",
              "Descriptores de contenido",
            )}
          </h4>
          <ul className="m-0 mt-2 flex list-none flex-wrap gap-1.5 p-0">
            {rating.descriptors.map((descriptor) => (
              <li
                key={descriptor}
                className="max-w-full rounded-6 border border-edge bg-inset px-2 py-1 text-11 leading-snug wrap-break-word text-dim"
              >
                {descriptor}
              </li>
            ))}
          </ul>
        </section>
      )}
      {rating.synopsis && (
        <section className="min-w-0">
          <h4 className={cn(eyebrowClass, "m-0")}>
            {tri(
              lang,
              "Por que recebeu esta classificação",
              "Why it got this rating",
              "Por qué recibió esta clasificación",
            )}
          </h4>
          <p className="m-0 mt-2 text-13 leading-relaxed text-pretty whitespace-pre-line text-dim">
            {rating.synopsis}
          </p>
        </section>
      )}
      {fromBoard && (
        <p className="m-0 -mt-1.5 text-11 leading-normal text-muted">
          {tri(
            lang,
            "Nas palavras do órgão, pela IGDB, sem tradução.",
            "In the board's own words, through IGDB, untranslated.",
            "En palabras del organismo, a través de IGDB, sin traducir.",
          )}
        </p>
      )}
      {rating.url && (
        <a
          href={rating.url}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass({
            tone: "neutral",
            size: "sm",
            className: "w-fit max-w-full",
          })}
          data-ui
        >
          <span className="min-w-0 truncate">
            {tri(
              lang,
              `Site da ${rating.board}`,
              `${rating.board} website`,
              `Sitio de ${rating.board}`,
            )}
          </span>
          <ExternalLink size={12} aria-hidden className="flex-none" />
        </a>
      )}
    </div>
  );
}

/**
 * The game's age ratings in the rail, each a button opening the ratings
 * dialog on it. The dialog has every rating the game has (the rail lists
 * three), one tab each when there are several, walked with the arrow keys,
 * Home and End; focus starts on the open rating's tab and goes back to the
 * button that opened the dialog when it closes. The dialog's body is drawn
 * from the last rating opened, kept through the close, so the popup never
 * leaves its portal before the dialog does.
 */
export function GameAgeRatings({
  ratings,
  gameName,
  lang,
}: {
  ratings: AgeRatingView[];
  gameName: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const opener = useRef<HTMLButtonElement | null>(null);
  const selectedTab = useRef<HTMLButtonElement | null>(null);
  const tabs = ratings.length > 1;
  const current = ratings[active] ?? ratings[0];
  const hidden = ratings.length - RAIL_RATINGS;
  if (!current) return null;

  function show(index: number, from: HTMLButtonElement) {
    opener.current = from;
    setActive(index);
    setOpen(true);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % ratings.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + ratings.length) % ratings.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = ratings.length - 1;
    else return;
    event.preventDefault();
    setActive(next);
    event.currentTarget.parentElement
      ?.querySelectorAll<HTMLButtonElement>("[role='tab']")
      [next]?.focus();
  }

  return (
    <>
      <ul className="m-0 mt-3 -mx-1.5 grid list-none gap-1 p-0">
        {ratings.slice(0, RAIL_RATINGS).map((rating, index) => (
          <li key={rating.key} className="min-w-0">
            <button
              type="button"
              aria-haspopup="dialog"
              className={ageRatingRowClass}
              onClick={(event) => show(index, event.currentTarget)}
              data-ui
            >
              <RatingBadge
                rating={rating}
                pixels={72}
                className="size-14 rounded-6"
              />
              <span className="grid min-w-0 gap-0.5">
                <strong className="text-12 leading-snug font-[620] text-pretty text-fg">
                  {rating.summary ?? rating.label}
                </strong>
                <small className="truncate text-11 leading-snug text-muted">
                  {rating.summary
                    ? `${rating.label} · ${rating.region}`
                    : rating.region}
                </small>
              </span>
              <ChevronRight size={15} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          aria-haspopup="dialog"
          className={buttonClass({
            tone: "quiet",
            size: "sm",
            className: "mt-2 -ml-2.5",
          })}
          onClick={(event) => show(RAIL_RATINGS, event.currentTarget)}
          data-ui
        >
          {tri(
            lang,
            `Ver as ${ratings.length} classificações`,
            `See all ${ratings.length} ratings`,
            `Ver las ${ratings.length} clasificaciones`,
          )}
        </button>
      )}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "md" })}
            initialFocus={() => selectedTab.current ?? true}
            finalFocus={opener}
            data-age-ratings-dialog
          >
            <header className={dialogHeaderClass}>
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {tri(
                    lang,
                    "Faixa etária",
                    "Content rating",
                    "Clasificación por edad",
                  )}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {tri(
                    lang,
                    `Classificações de ${gameName} informadas pela IGDB.`,
                    `${gameName}'s ratings, as provided by IGDB.`,
                    `Clasificaciones de ${gameName} proporcionadas por IGDB.`,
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
            {tabs && (
              <div
                className={tabBarClass({ wrap: true, className: "flex-none" })}
                role="tablist"
                aria-label={tri(
                  lang,
                  "Classificações do jogo",
                  "The game's ratings",
                  "Clasificaciones del juego",
                )}
              >
                {ratings.map((rating, index) => (
                  <button
                    key={rating.key}
                    ref={index === active ? selectedTab : undefined}
                    type="button"
                    role="tab"
                    id={`${id}-tab-${index}`}
                    aria-selected={index === active}
                    aria-controls={`${id}-panel`}
                    tabIndex={index === active ? 0 : -1}
                    onClick={() => setActive(index)}
                    onKeyDown={(event) => navigate(event, index)}
                    className={tabClass({ className: "px-3" })}
                    data-ui
                  >
                    {rating.imageUrl && (
                      <Image
                        src={getMediaUrl(rating.imageUrl)}
                        alt=""
                        width={18}
                        height={18}
                        className="size-4.5 flex-none object-contain"
                      />
                    )}
                    {rating.label}
                  </button>
                ))}
              </div>
            )}
            <div
              id={`${id}-panel`}
              role={tabs ? "tabpanel" : undefined}
              aria-labelledby={tabs ? `${id}-tab-${active}` : undefined}
              className="min-w-0"
            >
              <AgeRatingDetails rating={current} lang={lang} />
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
