import "server-only";
import { count, desc, eq, inArray, sql } from "drizzle-orm";
import { ownedDatabase } from "@/server/db/owned-database";
import {
  reports,
  moderationActions,
  profileComments,
  contentComments,
  screenshots as screenshotRows,
  profileModerationState,
} from "@/server/db/schema/domain";
import type { AuthUser } from "@/server/auth/session";
import type { ModerationProfile } from "@/features/moderation/types";
import {
  MODERATION_REPORT_STATE_VALUES,
  MODERATION_PAGE_SIZE,
  MODERATION_AUDIT_PAGE_SIZE,
  clampPage,
  type ModerationStatus,
} from "@/features/moderation/moderation";
import { getMediaUrl } from "@/features/media/media-url";

const reportFields = {
  id: reports.id,
  reporter_id: reports.reporterId,
  target_profile_id: reports.targetProfileId,
  content_type: reports.contentType,
  content_id: reports.contentId,
  reason: reports.reason,
  details: reports.details,
  status: reports.status,
  created_at: reports.createdAt,
  moderator_note: reports.moderatorNote,
  reviewed_at: reports.reviewedAt,
};
const actionFields = {
  id: moderationActions.id,
  moderator_id: moderationActions.moderatorId,
  target_profile_id: moderationActions.targetProfileId,
  action: moderationActions.action,
  reason: moderationActions.reason,
  created_at: moderationActions.createdAt,
  metadata: moderationActions.metadata,
};
export const moderationStateFields = {
  profile_id: profileModerationState.profileId,
  banned_at: profileModerationState.bannedAt,
  banned_until: profileModerationState.bannedUntil,
  reason: profileModerationState.reason,
};

export function readModerationStates(owner: AuthUser, ids: string[]) {
  return ownedDatabase(owner, (db) =>
    db
      .select(moderationStateFields)
      .from(profileModerationState)
      .where(inArray(profileModerationState.profileId, ids)),
  );
}
export function readModerationConsole(
  owner: AuthUser,
  status: ModerationStatus,
  search: string,
  requestedPage: string | string[] | undefined,
  requestedAudit: string | string[] | undefined,
) {
  return ownedDatabase(owner, async (db) => {
    const actorRole = (
      await db.execute<{ role: "USER" | "MODERATOR" | "ADMIN" }>(
        sql`select public.own_account_role() as role`,
      )
    ).rows[0].role;
    if (actorRole !== "MODERATOR" && actorRole !== "ADMIN") return null;
    const grouped = await db
      .select({ status: reports.status, count: count() })
      .from(reports)
      .groupBy(reports.status);
    const statusCounts = Object.fromEntries(
      MODERATION_REPORT_STATE_VALUES.map((status) => [
        status,
        grouped.find((row) => row.status === status)?.count ?? 0,
      ]),
    ) as Record<ModerationStatus, number>;
    statusCounts.ALL = grouped.reduce((sum, row) => sum + row.count, 0);
    const auditTotal = (
      await db.select({ count: count() }).from(moderationActions)
    )[0].count;
    const reportTotal = statusCounts[status] ?? 0;
    const { page, pageCount } = clampPage(
      requestedPage,
      reportTotal,
      MODERATION_PAGE_SIZE,
    );
    const { page: auditPage, pageCount: auditPageCount } = clampPage(
      requestedAudit,
      auditTotal,
      MODERATION_AUDIT_PAGE_SIZE,
    );
    const reportRows = await db
      .select(reportFields)
      .from(reports)
      .where(status === "ALL" ? undefined : eq(reports.status, status))
      .orderBy(desc(reports.createdAt))
      .offset((page - 1) * MODERATION_PAGE_SIZE)
      .limit(MODERATION_PAGE_SIZE);
    const actions = await db
      .select(actionFields)
      .from(moderationActions)
      .orderBy(desc(moderationActions.createdAt))
      .offset((auditPage - 1) * MODERATION_AUDIT_PAGE_SIZE)
      .limit(MODERATION_AUDIT_PAGE_SIZE);
    // JSON conversion belongs to PostgreSQL here so RPC timestamps use the same
    // string contract as the rest of the console, rather than pg Date objects.
    const accounts =
      search.length < 2
        ? []
        : (
            await db.execute<{ value: ModerationProfile }>(
              sql`select to_jsonb(account) as value from public.moderation_search_accounts(${search}) account`,
            )
          ).rows.map((row) => row.value);
    const profileIds = [
      ...new Set(
        [
          ...reportRows.flatMap((row) => [
            row.reporter_id,
            row.target_profile_id,
          ]),
          ...accounts.map((row) => row.id),
          ...actions.flatMap((row) => [
            row.moderator_id,
            row.target_profile_id,
          ]),
        ].filter((id): id is string => !!id),
      ),
    ];
    const profiles = profileIds.length
      ? (
          await db.execute<{ value: ModerationProfile }>(
            sql`select to_jsonb(profile) as value from public.moderation_profiles(${sql.param(profileIds)}::uuid[]) profile`,
          )
        ).rows.map((row) => row.value)
      : [];
    const idsFor = (type: string) =>
      reportRows
        .filter((row) => row.content_type === type && row.content_id)
        .map((row) => row.content_id!);
    const commentIds = idsFor("PROFILE_COMMENT"),
      contentIds = idsFor("CONTENT_COMMENT"),
      screenshotIds = idsFor("SCREENSHOT");
    const comments = commentIds.length
      ? await db
          .select({
            id: profileComments.id,
            body: profileComments.body,
            deleted_at: profileComments.deletedAt,
          })
          .from(profileComments)
          .where(inArray(profileComments.id, commentIds))
      : [];
    const content = contentIds.length
      ? await db
          .select({
            id: contentComments.id,
            body: contentComments.body,
            deleted_at: contentComments.deletedAt,
          })
          .from(contentComments)
          .where(inArray(contentComments.id, contentIds))
      : [];
    const pictures = screenshotIds.length
      ? await db
          .select({
            id: screenshotRows.id,
            publicId: screenshotRows.publicId,
            description: screenshotRows.description,
            igdbId: screenshotRows.igdbId,
            gameSlug: screenshotRows.gameSlug,
            width: screenshotRows.width,
            height: screenshotRows.height,
            containsSpoilers: screenshotRows.containsSpoilers,
            deletedAt: screenshotRows.deletedAt,
            image: screenshotRows.imageUrl,
          })
          .from(screenshotRows)
          .where(inArray(screenshotRows.id, screenshotIds))
      : [];
    const bans = profileIds.length
      ? await db
          .select(moderationStateFields)
          .from(profileModerationState)
          .where(inArray(profileModerationState.profileId, profileIds))
      : [];
    return {
      actorRole,
      status,
      search,
      reports: reportRows,
      statusCounts,
      accounts,
      profiles,
      comments: [...comments, ...content],
      screenshots: pictures.map(({ image, ...row }) => ({
        ...row,
        imageUrl: getMediaUrl(image),
      })),
      bans,
      actions,
      page,
      pageCount,
      reportTotal,
      auditPage,
      auditPageCount,
      auditTotal,
    };
  });
}
