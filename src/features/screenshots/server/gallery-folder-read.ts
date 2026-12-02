import "server-only";
import type { PoolClient } from "pg";
import type {
  GalleryFolder,
  GalleryFolders,
} from "@/features/screenshots/screenshot-types";

/**
 * Somebody's gallery folders, in their order, as the reader may see them.
 *
 * Read as the reader: the folders' policy answers anybody but the owner only
 * the ones holding a live item they may see, and the counts and covers go
 * through the items' own policy, so a private shot is neither counted nor
 * drawn for a visitor. Covers leave out spoilers and sensitive items, which a
 * folder's card would otherwise show without their veil.
 */
export async function readGalleryFolders(
  client: PoolClient,
  profileId: string,
): Promise<GalleryFolders> {
  const folders = await client.query<GalleryFolder>(
    `select f.id, f.public_id, f.name, f.position, f.created_at,
            coalesce(c.shots, 0) as shots, coalesce(c.clips, 0) as clips,
            coalesce(v.covers, '[]'::jsonb) as covers
       from public.gallery_folders f
       left join lateral (
         select count(*) filter (where s.media_kind = 'image')::int as shots,
                count(*) filter (where s.media_kind = 'video')::int as clips
           from public.screenshots s
          where s.folder_id = f.id and s.deleted_at is null
       ) c on true
       left join lateral (
         select jsonb_agg(jsonb_build_object('image_url', p.image_url,
                                             'thumbnail_url', p.thumbnail_url)) as covers
           from (select s.image_url, s.thumbnail_url
                   from public.screenshots s
                  where s.folder_id = f.id and s.deleted_at is null
                    and not s.contains_spoilers and not s.sensitive
                  order by s.created_at desc, s.id desc
                  limit 4) p
       ) v on true
      where f.profile_id = $1
      order by f.position, f.created_at`,
    [profileId],
  );
  const unfiled = await client.query<{ shots: number; clips: number }>(
    `select count(*) filter (where media_kind = 'image')::int as shots,
            count(*) filter (where media_kind = 'video')::int as clips
       from public.screenshots
      where profile_id = $1 and deleted_at is null and folder_id is null`,
    [profileId],
  );
  return {
    data: folders.rows,
    unfiled: unfiled.rows[0] ?? { shots: 0, clips: 0 },
  };
}
