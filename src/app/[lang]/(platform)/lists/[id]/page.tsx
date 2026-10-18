import { getMediaUrl } from "@/features/media/media-url";
import { getList } from "@/features/activity/server/content";
import { avatarInitial } from "@/features/profile/avatar";
import type { CommentScope } from "@/features/privacy/comment-scope";
import { serverApi } from "@/server/api/api-server";
import type { TierlistResponse } from "@/features/activity/content-types";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { FolderClosed, LayoutGrid, Layers3, ListOrdered } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { pageHeadingClass } from "@/components/shared/page-sections";
import { LikeButton } from "@/components/shared/like-button";
import { RecordView } from "@/features/games/components/record-view";
import { ShareButton } from "@/components/shared/share-button";
import { ListAddGame } from "@/features/lists/components/list-add-game";
import { CollectionGridSkeleton } from "@/features/lists/components/collection-grid-skeleton";
import { ListItemsGrid } from "@/features/lists/components/list-items-grid";
import { WhenListEditing } from "@/features/lists/components/list-mode";
import { TierlistModes } from "@/features/tierlists/components/tierlist-modes";
import { ReloadError } from "@/components/ui/reload-error";
import { ListOwnerControls } from "@/features/lists/components/list-owner-controls";
import {
  LeaveSharedList,
  ListCollaboratorsControl,
} from "@/features/lists/components/list-collaborators";
import { ListCollaboratorsLine } from "@/features/lists/components/list-collaborators-line";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { ListViewMode } from "@/features/lists/components/list-view-mode";
import { ListReport } from "@/features/lists/components/list-report";
import { ListsByUsername } from "@/features/lists/components/lists-by-username";
import { ListDraftPublish } from "@/features/lists/components/list-draft-publish";
import { ListPlayedStats } from "@/features/lists/components/list-played-stats";
import { RelativeTime } from "@/components/shared/relative-time";
import { TierlistSkeleton } from "@/features/tierlists/components/tierlist-board";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { resolveGameCover } from "@/features/games/game-cover";
import { ContentComments } from "@/features/comments/components/content-comments";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { ProfileLevelBadge } from "@/features/profile/components/profile-level-badge";
import type { ProfileLevel } from "@/features/profile/profile-level";
import { jsonLd, socialMetadata, SITE_URL } from "@/server/seo/seo";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { contentKey } from "@/shared/utils/public-id";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";

type Props = PageProps<"/[lang]/lists/[id]">;

function ListAuthor({
  owner,
  lang,
  standing,
  ownerId,
}: {
  owner: {
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    verified: boolean;
  } | null;
  lang: UiLang;
  standing?: ProfileLevel | null;
  ownerId: string;
}) {
  const t = uiText(lang);
  if (!owner?.username) return null;
  return (
    <span className="list-detail-author">
      <Link href={`/${lang}/u/${owner.username}`}>
        <span>
          {owner.avatar_url ? (
            <Image
              src={getMediaUrl(owner.avatar_url)}
              alt=""
              fill
              sizes="28px"
              unoptimized
            />
          ) : (
            avatarInitial(owner)
          )}
        </span>
        <small>
          {t.by} {owner.display_name || `@${owner.username}`}
        </small>
      </Link>
      {/* Siblings of the link: the level badge is a button. */}
      {standing && <ProfileLevelBadge lang={lang} standing={standing} />}
      {owner.verified && <VerifiedBadge lang={lang} profileId={ownerId} />}
    </span>
  );
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, id } = await params;
  if (!hasLocale(lang)) return {};
  const profileTitle = tri(
    lang,
    `Listas de @${id}`,
    `@${id}'s lists`,
    `Listas de @${id}`,
  );
  const profileDescription = tri(
    lang,
    `Coleções e tierlists publicadas por @${id}.`,
    `Collections and tier lists published by @${id}.`,
    `Colecciones y tierlists publicadas por @${id}.`,
  );
  const profileMetadata = {
    title: profileTitle,
    description: profileDescription,
    ...socialMetadata({
      lang,
      path: `/lists/${id}`,
      title: profileTitle,
      description: profileDescription,
      type: "profile",
      image: null,
      largeImage: true,
    }),
  } satisfies Metadata;
  const key = contentKey(id);
  if (!key) return profileMetadata;
  const list = (await getList(id))?.data;
  if (!list) return profileMetadata;
  const owner = Array.isArray(list.profiles) ? list.profiles[0] : list.profiles;
  const description =
    list.description ||
    (list.kind === "TIERLIST"
      ? tri(
          lang,
          `Uma tierlist de jogos criada por @${owner?.username} no uloggd.`,
          `A game tier list by @${owner?.username} on uloggd.`,
          `Una tierlist de juegos creada por @${owner?.username} en uloggd.`,
        )
      : tri(
          lang,
          `Uma lista de jogos criada por @${owner?.username} no uloggd.`,
          `A game list by @${owner?.username} on uloggd.`,
          `Una lista de juegos creada por @${owner?.username} en uloggd.`,
        ));
  return {
    title: list.name,
    description,
    // Always the short id, never the uuid form of the same list, two URLs for
    // one page is exactly what a canonical exists to collapse.
    ...socialMetadata({
      lang,
      path: `/lists/${list.public_id}`,
      title: list.name,
      description,
      image: null,
      largeImage: true,
    }),
  };
}

// Streamed under Suspense: the tier API hydrates IGDB covers, the slow
// part of the page. The header renders first, this fills in behind the tier
// skeleton. Owners choose the same read-only board visitors see or the full
// editor; empty boards keep their explicit empty state in view mode.
async function TierlistBody({
  listId,
  isOwner,
  isEditing,
  lang,
}: {
  listId: string;
  ownerId: string;
  isOwner: boolean;
  isEditing: boolean;
  lang: UiLang;
}) {
  const { data: tierlist } = await serverApi.get<TierlistResponse>(
    `/lists/${listId}/tiers?pool=${isOwner && isEditing ? 1 : 0}`,
  );
  return (
    <TierlistModes
      listId={listId}
      initial={tierlist}
      initialHasPool={isOwner && isEditing}
      isOwner={isOwner}
      lang={lang}
    />
  );
}

type ListResponse = NonNullable<Awaited<ReturnType<typeof getList>>>;
type ListData = NonNullable<ListResponse["data"]>;
type ListItem = NonNullable<ListData["items"]>[number];

/**
 * The games of a collection, streamed under the header.
 *
 * Every game in the list is looked up on IGDB for its cover and name, and the
 * header used to wait for all of them: three seconds before the title of a
 * long list appeared. The title, author and counts are already in the list
 * itself, so they go out first and the grid follows.
 */
async function CollectionBody({
  list,
  items,
  ownerName,
  ownerUsername,
  coverOwner,
  covers,
  viewerStates,
  editable,
  ownsList,
  viewerEnabled,
  lang,
}: {
  list: ListData;
  items: ListItem[];
  ownerName: string;
  ownerUsername: string | undefined;
  coverOwner: string | undefined;
  covers: ListResponse["context"]["covers"];
  viewerStates: ListResponse["viewer_states"];
  editable: boolean;
  /** The owner orders the list; collaborators look after their own picks. */
  ownsList: boolean;
  viewerEnabled: boolean;
  lang: UiLang;
}) {
  const games = await getGamesForRows(items);
  const customById = new Map(
    (covers ?? [])
      .filter((cover) => cover.profile_id === coverOwner)
      .map((cover) => [cover.igdb_id, cover.custom_cover_url]),
  );
  const byId = new Map(
    games.map((game) => [
      game.id,
      {
        ...game,
        coverUrl: resolveGameCover(game.coverUrl, customById.get(game.id)),
      },
    ]),
  );
  // Games in the list and not one of them found: the catalogue did not
  // answer, since a list of games that do not exist is not something anybody
  // can make. Saying the list is empty would be a claim about the list.
  if (items.length && !byId.size)
    return (
      <ReloadError
        lang={lang}
        what={tri(
          lang,
          "os jogos desta lista",
          "the games in this list",
          "los juegos de esta lista",
        )}
      />
    );
  const isRanked = Boolean(list.ranked);
  return (
    <>
      {/* A public list is an ordered set of named things, which is exactly what
          ItemList describes. Private and followers-only lists are left out:
          handing a crawler the contents is publishing them, whatever the page
          does afterwards. */}
      {list.visibility === "PUBLIC" && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={jsonLd({
            "@context": "https://schema.org",
            "@type": "ItemList",
            "@id": `${SITE_URL}/${lang}/lists/${list.public_id}`,
            url: `${SITE_URL}/${lang}/lists/${list.public_id}`,
            name: list.name,
            description: list.description ?? undefined,
            numberOfItems: items.length,
            itemListOrder: isRanked
              ? "https://schema.org/ItemListOrderDescending"
              : "https://schema.org/ItemListUnordered",
            author: {
              "@type": "Person",
              name: ownerName,
              url: `${SITE_URL}/${lang}/u/${ownerUsername}`,
            },
            // Capped: a list of several hundred games would put more markup on
            // the page than content, and crawlers truncate it regardless.
            itemListElement: items.slice(0, 50).map((item, index) => ({
              "@type": "ListItem",
              position: index + 1,
              item: {
                "@type": "VideoGame",
                name: byId.get(item.igdb_id)?.name ?? slugTitle(item.game_slug),
                url: `${SITE_URL}/${lang}/game/${item.game_slug}`,
              },
            })),
          })}
        />
      )}
      {items.length ? (
        <ListItemsGrid
          listId={list.id}
          items={items
            .filter((item) => byId.has(item.igdb_id))
            .map((item) => ({
              id: item.id,
              igdbId: item.igdb_id,
              note: item.note,
              addedBy: item.added_by ?? null,
              mine: Boolean(item.mine),
              mark_mode: item.mark_mode ?? null,
              mark_color: item.mark_color ?? null,
            }))}
          games={Object.fromEntries(byId)}
          isOwner={editable}
          ordersList={ownsList}
          ranked={Boolean(list.ranked)}
          lang={lang}
          viewerEnabled={viewerEnabled}
          initialById={Object.fromEntries(
            (viewerStates ?? []).map((state) => [state.igdb_id, state]),
          )}
        />
      ) : (
        <EmptyState
          icon={Layers3}
          title={tri(lang, "Lista vazia", "Empty list", "Lista vacía")}
          lead={tri(
            lang,
            "Os jogos adicionados aparecerão aqui.",
            "Added games will appear here.",
            "Los juegos añadidos aparecerán aquí.",
          )}
        />
      )}
    </>
  );
}

export default async function ListPage({ params, searchParams }: Props) {
  const [{ lang, id }, query] = await Promise.all([params, searchParams]);
  const key = contentKey(id);
  if (!hasLocale(lang)) notFound();
  if (!key) return <ListsByUsername lang={lang} username={id} query={query} />;
  const [response, user] = await Promise.all([getList(id), getAuthUser()]);
  const list = response?.data;
  if (!response || !list)
    return <ListsByUsername lang={lang} username={id} query={query} />;
  if (key[0] === "id") permanentRedirect(`/${lang}/lists/${list.public_id}`);

  const owner = Array.isArray(list.profiles) ? list.profiles[0] : list.profiles;
  const isOwner = user?.id === list.profile_id;
  // The owner and the people they invited edit the games; the list itself
  // (settings, publishing, deletion, who collaborates) stays the owner's.
  const canEdit = isOwner || Boolean(list.can_edit);
  const isEditing = canEdit && query.edit === "1";
  const collaborators = list.collaborators ?? [];
  const listHref = `/${lang}/lists/${list.public_id}`;
  const { context } = response;
  const standing = context.standing;
  // Two rules decide who may comment, and both apply: the owner's, for
  // everything they post, and this list's own (the list dialog sets it, and
  // the database enforces both). Gating on the owner's alone showed the box
  // on a list closed to comments, and the post then failed.
  const follows = Boolean(context.viewer_follows);
  const allows = (scope: CommentScope) =>
    scope === "EVERYONE" || (scope === "FOLLOWERS" && follows);
  const ownerScope = (owner?.content_comment_scope ??
    "EVERYONE") as CommentScope;
  const listScope = list.comments_scope ?? "EVERYONE";
  const canComment =
    Boolean(user) && (isOwner || (allows(ownerScope) && allows(listScope)));
  // The notice under a closed box describes whichever rule is stricter.
  const commentsScope: CommentScope =
    ownerScope === "NOBODY" || listScope === "NOBODY"
      ? "NOBODY"
      : ownerScope === "FOLLOWERS" || listScope === "FOLLOWERS"
        ? "FOLLOWERS"
        : "EVERYONE";
  const updated = (
    <small>
      {tri(lang, "Atualizada", "Updated", "Actualizada")}{" "}
      <RelativeTime value={list.updated_at} lang={lang} />
    </small>
  );

  if (list.kind === "TIERLIST") {
    const t = uiText(lang);
    const likeState = context.like;
    const rankedCount = response.live_ids.length;
    return (
      <main className="social-page">
        {user && <RecordView type="list" listId={list.id} />}
        <header className="list-detail-header">
          <h1 className={cn(pageHeadingClass, "mt-2.25")}>{list.name}</h1>
          <ListAuthor
            owner={owner}
            lang={lang}
            standing={standing}
            ownerId={list.profile_id}
          />
          <ListCollaboratorsLine
            people={collaborators}
            owner={owner ?? null}
            lang={lang}
          />
          {list.description && <p>{list.description}</p>}
          <div className="list-detail-meta flex-wrap">
            <span className="list-preview-mode" data-mode="tierlist">
              <LayoutGrid size={13} aria-hidden /> Tierlist
            </span>
            <small>
              {rankedCount} {rankedCount === 1 ? t.gameLower : t.gamesLower}
            </small>
            {updated}
            {/* Where its owner filed it, and a way back to the rest of that
              folder. Theirs alone: a folder is how somebody arranges their own
              shelves, and it says nothing about the list to anybody else. */}
            {isOwner &&
              (list.folders ?? []).map((folder) => (
                <Link
                  key={folder.id}
                  className="list-detail-folder"
                  href={`/${lang}/lists/${owner.username}?folder=${folder.public_id}`}
                >
                  <FolderClosed size={12} aria-hidden />
                  {folder.name}
                </Link>
              ))}
          </div>
          <div className="list-detail-social">
            <LikeButton
              contentType="list"
              contentId={list.id}
              count={Number(likeState?.like_count ?? 0)}
              liked={Boolean(likeState?.liked_by_viewer)}
              canLike={Boolean(user)}
              lang={lang}
            />
            <ShareButton
              className="content-share-action"
              title={list.name}
              text={tri(
                lang,
                `Tierlist por @${owner?.username} no uloggd`,
                `Tierlist by @${owner?.username} on uloggd`,
                `Tierlist de @${owner?.username} en uloggd`,
              )}
              label={t.share}
              copiedLabel={t.linkCopied}
              lang={lang}
            />
            {user && !canEdit && (
              <ListReport
                listId={list.id}
                ownerUsername={owner.username}
                lang={lang}
              />
            )}
            <StaffRemove
              kind="LIST"
              id={list.id}
              lang={lang}
              authorId={list.profile_id}
              afterRemove={`/${lang}/u/${owner.username}`}
            />
          </div>
          {isOwner && list.draft && (
            <ListDraftPublish listId={list.id} lang={lang} />
          )}
          {canEdit && (
            <div className="list-detail-owner-workspace">
              <ListViewMode href={listHref} lang={lang} />
              <WhenListEditing>
                {isOwner ? (
                  <ListOwnerControls
                    list={list}
                    lang={lang}
                    returnHref={`/${lang}/lists/${owner?.username}`}
                    extra={
                      <ListCollaboratorsControl
                        listId={list.id}
                        ownerUsername={owner.username}
                        initial={collaborators}
                        lang={lang}
                      />
                    }
                  />
                ) : (
                  <LeaveSharedList
                    listId={list.id}
                    viewerId={user!.id}
                    returnHref={`/${lang}/lists/${owner?.username}`}
                    lang={lang}
                  />
                )}
              </WhenListEditing>
            </div>
          )}
        </header>
        <Suspense fallback={<TierlistSkeleton />}>
          <TierlistBody
            listId={list.id}
            ownerId={list.profile_id}
            isOwner={canEdit}
            isEditing={isEditing}
            lang={lang}
          />
        </Suspense>
        <ContentComments
          contentType="list"
          contentId={list.id}
          ownerId={list.profile_id}
          viewerId={user?.id ?? null}
          canComment={canComment}
          commentsScope={commentsScope}
          lang={lang}
        />
      </main>
    );
  }

  const items = [...(list.items ?? [])].sort((a, b) => a.position - b.position);
  const likeState = context.like;
  const coverOwner =
    context.custom_cover_scope === "EVERYONE" ? list.profile_id : user?.id;
  const t = uiText(lang);
  const isRanked = Boolean(list.ranked);
  return (
    <main className="social-page">
      {user && <RecordView type="list" listId={list.id} />}
      <header className="list-detail-header">
        <h1 className={cn(pageHeadingClass, "mt-2.25")}>{list.name}</h1>
        <ListAuthor
          owner={owner}
          lang={lang}
          standing={standing}
          ownerId={list.profile_id}
        />
        <ListCollaboratorsLine
          people={collaborators}
          owner={owner ?? null}
          lang={lang}
        />
        {list.description && <p>{list.description}</p>}
        <div className="list-detail-meta flex-wrap">
          <span
            className="list-preview-mode"
            data-ranked={isRanked || undefined}
          >
            {isRanked ? (
              <ListOrdered size={13} aria-hidden />
            ) : (
              <Layers3 size={13} aria-hidden />
            )}
            {isRanked
              ? tri(lang, "Ranking", "Ranking", "Ranking")
              : tri(lang, "Coleção", "Collection", "Colección")}
          </span>
          <small>
            {items.length} {items.length === 1 ? t.gameLower : t.gamesLower}
          </small>
          {updated}
          {/* Where its owner filed it, and a way back to the rest of that
            folder. Theirs alone: a folder is how somebody arranges their own
            shelves, and it says nothing about the list to anybody else. */}
          {isOwner &&
            (list.folders ?? []).map((folder) => (
              <Link
                key={folder.id}
                className="list-detail-folder"
                href={`/${lang}/lists/${owner.username}?folder=${folder.public_id}`}
              >
                <FolderClosed size={12} aria-hidden />
                {folder.name}
              </Link>
            ))}
        </div>
        {/* The reader's own way through the list, from the library rows the
            list read already returns; nothing to say to somebody signed out. */}
        {user && items.length > 0 && (
          <ListPlayedStats
            gameIds={items.map((item) => item.igdb_id)}
            initial={response.viewer_states ?? []}
            lang={lang}
          />
        )}
        <div className="list-detail-social">
          <LikeButton
            contentType="list"
            contentId={list.id}
            count={Number(likeState?.like_count ?? 0)}
            liked={Boolean(likeState?.liked_by_viewer)}
            canLike={Boolean(user)}
            lang={lang}
          />
          <ShareButton
            className="content-share-action"
            title={list.name}
            text={tri(
              lang,
              `Lista de jogos por @${owner?.username} no uloggd`,
              `Game list by @${owner?.username} on uloggd`,
              `Lista de juegos de @${owner?.username} en uloggd`,
            )}
            label={t.share}
            copiedLabel={t.linkCopied}
            lang={lang}
          />
          {/* As on a tier list: anybody signed in who cannot edit it. A
              collection or a ranking had no way to be reported from its
              page at all. */}
          {user && !canEdit && (
            <ListReport
              listId={list.id}
              ownerUsername={owner.username}
              lang={lang}
            />
          )}
          <StaffRemove
            kind="LIST"
            id={list.id}
            lang={lang}
            authorId={list.profile_id}
            afterRemove={`/${lang}/u/${owner.username}`}
          />
        </div>
        {isOwner && list.draft && (
          <ListDraftPublish listId={list.id} lang={lang} />
        )}
        {canEdit && (
          <div className="list-detail-owner-workspace">
            <ListViewMode href={listHref} lang={lang} />
            <WhenListEditing>
              <div className="list-detail-owner-row">
                <ListAddGame
                  listId={list.id}
                  inListIds={items.map((item) => item.igdb_id)}
                  lang={lang}
                />
                {isOwner ? (
                  <ListOwnerControls
                    list={list}
                    lang={lang}
                    returnHref={`/${lang}/lists/${owner?.username}`}
                    extra={
                      <ListCollaboratorsControl
                        listId={list.id}
                        ownerUsername={owner.username}
                        initial={collaborators}
                        lang={lang}
                      />
                    }
                  />
                ) : (
                  <LeaveSharedList
                    listId={list.id}
                    viewerId={user!.id}
                    returnHref={`/${lang}/lists/${owner?.username}`}
                    lang={lang}
                  />
                )}
              </div>
            </WhenListEditing>
          </div>
        )}
      </header>
      <Suspense fallback={<CollectionGridSkeleton count={items.length} />}>
        <CollectionBody
          list={list}
          items={items}
          ownerName={owner?.display_name || `@${owner?.username}`}
          ownerUsername={owner?.username}
          coverOwner={coverOwner}
          covers={context.covers ?? []}
          viewerStates={response.viewer_states ?? []}
          editable={canEdit}
          ownsList={isOwner}
          viewerEnabled={Boolean(user)}
          lang={lang}
        />
      </Suspense>
      <ContentComments
        contentType="list"
        contentId={list.id}
        ownerId={list.profile_id}
        viewerId={user?.id ?? null}
        canComment={canComment}
        commentsScope={commentsScope}
        lang={lang}
      />
    </main>
  );
}
