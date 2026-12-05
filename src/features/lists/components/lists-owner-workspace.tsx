import { Gamepad2, Globe2, Layers3 } from "lucide-react";
import { redirect } from "next/navigation";
import {
  WorkspaceHero,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { ListsCollection } from "./lists-collection";
import { serverApi } from "@/server/api/api-server";
import type { PublicProfile } from "@/features/profile/profile-types";
import type { ProfileLists } from "@/features/lists/lists-types";
import {
  LIST_PAGE_SIZE,
  listFolderToAsk,
  type ListFilters,
  type ListFolder,
  type ListSort,
  type ListVisibility,
} from "@/features/lists/lists-types";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

const VISIBILITIES = new Set<ListVisibility | "ALL">([
  "ALL",
  "PUBLIC",
  "FOLLOWERS",
  "PRIVATE",
]);
const MODES = new Set<NonNullable<ListFilters["mode"]>>([
  "ALL",
  "RANKED",
  "COLLECTION",
  "TIERLIST",
  "BINGO",
]);
const SORTS = new Set<ListSort>(["recent", "oldest", "name", "size", "likes"]);

export async function ListsWorkspacePage({
  lang,
  query,
  userId,
  profile,
}: {
  lang: "pt-BR" | "en" | "es";
  query: Record<string, string | string[] | undefined>;
  userId: string;
  profile: PublicProfile;
}) {
  const user = { id: userId };

  // Filter defaults live here so both the query and the client hydration read
  // from the same source of truth. Anything outside the whitelist is coerced
  // to the safe default before reaching the API.
  const rawVisibility =
    typeof query.visibility === "string"
      ? (query.visibility.toUpperCase() as ListVisibility | "ALL")
      : "ALL";
  const visibility = VISIBILITIES.has(rawVisibility) ? rawVisibility : "ALL";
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
  // A folder's short id. Anything else is dropped rather than sent on, the
  // way every other filter here is; "NONE" (the unfiled chip of before) is
  // the root now.
  const rawFolder = typeof query.folder === "string" ? query.folder : "";
  const folder = /^[0-9A-Za-z]{8,24}$/.test(rawFolder) ? rawFolder : "";

  // The page in the address, read as the client reads it (`ListsCollection`).
  const page = Math.min(
    Math.max(1, Math.trunc(Number(query.page)) || 1),
    Math.floor(2_000 / LIST_PAGE_SIZE) + 1,
  );
  const filters = new URLSearchParams({
    visibility,
    mode,
    sort,
    q: searchQuery,
    limit: String(LIST_PAGE_SIZE),
  });
  if (page > 1) filters.set("offset", String((page - 1) * LIST_PAGE_SIZE));
  const scope = query.scope === "shared" ? "shared" : "own";
  if (scope === "shared") filters.set("scope", "shared");
  // The open folder, or the root's own shelf (the lists in none), as the
  // collection asks for them in the browser.
  const asked = listFolderToAsk({
    folder,
    q: searchQuery,
    mode,
    visibility,
    scope,
  });
  if (asked) filters.set("folder", asked);
  // The folders beside the lists, in one pass: they are the headings over the
  // same grid, and a second round trip for four short rows is a round trip.
  const [result, folders] = await Promise.all([
    serverApi.get<ProfileLists>(
      `/profiles/${encodeURIComponent(profile.username)}/lists?${filters}`,
    ),
    serverApi.get<{ data: ListFolder[]; unfiled: number }>("/lists/folders"),
  ]);
  const lists = result.data,
    filteredCount = result.matching;
  // The tab counts come with any page; the hero's totals are always the
  // account's own lists, whichever tab is open.
  const totalCount = { count: result.total },
    publicCount = { count: result.public },
    gamesCount = { count: result.games };
  if (!profile?.username) redirect(`/${lang}/onboarding/username`);
  const t = uiText(lang);
  const heroTotal = totalCount.count ?? 0;

  return (
    <main className={cn(workspacePageClass, "lists-page")}>
      <WorkspaceHero
        profile={profile}
        // The owner's own shelf says so, as the library does ("Sua
        // biblioteca"); anybody else's names its owner.
        title={tri(lang, "Suas listas", "Your lists", "Tus listas")}
        description={tri(
          lang,
          "Monte coleções por tema ou rankings quando a ordem importar.",
          "Build themed collections, or rankings when order matters.",
          "Arma colecciones por tema o rankings cuando el orden importe.",
        )}
        stats={[
          {
            icon: <Layers3 size={14} />,
            label: t.lists,
            value: heroTotal,
          },
          {
            icon: <Gamepad2 size={14} />,
            label: t.games,
            value: gamesCount.count ?? 0,
          },
          {
            icon: <Globe2 size={14} />,
            label: tri(lang, "Públicas", "Public", "Públicas"),
            value: publicCount.count ?? 0,
          },
        ]}
      />
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        {/* Not branched on "has any lists" any more: the folders are part of
            this view, and somebody with none is exactly the person who might
            want to set their shelves up first. The collection draws the empty
            case itself, and the owner's "Nova lista" and "Nova pasta" are in
            its toolbar, as a file manager's actions are. */}
        <ListsCollection
          lang={lang}
          ownerId={user.id}
          owner
          ownLabel={tri(lang, "Minhas listas", "My lists", "Mis listas")}
          sharedTotal={result.shared ?? 0}
          initial={lists}
          total={filteredCount}
          grandTotal={heroTotal}
          pageSize={LIST_PAGE_SIZE}
          filters={{
            visibility,
            mode,
            sort,
            q: searchQuery,
            folder,
            scope,
            page,
          }}
          folders={folders.data}
          createOpen={query.create === "1"}
        />
      </div>
    </main>
  );
}
