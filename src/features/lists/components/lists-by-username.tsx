import { Gamepad2, Layers3 } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { notFound } from "next/navigation";
import { ListsWorkspacePage } from "./lists-owner-workspace";
import { serverApi } from "@/server/api/api-server";
import { getPublicProfile } from "@/features/profile/server/profiles";
import type { ListFolder, ProfileLists } from "@/features/lists/lists-types";
import {
  LIST_PAGE_SIZE,
  listFolderToAsk,
  type ListFilters,
  type ListSort,
} from "@/features/lists/lists-types";
import { getAuthUser } from "@/server/auth/session";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { ListsCollection } from "./lists-collection";
import {
  WorkspaceHero,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { cn } from "@/shared/utils/utils";

const MODES = new Set<NonNullable<ListFilters["mode"]>>([
  "ALL",
  "RANKED",
  "COLLECTION",
  "TIERLIST",
  "BINGO",
]);
const SORTS = new Set<ListSort>(["recent", "oldest", "name", "size", "likes"]);

/**
 * Somebody else's lists.
 *
 * The same page the owner gets, minus what only an owner can do. It used to
 * be a different page entirely: a bare grid with a "load more" under it, no
 * search, no sort, and no way to ask for only the rankings, on exactly the
 * lists the owner could do all three to. The person who had never seen them
 * before was the one given the fewest ways to find anything.
 *
 * Visibility is enforced by row policies, including lists shared with followers.
 */
export async function ListsByUsername({
  lang,
  username,
  query,
}: {
  lang: UiLang;
  username: string;
  query: Record<string, string | string[] | undefined>;
}) {
  const [response, viewer] = await Promise.all([
    getPublicProfile(username),
    getAuthUser(),
  ]);
  const profile = response?.data;
  if (!profile?.username) notFound();
  const viewerId = viewer?.id ?? null;
  if (viewerId && viewerId === profile.id)
    return (
      <ListsWorkspacePage
        profile={profile}
        lang={lang}
        query={query}
        userId={viewerId}
      />
    );

  const rawMode =
    typeof query.mode === "string"
      ? (query.mode.toUpperCase() as NonNullable<ListFilters["mode"]>)
      : "ALL";
  const mode = MODES.has(rawMode) ? rawMode : "ALL";
  const rawSort =
    typeof query.sort === "string" ? (query.sort as ListSort) : "recent";
  const sort = SORTS.has(rawSort) ? rawSort : "recent";
  const searchQuery =
    typeof query.q === "string" ? query.q.trim().slice(0, 60) : "";
  const rawFolder = typeof query.folder === "string" ? query.folder : "";
  const folder = /^[0-9A-Za-z]{8,24}$/.test(rawFolder) ? rawFolder : "";

  // The page in the address, read as the client reads it (`ListsCollection`).
  const page = Math.min(
    Math.max(1, Math.trunc(Number(query.page)) || 1),
    Math.floor(2_000 / LIST_PAGE_SIZE) + 1,
  );
  const filters = new URLSearchParams({
    visibility: "ALL",
    mode,
    sort,
    q: searchQuery,
    limit: String(LIST_PAGE_SIZE),
  });
  if (page > 1) filters.set("offset", String((page - 1) * LIST_PAGE_SIZE));
  const scope = query.scope === "shared" ? "shared" : "own";
  if (scope === "shared") filters.set("scope", "shared");
  const asked = listFolderToAsk({ folder, q: searchQuery, mode, scope });
  if (asked) filters.set("folder", asked);
  const [result, folders] = await Promise.all([
    serverApi.get<ProfileLists>(
      `/profiles/${encodeURIComponent(username)}/lists?${filters}`,
    ),
    serverApi.get<{ data: ListFolder[]; unfiled: number }>(
      `/profiles/${encodeURIComponent(username)}/lists/folders`,
    ),
  ]);
  const t = uiText(lang);
  const name = profile.display_name || `@${profile.username}`;

  return (
    <main className={cn(workspacePageClass, "lists-page")}>
      <WorkspaceHero
        profile={profile}
        title={{
          name,
          template: tri(
            lang,
            "Listas de {name}",
            "{name}'s lists",
            "Listas de {name}",
          ),
        }}
        description={tri(
          lang,
          `Coleções, rankings, tierlists e bingos publicados por @${profile.username}.`,
          `Collections, rankings, tier lists, and bingo cards published by @${profile.username}.`,
          `Colecciones, rankings, tierlists y bingos publicados por @${profile.username}.`,
        )}
        stats={[
          { icon: <Layers3 size={14} />, label: t.lists, value: result.total },
          {
            icon: <Gamepad2 size={14} />,
            label: t.games,
            value: result.games ?? 0,
          },
        ]}
      />
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        {result.total === 0 && !result.shared ? (
          <EmptyState
            icon={Layers3}
            title={tri(
              lang,
              "Nenhuma lista visível",
              "No visible lists",
              "Ninguna lista visible",
            )}
            lead={tri(
              lang,
              "Este usuário ainda não publicou nenhuma coleção.",
              "This user has not published any collections yet.",
              "Este usuario todavía no ha publicado ninguna colección.",
            )}
          />
        ) : (
          <ListsCollection
            lang={lang}
            ownerId={profile.id}
            ownerUsername={profile.username}
            owner={false}
            ownLabel={tri(
              lang,
              `Listas de @${profile.username}`,
              `@${profile.username}'s lists`,
              `Listas de @${profile.username}`,
            )}
            sharedTotal={result.shared ?? 0}
            initial={result.data}
            total={result.matching}
            grandTotal={result.total}
            pageSize={LIST_PAGE_SIZE}
            folders={folders.data}
            filters={{
              visibility: "ALL",
              mode,
              sort,
              q: searchQuery,
              folder,
              scope,
              page,
            }}
          />
        )}
      </div>
    </main>
  );
}
