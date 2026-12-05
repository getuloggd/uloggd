"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import { useState } from "react";
import { Search, UserRound } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { useSearchParams } from "next/navigation";
import { ShallowLink, shallowNavigate } from "@/components/shared/shallow-link";
import { SearchSubmit } from "@/features/search/components/search-submit";
import { ConnectionCard } from "./connection-card";
import { ConnectionsBodySkeleton } from "@/components/shared/workspace-body-skeletons";
import {
  InfiniteListFooter,
  useInfiniteList,
} from "@/components/shared/infinite-list";
import { LoadError } from "@/components/ui/load-error";
import type { ConnectionRow } from "@/features/connections/connections";
import { useApi } from "@/shared/hooks/use-api";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

const PAGE_SIZE = 24;

/**
 * Followers and following, with the search over them.
 *
 * Each tab and each search was a page from the server, which read the profile,
 * its counts and the people again to show the other half of the same list. The
 * page draws the header and the counts once now, and this reads the tab and the
 * search from the address and asks for the people alone, keeping the last list
 * on screen, dimmed, while the next arrives.
 */
export function ConnectionsList({
  username,
  lang,
  viewerId,
  followers,
  following,
}: {
  username: string;
  lang: UiLang;
  viewerId: string | null;
  followers: number;
  following: number;
}) {
  const t = uiText(lang);
  const params = useSearchParams();
  const tab = params?.get("tab") === "following" ? "following" : "followers";
  const query = (params?.get("q") ?? "").trim();
  const [draft, setDraft] = useState(query);
  const [seenQuery, setSeenQuery] = useState(query);
  if (seenQuery !== query) {
    setSeenQuery(query);
    setDraft(query);
  }

  // Searches filter on the server and are capped at 60; the plain list is
  // paged by date as the reader scrolls.
  const request = new URLSearchParams({
    tab,
    limit: String(query ? 60 : PAGE_SIZE),
    ...(query ? { q: query } : {}),
  });
  const path = `/profiles/${encodeURIComponent(username)}/connections?${request}`;
  const answer = useApi<{ data: ConnectionRow[] }>(path, {
    keepPrevious: true,
  });
  const rows = answer.payload?.data ?? null;
  const list = useInfiniteList<ConnectionRow, string>({
    // Another tab or search is another list.
    key: path,
    first: rows && {
      items: rows,
      next:
        !query && rows.length === PAGE_SIZE
          ? rows[rows.length - 1].created_at
          : null,
    },
    idOf: (row) => row.person.id,
    load: async (before, signal) => {
      const asked = new URLSearchParams({
        tab,
        limit: String(PAGE_SIZE),
        before,
      });
      const { data } = await api.get<{ data: ConnectionRow[] }>(
        `/profiles/${encodeURIComponent(username)}/connections?${asked}`,
        signal,
      );
      return {
        items: data,
        next: data.length < PAGE_SIZE ? null : data[data.length - 1].created_at,
      };
    },
  });
  const people = list.items.map((row) => row.person);

  const base = `/${lang}/u/${username}/connections`;
  const hrefFor = (next: "followers" | "following") =>
    `${base}?tab=${next}${query ? `&q=${encodeURIComponent(query)}` : ""}`;

  return (
    <>
      <nav
        className={tabBarClass({ className: "mt-3.5" })}
        aria-label={tri(
          lang,
          "Filtrar conexões",
          "Filter connections",
          "Filtrar conexiones",
        )}
      >
        <ShallowLink
          href={hrefFor("followers")}
          aria-current={tab === "followers" ? "page" : undefined}
          className={tabClass()}
          data-ui
        >
          {t.followers}{" "}
          <span className={tabCountClass({ count: followers })}>
            {followers}
          </span>
        </ShallowLink>
        <ShallowLink
          href={hrefFor("following")}
          aria-current={tab === "following" ? "page" : undefined}
          className={tabClass()}
          data-ui
        >
          {t.following}{" "}
          <span className={tabCountClass({ count: following })}>
            {following}
          </span>
        </ShallowLink>
      </nav>
      <form
        className="profile-connections-search"
        onSubmit={(event) => {
          event.preventDefault();
          const term = draft.trim();
          shallowNavigate(
            `${base}?tab=${tab}${term ? `&q=${encodeURIComponent(term)}` : ""}`,
          );
        }}
      >
        <label className="search-field-hit">
          <Search size={16} />
          <input
            type="search"
            name="q"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={tri(
              lang,
              "Buscar por nome ou @usuário",
              "Search name or @user",
              "Buscar por nombre o @usuario",
            )}
            aria-label={tri(
              lang,
              "Buscar conexões",
              "Search connections",
              "Buscar conexiones",
            )}
          />
        </label>
        <SearchSubmit lang={lang} />
      </form>
      {answer.error != null && rows !== null && (
        <LoadError
          lang={lang}
          onRetry={answer.reload}
          what={tri(lang, "as conexões", "the connections", "las conexiones")}
        />
      )}
      {rows === null ? (
        answer.error && !answer.loading ? (
          <LoadError
            lang={lang}
            onRetry={answer.reload}
            what={tri(lang, "as conexões", "the connections", "las conexiones")}
          />
        ) : (
          <ConnectionsBodySkeleton />
        )
      ) : people.length ? (
        <div className="pending-region" data-stale={answer.stale || undefined}>
          <div className="profile-connections-grid">
            {people.map((person) => (
              <ConnectionCard
                key={person.id}
                person={person}
                lang={lang}
                viewerId={viewerId}
              />
            ))}
          </div>
          {!answer.stale && (
            <InfiniteListFooter
              list={list}
              lang={lang}
              skeleton={<ConnectionsBodySkeleton />}
            />
          )}
        </div>
      ) : answer.error || answer.loading ? null : (
        <EmptyState
          icon={UserRound}
          title={
            query
              ? tri(
                  lang,
                  "Nenhuma conexão encontrada",
                  "No connections found",
                  "No se encontraron conexiones",
                )
              : tri(
                  lang,
                  "Ninguém por aqui ainda",
                  "No one here yet",
                  "Todavía no hay nadie por aquí",
                )
          }
          lead={tri(
            lang,
            "Esta parte da rede ainda está vazia.",
            "This part of the network is still empty.",
            "Esta parte de la red todavía está vacía.",
          )}
          role="status"
        />
      )}
    </>
  );
}
