"use client";

import Image from "next/image";
import * as Select from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import type {
  CatalogOption,
  CatalogSearchOptions,
} from "@/integrations/igdb/igdb";
import {
  AGE_BOARD_BY_LANG,
  CATALOG_FILTERS,
  CATALOG_FILTER_GROUPS,
  CATALOG_IGDB_ESTIMATE_NOTE,
  CATALOG_PARTIAL_NOTE,
  activeFilterCount,
  type CatalogFilterGroup,
  type CatalogFilterKey,
  type CatalogSearchFilters,
} from "@/features/catalog/catalog-filter-definitions";
import { CATALOG_LANGUAGE_OPTIONS } from "@/features/catalog/catalog-languages";
import { reversedRanges } from "@/features/catalog/catalog-search-state";
import {
  AGE_RATING_BOARDS,
  AGE_RATING_SCALES,
  ageRatingStep,
  type AgeRatingBoard,
} from "@/features/age/age-ratings";
import { SpawndLogo } from "@/features/games/components/spawnd-logo";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  CheckRow,
  ChoiceGroup,
  FilterLabel,
  FilterSection,
  NumberField,
  OptionList,
  say,
} from "./catalog-filter-controls";

/** The page's option lists, plus the series a shared link names. */
export type CatalogFilterOptions = CatalogSearchOptions & {
  franchises: CatalogOption[];
  collections: CatalogOption[];
};

/** The lists whose options can be learnt from a search while the page is up. */
export type LearnableList =
  "publishers" | "engines" | "franchises" | "collections";

type Definition = (typeof CATALOG_FILTERS)[number];
type NumberKey = Extract<Definition, { kind: "number" }>["key"];

function definition<K extends CatalogFilterKey>(key: K) {
  return CATALOG_FILTERS.find((one) => one.key === key) as Extract<
    Definition,
    { key: K }
  >;
}

/** "onde informado" for a filter only part of the catalogue can answer. */
function partialNotes(lang: UiLang, key: CatalogFilterKey) {
  const one = definition(key);
  return "partial" in one && one.partial
    ? [say(lang, CATALOG_PARTIAL_NOTE)]
    : [];
}

/** The short names the boards go by, the same in every language. */
const BOARD_NAMES: Record<AgeRatingBoard, string> = {
  class_ind: "ClassInd",
  esrb: "ESRB",
  pegi: "PEGI",
  cero: "CERO",
  usk: "USK",
  grac: "GRAC",
  acb: "ACB",
};

export function ageStepName(board: AgeRatingBoard, step: string) {
  return `${BOARD_NAMES[board]} ${step.toUpperCase().replace(/_/g, " ")}`;
}

/** A language tag in the reader's language: "pt-BR" is "Português (Brasil)". */
export function languageName(lang: UiLang, tag: string) {
  let name = tag;
  try {
    name = new Intl.DisplayNames([lang], { type: "language" }).of(tag) ?? tag;
  } catch {
    // A tag the browser cannot name is shown as it is.
  }
  return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
}

/** Within its bounds and whole, as the address reader will insist. */
export function numberOutOfBounds(key: NumberKey, value: number | null) {
  const { min, max } = definition(key);
  return (
    value !== null &&
    (!Number.isSafeInteger(value) || value < min || value > max)
  );
}

/** Every number filter whose value the address would refuse. */
export function invalidNumbers(filters: CatalogSearchFilters) {
  return CATALOG_FILTERS.flatMap((one) =>
    one.kind === "number" && numberOutOfBounds(one.key, filters[one.key])
      ? [one.key]
      : [],
  );
}

/** IGDB's main-story time to beat, in the spans people ask for. */
const HOUR_PRESETS = [
  {
    value: "any",
    min: null,
    max: null,
    label: ["Qualquer", "Any", "Cualquiera"],
  },
  {
    value: "short",
    min: null,
    max: 5,
    label: ["Até 5 h", "Up to 5 h", "Hasta 5 h"],
  },
  {
    value: "medium",
    min: 5,
    max: 15,
    label: ["5 a 15 h", "5 to 15 h", "5 a 15 h"],
  },
  {
    value: "long",
    min: 15,
    max: 40,
    label: ["15 a 40 h", "15 to 40 h", "15 a 40 h"],
  },
  {
    value: "longer",
    min: 40,
    max: null,
    label: ["40 h ou mais", "40 h or more", "40 h o más"],
  },
] as const;

/**
 * Everything the drawer offers, in the groups the definitions name. It edits
 * a draft of the search; nothing here touches the address.
 */
export function CatalogFilterFields({
  lang,
  draft,
  onDraft,
  options,
  signedIn,
  currentYear,
  onEnter,
  onLearn,
}: {
  lang: UiLang;
  draft: CatalogSearchFilters;
  onDraft: (next: CatalogSearchFilters) => void;
  options: CatalogFilterOptions;
  /** The viewer's own games are offered only to somebody signed in. */
  signedIn: boolean;
  currentYear: number;
  /** Enter in a number box: apply, if the draft can be. */
  onEnter: () => void;
  onLearn: (list: LearnableList, option: CatalogOption) => void;
}) {
  function set<K extends CatalogFilterKey>(
    key: K,
    value: CatalogSearchFilters[K],
  ) {
    onDraft({ ...draft, [key]: value });
  }
  const portugueseId = useId();
  const statusId = useId();
  const label = (key: CatalogFilterKey) => say(lang, definition(key).label);
  const ids = (key: Extract<Definition, { kind: "ids" }>["key"]) => ({
    title: label(key),
    selected: draft[key],
    valueOf: (option: CatalogOption) => option.id,
    onChange: (values: number[]) => set(key, values),
  });
  const choices = (key: Extract<Definition, { kind: "choice" }>["key"]) =>
    definition(key).values.map((choice) => ({
      value: choice.value as string,
      label: say(lang, choice.label),
    }));
  const reversed = new Set<CatalogFilterKey>(reversedRanges(draft));
  const languageOptions = useMemo(
    () =>
      [
        ...CATALOG_LANGUAGE_OPTIONS,
        ...draft.languages.filter(
          (tag) =>
            !(CATALOG_LANGUAGE_OPTIONS as readonly string[]).includes(tag),
        ),
      ].map((tag, index) => ({
        id: index + 1,
        name: languageName(lang, tag),
        abbreviation: tag,
      })),
    [draft.languages, lang],
  );

  const groups: Record<CatalogFilterGroup, ReactNode> = {
    platform: (
      <>
        <OptionList
          lang={lang}
          options={options.platforms}
          {...ids("platforms")}
        />
        <ChoiceGroup
          label={label("releaseStatus")}
          value={draft.releaseStatus}
          options={choices("releaseStatus")}
          onChange={(value) =>
            set("releaseStatus", value as CatalogSearchFilters["releaseStatus"])
          }
        />
        <ChoiceGroup
          layout="pills"
          label={label("releasePeriod")}
          value={draft.releasePeriod}
          options={choices("releasePeriod")}
          onChange={(value) =>
            set("releasePeriod", value as CatalogSearchFilters["releasePeriod"])
          }
        />
        <RangeFields
          lang={lang}
          title={tri(
            lang,
            "Ano de lançamento",
            "Release year",
            "Año de lanzamiento",
          )}
          from="yearFrom"
          to="yearTo"
          draft={draft}
          onSet={set}
          onEnter={onEnter}
          placeholders={[
            String(definition("yearFrom").min),
            String(currentYear),
          ]}
          reversed={reversed.has("yearFrom")}
          reversedText={tri(
            lang,
            "O ano inicial não pode ser depois do final.",
            "The start year cannot be after the end year.",
            "El año inicial no puede ser posterior al final.",
          )}
        />
        <div className="grid">
          <CheckRow
            checked={draft.demo}
            onChange={(checked) => set("demo", checked)}
            notes={[
              tri(
                lang,
                "jogáveis agora no spawnd",
                "playable now on spawnd",
                "jugables ahora en spawnd",
              ),
            ]}
          >
            <span className="inline-flex items-center gap-1.5">
              <SpawndLogo compact className="h-3.5 w-2.5 flex-none" />
              {label("demo")}
            </span>
          </CheckRow>
          <CheckRow
            checked={draft.onSteam}
            onChange={(checked) => set("onSteam", checked)}
            notes={partialNotes(lang, "onSteam")}
          >
            {label("onSteam")}
          </CheckRow>
        </div>
      </>
    ),
    genre: (
      <>
        <OptionList lang={lang} options={options.genres} {...ids("genres")}>
          {draft.genres.length > 0 && (
            <ChoiceGroup
              label={label("genresMode")}
              value={draft.genresMode}
              options={choices("genresMode")}
              onChange={(value) =>
                set("genresMode", value as CatalogSearchFilters["genresMode"])
              }
            />
          )}
        </OptionList>
        <OptionList lang={lang} options={options.themes} {...ids("themes")}>
          {draft.themes.length > 0 && (
            <ChoiceGroup
              label={label("themesMode")}
              value={draft.themesMode}
              options={choices("themesMode")}
              onChange={(value) =>
                set("themesMode", value as CatalogSearchFilters["themesMode"])
              }
            />
          )}
        </OptionList>
        <OptionList lang={lang} options={options.modes} {...ids("modes")} />
        <OptionList
          lang={lang}
          options={options.perspectives}
          {...ids("perspectives")}
        />
        <OptionList lang={lang} options={options.types} {...ids("types")} />
      </>
    ),
    language: (
      <>
        <div className="grid gap-1">
          <FilterLabel
            id={portugueseId}
            notes={partialNotes(lang, "interfaceLanguages")}
          >
            {tri(lang, "Tem português", "Has Portuguese", "Tiene portugués")}
          </FilterLabel>
          <div className="grid" role="group" aria-labelledby={portugueseId}>
            {(
              [
                "interfaceLanguages",
                "audioLanguages",
                "subtitleLanguages",
              ] as const
            ).map((key) => (
              <CheckRow
                key={key}
                checked={draft[key].includes("pt")}
                onChange={(checked) =>
                  set(
                    key,
                    checked
                      ? [...draft[key], "pt"]
                      : draft[key].filter((tag) => tag !== "pt"),
                  )
                }
              >
                {label(key)}
              </CheckRow>
            ))}
          </div>
        </div>
        <OptionList
          lang={lang}
          title={`${label("languages")} (${tri(
            lang,
            "interface, áudio ou legendas",
            "interface, audio or subtitles",
            "interfaz, audio o subtítulos",
          )})`}
          options={languageOptions}
          valueOf={(option) => option.abbreviation!}
          selected={draft.languages}
          onChange={(values) => set("languages", values)}
        />
        <AgeRatingField
          lang={lang}
          value={draft.ageRating}
          onChange={(value) => set("ageRating", value)}
        />
      </>
    ),
    companies: (
      <>
        <OptionList
          lang={lang}
          options={options.publishers}
          remote="publishers"
          onPick={(option) => onLearn("publishers", option)}
          {...ids("publishers")}
        >
          {draft.publishers.length > 0 && (
            <ChoiceGroup
              label={label("publisherRole")}
              value={draft.publisherRole}
              options={choices("publisherRole")}
              onChange={(value) =>
                set(
                  "publisherRole",
                  value as CatalogSearchFilters["publisherRole"],
                )
              }
            />
          )}
        </OptionList>
        <OptionList
          lang={lang}
          title={label("engines")}
          options={options.engines}
          valueOf={(option) => option.name}
          selected={draft.engines}
          onChange={(values) => set("engines", values)}
          remote="engines"
          onPick={(option) => onLearn("engines", option)}
        />
        {(["franchises", "collections"] as const).map((key) => (
          <OptionList
            key={key}
            lang={lang}
            options={options[key]}
            remote={key}
            onPick={(option) => onLearn(key, option)}
            emptyHint={tri(
              lang,
              "Digite pelo menos duas letras do nome.",
              "Type at least two letters of the name.",
              "Escribe al menos dos letras del nombre.",
            )}
            {...ids(key)}
          />
        ))}
      </>
    ),
    community: (
      <>
        <div className="grid">
          {(["ratedOnly", "reviewedOnly", "anticipatedOnly"] as const).map(
            (key) => (
              <CheckRow
                key={key}
                checked={draft[key]}
                onChange={(checked) => set(key, checked)}
              >
                {label(key)}
              </CheckRow>
            ),
          )}
        </div>
        <div className="grid items-end gap-3 min-[400px]:grid-cols-2">
          {(["ratingMin", "ratingCountMin", "libraryCountMin"] as const).map(
            (key) => (
              <NumberBox
                key={key}
                lang={lang}
                field={key}
                draft={draft}
                onSet={set}
                onEnter={onEnter}
                placeholder={
                  key === "ratingMin"
                    ? "0–100"
                    : tri(lang, "ex: 10", "e.g. 10", "ej.: 10")
                }
              />
            ),
          )}
        </div>
      </>
    ),
    advanced: (
      <>
        <div className="grid gap-1">
          <FilterLabel id={statusId} notes={partialNotes(lang, "statuses")}>
            {label("statuses")}
          </FilterLabel>
          <div className="grid" role="group" aria-labelledby={statusId}>
            {definition("statuses").values.map((choice) => (
              <CheckRow
                key={choice.value}
                checked={draft.statuses.includes(choice.value)}
                onChange={(checked) =>
                  set(
                    "statuses",
                    checked
                      ? [...draft.statuses, choice.value]
                      : draft.statuses.filter((one) => one !== choice.value),
                  )
                }
              >
                {say(lang, choice.label)}
              </CheckRow>
            ))}
            <CheckRow
              checked={draft.hideCancelled}
              onChange={(checked) => set("hideCancelled", checked)}
            >
              {label("hideCancelled")}
            </CheckRow>
          </div>
        </div>
        <div className="grid gap-2">
          <ChoiceGroup
            layout="pills"
            label={tri(
              lang,
              "Duração da campanha",
              "Main story length",
              "Duración de la campaña",
            )}
            notes={[
              say(lang, CATALOG_IGDB_ESTIMATE_NOTE),
              ...partialNotes(lang, "hoursMax"),
            ]}
            value={
              HOUR_PRESETS.find(
                (preset) =>
                  preset.min === draft.hoursMin &&
                  preset.max === draft.hoursMax,
              )?.value ?? "custom"
            }
            options={HOUR_PRESETS.map((preset) => ({
              value: preset.value,
              label: say(lang, preset.label),
            }))}
            onChange={(value) => {
              const preset = HOUR_PRESETS.find((one) => one.value === value)!;
              onDraft({ ...draft, hoursMin: preset.min, hoursMax: preset.max });
            }}
          />
          <RangeFields
            lang={lang}
            from="hoursMin"
            to="hoursMax"
            draft={draft}
            onSet={set}
            onEnter={onEnter}
            placeholders={["1", "40"]}
            unit="h"
            reversed={reversed.has("hoursMin")}
            reversedText={tri(
              lang,
              "O mínimo de horas não pode passar do máximo.",
              "The minimum hours cannot be above the maximum.",
              "El mínimo de horas no puede superar el máximo.",
            )}
          />
        </div>
        <CheckRow
          checked={draft.includeObscure}
          onChange={(checked) => set("includeObscure", checked)}
        >
          {label("includeObscure")}
        </CheckRow>
      </>
    ),
    viewer: (
      <div className="grid">
        {(
          [
            "played",
            "inLibrary",
            "unplayed",
            "wishlist",
            "hideIgnored",
          ] as const
        ).map((key) => (
          <CheckRow
            key={key}
            checked={draft[key]}
            onChange={(checked) =>
              // Played and not played are one question: both at once could
              // only ever find nothing.
              onDraft({
                ...draft,
                [key]: checked,
                ...(checked && key === "played" ? { unplayed: false } : {}),
                ...(checked && key === "unplayed" ? { played: false } : {}),
              })
            }
          >
            {label(key)}
          </CheckRow>
        ))}
      </div>
    ),
  };

  return CATALOG_FILTER_GROUPS.filter(
    ({ group }) => group !== "viewer" || signedIn,
  ).map(({ group, label: title }) => (
    <FilterSection
      key={group}
      lang={lang}
      title={say(lang, title)}
      count={activeFilterCount(draft, { groups: [group] })}
    >
      {groups[group]}
    </FilterSection>
  ));
}

/** Two ends of a range side by side, under one heading. */
function RangeFields({
  lang,
  title,
  from,
  to,
  draft,
  onSet,
  onEnter,
  placeholders,
  unit,
  reversed,
  reversedText,
}: {
  lang: UiLang;
  title?: string;
  from: NumberKey;
  to: NumberKey;
  draft: CatalogSearchFilters;
  onSet: <K extends CatalogFilterKey>(
    key: K,
    value: CatalogSearchFilters[K],
  ) => void;
  onEnter: () => void;
  placeholders: [string, string];
  unit?: string;
  reversed: boolean;
  reversedText: string;
}) {
  const id = useId();
  const problem = `${id}-problem`;
  const bounds = [from, to].some((key) => numberOutOfBounds(key, draft[key]));
  const { min, max } = definition(from);
  return (
    <div className="grid min-w-0 gap-2">
      {title && <FilterLabel>{title}</FilterLabel>}
      <div className="grid grid-cols-2 gap-2">
        {([from, to] as const).map((key, index) => (
          <NumberField
            key={key}
            label={`${
              index === 0 ? uiText(lang).from : tri(lang, "Até", "To", "Hasta")
            }${unit ? ` (${unit})` : ""}`}
            value={draft[key]}
            min={min}
            max={max}
            placeholder={placeholders[index]}
            invalid={reversed || numberOutOfBounds(key, draft[key])}
            describedBy={reversed || bounds ? problem : undefined}
            onChange={(value) => onSet(key, value)}
            onEnter={onEnter}
          />
        ))}
      </div>
      {(reversed || bounds) && (
        <p
          id={problem}
          className="m-0 text-11 leading-normal text-danger"
          role="alert"
        >
          {reversed ? reversedText : boundsText(lang, min, max)}
        </p>
      )}
    </div>
  );
}

function boundsText(lang: UiLang, min: number, max: number) {
  const low = min.toLocaleString(lang);
  const high = max.toLocaleString(lang);
  return tri(
    lang,
    `Use um número inteiro de ${low} a ${high}.`,
    `Use a whole number from ${low} to ${high}.`,
    `Usa un número entero de ${low} a ${high}.`,
  );
}

/** One number filter on its own, with its definition's label and bounds. */
function NumberBox({
  lang,
  field,
  draft,
  onSet,
  onEnter,
  placeholder,
}: {
  lang: UiLang;
  field: NumberKey;
  draft: CatalogSearchFilters;
  onSet: <K extends CatalogFilterKey>(
    key: K,
    value: CatalogSearchFilters[K],
  ) => void;
  onEnter: () => void;
  placeholder: string;
}) {
  const id = useId();
  const { min, max, label } = definition(field);
  const invalid = numberOutOfBounds(field, draft[field]);
  return (
    <div className="grid min-w-0 gap-1.5">
      <NumberField
        label={say(lang, label)}
        value={draft[field]}
        min={min}
        max={max}
        placeholder={placeholder}
        invalid={invalid}
        describedBy={invalid ? id : undefined}
        onChange={(value) => onSet(field, value)}
        onEnter={onEnter}
      />
      {invalid && (
        <p
          id={id}
          className="m-0 text-11 leading-normal text-danger"
          role="alert"
        >
          {boundsText(lang, min, max)}
        </p>
      )}
    </div>
  );
}

/**
 * "Up to" an age rating, on one board's scale. The board the reader's
 * language goes with comes first (ClassInd in Portuguese); any other can be
 * picked, and picking another clears the step, which belongs to a scale.
 */
function AgeRatingField({
  lang,
  value,
  onChange,
}: {
  lang: UiLang;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const id = useId();
  const [chosenBoard, chosenStep] = value
    ? (value.toLowerCase().split(":") as [AgeRatingBoard, string])
    : [null, null];
  const [board, setBoard] = useState<AgeRatingBoard>(
    chosenBoard ?? AGE_BOARD_BY_LANG[lang],
  );
  const step = chosenBoard === board ? chosenStep : null;
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <FilterLabel id={id} notes={partialNotes(lang, "ageRating")}>
          {say(lang, definition("ageRating").label)}
        </FilterLabel>
        <Select.Root
          value={board}
          onValueChange={(next) => {
            setBoard(next as AgeRatingBoard);
            onChange(null);
          }}
        >
          <Select.Trigger
            className={cn(
              "inline-flex h-8 min-w-0 items-center gap-1.5 rounded-8 border border-field bg-raised px-2.5 text-11 font-semibold text-dim pointer-coarse:h-10",
              "transition-colors duration-(--motion-quick) hover:border-field-hover hover:text-fg data-popup-open:border-brand data-popup-open:text-fg",
              "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
            )}
            aria-label={tri(
              lang,
              "Órgão de classificação",
              "Rating board",
              "Organismo de clasificación",
            )}
            data-ui
          >
            <Select.Value />
            <Select.Icon className="flex-none text-muted">
              <ChevronDown size={12} aria-hidden />
            </Select.Icon>
          </Select.Trigger>
          <Select.Portal>
            <Select.Content
              className={menuPanelClass(
                "max-h-[min(60dvh,360px)] overflow-y-auto",
              )}
              position="popper"
              sideOffset={6}
              collisionPadding={12}
            >
              <Select.Viewport>
                {AGE_RATING_BOARDS.map((one) => (
                  <Select.Item
                    key={one}
                    value={one}
                    className={menuItemClass({
                      className: "text-12 data-selected:text-fg",
                    })}
                  >
                    <Select.ItemText>{BOARD_NAMES[one]}</Select.ItemText>
                    <span className="text-10 text-muted">
                      {ageRatingStep(one, AGE_RATING_SCALES[one][0]).region}
                    </span>
                    <Select.ItemIndicator className="ml-auto text-brand-bright">
                      <Check size={13} aria-hidden />
                    </Select.ItemIndicator>
                  </Select.Item>
                ))}
              </Select.Viewport>
            </Select.Content>
          </Select.Portal>
        </Select.Root>
      </div>
      <RadioGroup
        aria-labelledby={id}
        value={step ?? "any"}
        onValueChange={(next) =>
          onChange(
            next === "any"
              ? null
              : `${board.toUpperCase()}:${String(next).toUpperCase()}`,
          )
        }
        className="flex min-w-0 flex-wrap gap-1.5"
      >
        {["any", ...AGE_RATING_SCALES[board]].map((one) => (
          <RadioGroupItem
            key={`${board}-${one}`}
            value={one}
            aria-label={
              one === "any"
                ? tri(lang, "Qualquer", "Any", "Cualquiera")
                : ageStepName(board, one)
            }
            className="group min-w-0 rounded-full"
            data-ui
          >
            <span className="flex min-h-8.5 items-center justify-center rounded-full border border-control px-2.5 text-12 font-medium whitespace-nowrap text-dim transition-[background-color,border-color,color] duration-(--motion-quick) group-hover:border-line-strong group-hover:text-fg group-data-checked:border-brand/55 group-data-checked:bg-brand-wash group-data-checked:text-fg pointer-coarse:min-h-10">
              {one === "any" ? (
                tri(lang, "Qualquer", "Any", "Cualquiera")
              ) : (
                <Image
                  src={ageRatingStep(board, one).imageUrl}
                  alt=""
                  width={48}
                  height={48}
                  sizes="20px"
                  className="size-5 object-contain"
                />
              )}
            </span>
          </RadioGroupItem>
        ))}
      </RadioGroup>
    </div>
  );
}
