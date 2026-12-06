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
import {
  FolderClosed,
  Grid3x3,
  LayoutGrid,
  Layers3,
  ListOrdered,
  Pyramid,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { pageHeadingClass } from "@/components/shared/page-sections";
import { LikeButton } from "@/components/shared/like-button";
import { RecordView } from "@/features/games/components/record-view";
import { ShareButton } from "@/components/shared/share-button";
import { TierlistDownload } from "@/features/lists/components/board-download";
import { bingoCellsFrom } from "@/features/bingo/bingo-lines";
import {
  BingoEmpty,
  BingoSkeleton,
} from "@/features/bingo/components/bingo-board";
import { BingoDownload } from "@/features/bingo/components/bingo-download";
import { BingoModes } from "@/features/bingo/components/bingo-modes";
import { ListAddGame } from "@/features/lists/components/list-add-game";
import { CollectionGridSkeleton } from "@/features/lists/components/collection-grid-skeleton";
import { ListItemsGrid } from "@/features/lists/components/list-items-grid";
import {
  RefreshWhenViewing,
  WhenListEditing,
  WhenListViewing,
} from "@/features/lists/components/list-mode";
import { ListStatsSection } from "@/features/lists/components/list-stats-section";
import { ListStatsSkeleton } from "@/features/lists/components/list-stats-skeleton";
import {
  computeListStats,
  expectedStatTiles,
  STATS_MIN_GAMES,
  statsWorthDrawing,
} from "@/features/lists/list-stats";
import {
  readListStatsGames,
  type ListStatsEntry,
} from "@/features/lists/server/list-stats-read";
import { TierlistModes } from "@/features/tierlists/components/tierlist-modes";
import { ReloadError } from "@/components/ui/reload-error";
import { ListOwnerControls } from "@/features/lists/components/list-owner-controls";
import {
  LeaveSharedList,
  ListCollaboratorsControl,
} from "@/features/lists/components/list-collaborators";
import { ListCollaboratorsLine } from "@/features/lists/components/list-collaborators-line";
import { ListInvitationBanner } from "@/features/lists/components/list-invitation-banner";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { ListViewMode } from "@/features/lists/components/list-view-mode";
import { ListMoreActions } from "@/features/lists/components/list-more-actions";
import { ListOriginLine } from "@/features/lists/components/list-origin-line";
import { ListsByUsername } from "@/features/lists/components/lists-by-username";
import { ListDraftPublish } from "@/features/lists/components/list-draft-publish";
import { ListPlayedStats } from "@/features/lists/components/list-played-stats";
import { listDetailPageClass } from "@/features/lists/list-detail-classes";
import { RelativeTime } from "@/components/shared/relative-time";
import { RichText } from "@/components/shared/rich-text/rich-text";
import {
  TierlistEmpty,
  TierlistSkeleton,
} from "@/features/tierlists/components/tierlist-board";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { resolveGameCover } from "@/features/games/game-cover";
import { ContentComments } from "@/features/comments/components/content-comments";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { jsonLd, socialMetadata, SITE_URL } from "@/server/seo/seo";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import { contentKey } from "@/shared/utils/public-id";
import { slugTitle } from "@/shared/utils/slug-title";

type Props = PageProps<"/[lang]/lists/[id]">;

/**
 * The description under the list's name, with the look the header's plain
 * paragraph had (`.list-detail-header p`, which skips a `RichText`): at
 * most 620px wide, 8px under the byline, 13px dim. Its paragraphs keep the
 * lines the author wrote, as `pre-line` did for the plain text.
 */
const descriptionClass = "mt-2 max-w-155 text-13 leading-[1.65] text-dim";

function ListAuthor({
  owner,
  lang,
  ownerId,
}: {
  owner: {
    username: string;
    display_name: string | null;
    avatar_url: string | null;
    verified: boolean;
  } | null;
  lang: UiLang;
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
      {/* A sibling of the link: the verified mark is a button. */}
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
  // The description's words, without its Markdown, or the site's own
  // sentence when it has none.
  const description =
    markdownPlainText(list.description, "caption") ||
    (list.kind === "TIERLIST"
      ? tri(
          lang,
          `Uma tierlist de jogos criada por @${owner?.username} no uloggd.`,
          `A game tier list by @${owner?.username} on uloggd.`,
          `Una tierlist de juegos creada por @${owner?.username} en uloggd.`,
        )
      : list.kind === "BINGO"
        ? tri(
            lang,
            `Um bingo de jogos criado por @${owner?.username} no uloggd.`,
            `A game bingo card by @${owner?.username} on uloggd.`,
            `Un bingo de juegos creado por @${owner?.username} en uloggd.`,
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

/**
 * A list's statistics, streamed under the games: the catalogue's facts and
 * the community's ratings for every game, which the games themselves do not
 * wait for. Nothing when there is too little to say.
 */
async function ListStatsBody({
  entries,
  tiers,
  ownerName,
  lang,
}: {
  entries: ListStatsEntry[];
  tiers: TierlistResponse["data"]["tiers"] | null;
  ownerName: string | null;
  lang: UiLang;
}) {
  const stats = computeListStats({
    games: await readListStatsGames(entries, lang),
    tiers: tiers?.map(({ id, label, color }) => ({ id, label, color })) ?? null,
  });
  if (!statsWorthDrawing(stats)) return null;
  return (
    <ListStatsSection
      stats={stats}
      tierlist={tiers !== null}
      ownerName={ownerName}
      lang={lang}
    />
  );
}

// Streamed under Suspense: the tier API hydrates IGDB covers, the slow
// part of the page. The header renders first, this fills in behind the tier
// skeleton. Owners choose the same read-only board visitors see or the full
// editor; empty boards keep their explicit empty state in view mode.
async function TierlistBody({
  listId,
  isOwner,
  isEditing,
  ownerName,
  lang,
}: {
  listId: string;
  ownerId: string;
  isOwner: boolean;
  isEditing: boolean;
  /** Who made the list, for the statistics; null when it is the reader. */
  ownerName: string | null;
  lang: UiLang;
}) {
  const { data: tierlist } = await serverApi.get<TierlistResponse>(
    `/lists/${listId}/tiers?pool=${isOwner && isEditing ? 1 : 0}`,
  );
  // The board's games in its order, tier by tier, for the statistics.
  const tierOrder = new Map(
    tierlist.tiers.map((tier, index) => [tier.id, index]),
  );
  const entries: ListStatsEntry[] = tierlist.items
    .filter((item) => tierOrder.has(item.tierId))
    .sort(
      (a, b) =>
        tierOrder.get(a.tierId)! - tierOrder.get(b.tierId)! ||
        a.position - b.position,
    )
    .map((item) => ({
      igdbId: item.igdbId,
      slug: item.slug,
      name: item.name,
      coverUrl: item.coverUrl,
      fallbackUrl: item.fallbackUrl,
      tierId: item.tierId,
    }));
  // The figures the placeholder waits with, by how the games sit in tiers.
  const statTiles = expectedStatTiles(
    tierlist.tiers.map(
      (tier) => entries.filter((entry) => entry.tierId === tier.id).length,
    ),
  );
  return (
    <>
      <TierlistModes
        listId={listId}
        initial={tierlist}
        initialHasPool={isOwner && isEditing}
        isOwner={isOwner}
        lang={lang}
      />
      {/* The statistics are not read while the board is edited: every
          autosave asks for the page again, and each answer would look up the
          catalogue and the ratings for every game only for the section to
          stay hidden. Going back to the board asks once more, after the
          last save, and the section comes with it (`RefreshWhenViewing`,
          in the same place in both drawings). */}
      {isOwner && (
        <RefreshWhenViewing listId={listId} drawnForEditing={isEditing} />
      )}
      {entries.length >= STATS_MIN_GAMES && !isEditing && (
        <WhenListViewing canEdit={isOwner}>
          <Suspense
            fallback={
              <ListStatsSkeleton
                tiles={statTiles}
                tiers={new Set(entries.map((entry) => entry.tierId)).size}
              />
            }
          >
            <ListStatsBody
              entries={entries}
              tiers={tierlist.tiers}
              ownerName={ownerName}
              lang={lang}
            />
          </Suspense>
        </WhenListViewing>
      )}
    </>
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
  editing,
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
  /** Opened to be edited (`?edit=1`), which leaves the statistics out. */
  editing: boolean;
  /**
   * The owner or an EDITOR orders the list; other collaborators look after
   * their own picks.
   */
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
  // The statistics read what the games are made of; the tier plot needs
  // tiers, so a collection or a ranking gets the figures and the bars.
  const statsEntries: ListStatsEntry[] = items.flatMap((item) => {
    const game = byId.get(item.igdb_id);
    return game
      ? [
          {
            igdbId: item.igdb_id,
            slug: game.slug || item.game_slug,
            name: game.name,
            coverUrl: game.coverUrl,
            fallbackUrl: game.coverUrl,
            tierId: null,
          },
        ]
      : [];
  });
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
            description:
              markdownPlainText(list.description, "caption") || undefined,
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
              // The tooltip's words: client code reads no Markdown.
              noteText: markdownPlainText(item.note, "caption") || null,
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
      {/* As on a tierlist: not read while the list is edited, and asked
          for again when it is read after an edit. */}
      {editable && (
        <RefreshWhenViewing listId={list.id} drawnForEditing={editing} />
      )}
      {statsEntries.length >= STATS_MIN_GAMES && !editing && (
        <WhenListViewing canEdit={editable}>
          <Suspense
            fallback={<ListStatsSkeleton tiles={expectedStatTiles(null)} />}
          >
            <ListStatsBody
              entries={statsEntries}
              tiers={null}
              ownerName={null}
              lang={lang}
            />
          </Suspense>
        </WhenListViewing>
      )}
    </>
  );
}

/**
 * A bingo card's games, streamed under the header as a collection's are:
 * each game is looked up for its cover and name, which the header does not
 * wait for. The signed-in reader's marks come with the list's read
 * (`viewer_marks`), so their card is drawn marked; a visitor's are read
 * from the browser once it is there (`useBingoMarks`).
 */
async function BingoBody({
  list,
  items,
  coverOwner,
  covers,
  viewerMarks,
  viewerStates,
  canEdit,
  isOwner,
  editing,
  signedIn,
  lang,
}: {
  list: ListData;
  items: ListItem[];
  coverOwner: string | undefined;
  covers: ListResponse["context"]["covers"];
  viewerMarks: string[];
  viewerStates: ListResponse["viewer_states"];
  canEdit: boolean;
  /** The owner or an EDITOR (0159): moves cells and looks after every game. */
  isOwner: boolean;
  /** Opened to be edited (`?edit=1`). */
  editing: boolean;
  signedIn: boolean;
  lang: UiLang;
}) {
  const games = await getGamesForRows(items);
  const byId = new Map(games.map((game) => [game.id, game]));
  // As on a collection: games on the card and not one of them found means
  // the catalogue did not answer, not that the card is empty.
  if (items.length && !byId.size)
    return (
      <ReloadError
        lang={lang}
        what={tri(
          lang,
          "os jogos desta cartela",
          "the games on this card",
          "los juegos de este cartón",
        )}
      />
    );
  // The owner's own covers where they show them to everybody, as on a
  // collection and on the card's miniature.
  const customById = new Map(
    (covers ?? [])
      .filter((cover) => cover.profile_id === coverOwner)
      .map((cover) => [cover.igdb_id, cover.custom_cover_url]),
  );
  const cells = bingoCellsFrom(items, (item) => {
    const game = byId.get(item.igdb_id);
    return {
      itemId: item.id,
      igdbId: item.igdb_id,
      slug: game?.slug || item.game_slug,
      name: game?.name ?? slugTitle(item.game_slug),
      coverUrl: game
        ? resolveGameCover(game.coverUrl, customById.get(game.id))
        : "",
      fallbackUrl: game?.coverUrl ?? "",
      mine: Boolean(item.mine),
    };
  });
  return (
    <>
      <BingoModes
        listId={list.id}
        initialCells={cells}
        initialMarks={viewerMarks}
        viewerStates={viewerStates ?? []}
        signedIn={signedIn}
        canEdit={canEdit}
        isOwner={isOwner}
        lang={lang}
      />
      {/* As on a tierlist: the page drawn again once the card is read after
          an edit, after the editor's last write. */}
      {canEdit && (
        <RefreshWhenViewing listId={list.id} drawnForEditing={editing} />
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
  // The owner or an EDITOR (0159): sets the order, moves a card's cells and
  // looks after every game. A replica before roles says nothing, so only the
  // owner arranges there, as before.
  const canArrange = isOwner || Boolean(list.can_arrange);
  const isEditing = canEdit && query.edit === "1";
  const collaborators = list.collaborators ?? [];
  const listHref = `/${lang}/lists/${list.public_id}`;
  const { context } = response;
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
      <main className={listDetailPageClass}>
        {user && <RecordView type="list" listId={list.id} />}
        <header className="list-detail-header">
          <h1 className={pageHeadingClass}>{list.name}</h1>
          <ListAuthor owner={owner} lang={lang} ownerId={list.profile_id} />
          <ListOriginLine origin={list.duplicated_from} lang={lang} />
          <ListCollaboratorsLine
            people={collaborators}
            owner={owner ?? null}
            lang={lang}
          />
          {user && list.invitation && (
            <ListInvitationBanner
              listId={list.id}
              invitation={list.invitation}
              lang={lang}
            />
          )}
          {list.description && (
            <RichText
              text={list.description}
              dialect="caption"
              lang={lang}
              className={descriptionClass}
            />
          )}
          <div className="list-detail-meta flex-wrap">
            <span className="list-preview-mode">
              {list.tier_shape === "PYRAMID" ? (
                <>
                  <Pyramid size={13} aria-hidden />
                  {tri(lang, "Pirâmide", "Pyramid", "Pirámide")}
                </>
              ) : (
                <>
                  <LayoutGrid size={13} aria-hidden /> Tierlist
                </>
              )}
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
            {/* The board as one picture, for every reader of the page. A
                pyramid draws its rows with their places. */}
            <TierlistDownload
              listId={list.id}
              name={list.name}
              author={{
                displayName: owner?.display_name ?? null,
                username: owner?.username ?? "",
              }}
              shape={list.tier_shape === "PYRAMID" ? "pyramid" : "rows"}
              lang={lang}
            />
            {/* Duplicar for every reader, the owner included, and the
                report for anybody signed in who cannot edit it, behind one
                "..." (the row had no room for a fourth button on a
                phone). */}
            <ListMoreActions
              listId={list.id}
              name={list.name}
              ownerUsername={owner.username}
              signedIn={Boolean(user)}
              canDuplicate={isOwner || !list.draft}
              canReport={Boolean(user) && !canEdit}
              lang={lang}
            />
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
        {/* The board's placeholder: the editor's frame when the page opens
            to be edited, and, when the header's count (the games on the
            board, not the pool) says there are none, the empty state the
            board will draw in its place, so nothing under it moves. */}
        <Suspense
          fallback={
            isEditing || rankedCount ? (
              <TierlistSkeleton
                shape={list.tier_shape}
                editing={isEditing}
                empty={!rankedCount}
              />
            ) : (
              <TierlistEmpty shape={list.tier_shape} lang={lang} />
            )
          }
        >
          <TierlistBody
            listId={list.id}
            ownerId={list.profile_id}
            isOwner={canEdit}
            isEditing={isEditing}
            ownerName={
              isOwner ? null : owner?.display_name || `@${owner?.username}`
            }
            lang={lang}
          />
        </Suspense>
        <ContentComments
          contentType="list"
          variant="tierlist"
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

  if (list.kind === "BINGO") {
    const t = uiText(lang);
    const likeState = context.like;
    const cardItems = list.items ?? [];
    const author = {
      displayName: owner?.display_name ?? null,
      username: owner?.username ?? "",
    };
    return (
      <main className={listDetailPageClass}>
        {user && <RecordView type="list" listId={list.id} />}
        <header className="list-detail-header">
          <h1 className={pageHeadingClass}>{list.name}</h1>
          <ListAuthor owner={owner} lang={lang} ownerId={list.profile_id} />
          <ListOriginLine origin={list.duplicated_from} lang={lang} />
          <ListCollaboratorsLine
            people={collaborators}
            owner={owner ?? null}
            lang={lang}
          />
          {user && list.invitation && (
            <ListInvitationBanner
              listId={list.id}
              invitation={list.invitation}
              lang={lang}
            />
          )}
          {list.description && (
            <RichText
              text={list.description}
              dialect="caption"
              lang={lang}
              className={descriptionClass}
            />
          )}
          <div className="list-detail-meta flex-wrap">
            <span className="list-preview-mode">
              <Grid3x3 size={13} aria-hidden /> Bingo
            </span>
            <small>
              {cardItems.length}{" "}
              {cardItems.length === 1 ? t.gameLower : t.gamesLower}
            </small>
            {updated}
            {/* As on a tier list: the owner's own folders. */}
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
                `Bingo por @${owner?.username} no uloggd`,
                `Bingo by @${owner?.username} on uloggd`,
                `Bingo de @${owner?.username} en uloggd`,
              )}
              label={t.share}
              copiedLabel={t.linkCopied}
              lang={lang}
            />
            {/* The card as one picture, with this reader's own marks, for
                every reader of the page. */}
            <BingoDownload
              listId={list.id}
              name={list.name}
              author={author}
              lang={lang}
            />
            <ListMoreActions
              listId={list.id}
              name={list.name}
              ownerUsername={owner.username}
              signedIn={Boolean(user)}
              canDuplicate={isOwner || !list.draft}
              canReport={Boolean(user) && !canEdit}
              lang={lang}
            />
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
        {/* As on a tier list: a card without games waits as the empty
            state it will draw, unless it opens to be edited. */}
        <Suspense
          fallback={
            isEditing || cardItems.length ? (
              <BingoSkeleton signedIn={Boolean(user)} editing={isEditing} />
            ) : (
              <BingoEmpty lang={lang} />
            )
          }
        >
          <BingoBody
            list={list}
            items={cardItems}
            coverOwner={
              context.custom_cover_scope === "EVERYONE"
                ? list.profile_id
                : user?.id
            }
            covers={context.covers ?? []}
            viewerMarks={response.viewer_marks ?? []}
            viewerStates={response.viewer_states ?? []}
            canEdit={canEdit}
            isOwner={canArrange}
            editing={isEditing}
            signedIn={Boolean(user)}
            lang={lang}
          />
        </Suspense>
        <ContentComments
          contentType="list"
          variant="bingo"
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
    <main className={listDetailPageClass}>
      {user && <RecordView type="list" listId={list.id} />}
      <header className="list-detail-header">
        <h1 className={pageHeadingClass}>{list.name}</h1>
        <ListAuthor owner={owner} lang={lang} ownerId={list.profile_id} />
        <ListOriginLine origin={list.duplicated_from} lang={lang} />
        <ListCollaboratorsLine
          people={collaborators}
          owner={owner ?? null}
          lang={lang}
        />
        {user && list.invitation && (
          <ListInvitationBanner
            listId={list.id}
            invitation={list.invitation}
            lang={lang}
          />
        )}
        {list.description && (
          <RichText
            text={list.description}
            dialect="caption"
            lang={lang}
            className={descriptionClass}
          />
        )}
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
          {/* As on a tier list: Duplicar for every reader, and the report
              for anybody signed in who cannot edit it. A collection or a
              ranking had no way to be reported from its page at all. */}
          <ListMoreActions
            listId={list.id}
            name={list.name}
            ownerUsername={owner.username}
            signedIn={Boolean(user)}
            canDuplicate={isOwner || !list.draft}
            canReport={Boolean(user) && !canEdit}
            lang={lang}
          />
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
          editing={isEditing}
          ownsList={canArrange}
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
