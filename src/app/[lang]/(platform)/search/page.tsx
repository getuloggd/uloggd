import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CatalogSearchWorkspace } from "@/features/catalog/components/catalog-search-workspace";
import { readCatalogFilters } from "@/features/catalog/catalog-filters";
import { EntitySearchClient } from "@/features/catalog/components/entity-search-client";
import { SearchScopeSwitch } from "@/features/search/components/search-scope-switch";
import { type SearchScope } from "@/features/search/components/search-scope-tabs";
import {
  getCatalogSearchOptions,
  getCatalogPublisherOptions,
  getCatalogSeriesOptions,
} from "@/integrations/igdb/igdb";
import { getAuthUser } from "@/server/auth/session";
import { socialMetadata } from "@/server/seo/seo";
import { tri } from "@/shared/i18n/ui-text";
import { hasLocale } from "@/shared/i18n/dictionaries";
import "@/features/catalog/styles/catalog.css";

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<Metadata> {
  const [{ lang }, query] = await Promise.all([params, searchParams]);
  if (!hasLocale(lang)) return {};
  const scope = first(query.scope);
  const filtered = Object.values(query).some((value) =>
    Array.isArray(value) ? value.some(Boolean) : Boolean(value),
  );
  const description = tri(
    lang,
    "Encontre jogos, listas, tier lists, premiações, pessoas e empresas no uloggd.",
    "Find games, lists, tier lists, awards, people, and companies on uloggd.",
    "Encuentra juegos, listas, tier lists, premios, personas y empresas en uloggd.",
  );
  const title =
    scope === "lists"
      ? tri(lang, "Buscar listas", "Search lists", "Buscar listas")
      : scope === "tierlists"
        ? tri(
            lang,
            "Buscar tier lists",
            "Search tier lists",
            "Buscar tier lists",
          )
        : scope === "awards"
          ? tri(lang, "Buscar premiações", "Search awards", "Buscar premios")
          : scope === "people"
            ? tri(lang, "Buscar pessoas", "Search people", "Buscar personas")
            : scope === "companies"
              ? tri(
                  lang,
                  "Buscar empresas",
                  "Search companies",
                  "Buscar empresas",
                )
              : tri(lang, "Buscar jogos", "Search games", "Buscar juegos");
  return {
    title,
    description,
    // The card beside this page (opengraph-image.tsx) answers.
    ...socialMetadata({
      lang,
      path: "/search",
      title,
      description,
      image: null,
    }),
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ lang }, query] = await Promise.all([params, searchParams]);
  if (!hasLocale(lang)) notFound();
  const requestedScope = first(query.scope);
  const scope: SearchScope =
    requestedScope === "reviews" ||
    requestedScope === "lists" ||
    requestedScope === "tierlists" ||
    requestedScope === "awards" ||
    requestedScope === "people" ||
    requestedScope === "companies"
      ? requestedScope
      : "games";
  if (scope !== "games") {
    // Reviews, people, lists and companies are searched from the browser,
    // like the catalogue: the page draws the frame and knows who is looking,
    // and nothing else.
    const viewer = await getAuthUser();
    return (
      // Every other scope can take over in the browser from here: the switch
      // reads the address and draws the one that is asked for, so moving
      // between these tabs stops being a render of the whole page.
      <SearchScopeSwitch
        serverScope={scope}
        lang={lang}
        viewerId={viewer?.id ?? null}
      >
        <EntitySearchClient
          // One instance per scope. The results keep their last answer while
          // the next loads, and an answer from another scope is the wrong
          // shape: lists drawn as people would break the card.
          key={scope}
          lang={lang}
          scope={scope}
          serverScope={scope}
          viewerId={viewer?.id ?? null}
        />
      </SearchScopeSwitch>
    );
  }
  const requestedCreate = first(query.create);
  const createMode =
    requestedCreate === "review" || requestedCreate === "screenshot"
      ? requestedCreate
      : null;
  // Read here only for what a shared link may name that the base lists do not
  // hold (a publisher past the first five hundred, a franchise, a series), so
  // their chips have a name. The search itself runs in the browser: this page
  // used to run it, and nothing was on screen until IGDB had answered.
  const filters = readCatalogFilters(
    new URLSearchParams(
      Object.entries(query).flatMap(([key, value]) =>
        value === undefined ? [] : [[key, first(value) ?? ""]],
      ),
    ),
  );
  const [baseOptions, selectedPublishers, franchises, collections, user] =
    await Promise.all([
      getCatalogSearchOptions(),
      getCatalogPublisherOptions(filters.publishers),
      getCatalogSeriesOptions("franchises", filters.franchises),
      getCatalogSeriesOptions("collections", filters.collections),
      getAuthUser(),
    ]);
  const publisherOptions = new Map(
    [...baseOptions.publishers, ...selectedPublishers].map((option) => [
      option.id,
      option,
    ]),
  );
  const knownEngines = new Set(
    baseOptions.engines.map((option) => option.name.toLocaleLowerCase()),
  );
  const options = {
    ...baseOptions,
    engines: [
      ...baseOptions.engines,
      ...filters.engines.flatMap((name, index) =>
        knownEngines.has(name.toLocaleLowerCase())
          ? []
          : [{ id: -(index + 1), name }],
      ),
    ],
    publishers: [...publisherOptions.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
    franchises,
    collections,
  };

  return (
    // Same switch as the other scopes: from here, every tab but this one is a
    // change of address rather than another render of the page.
    <SearchScopeSwitch
      serverScope="games"
      lang={lang}
      viewerId={user?.id ?? null}
    >
      <CatalogSearchWorkspace
        lang={lang}
        currentYear={new Date().getUTCFullYear()}
        options={options}
        enabled={Boolean(user)}
        createMode={createMode}
        showScopeTabs={!createMode}
      />
    </SearchScopeSwitch>
  );
}
