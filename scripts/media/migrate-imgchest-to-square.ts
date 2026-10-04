import { postgresConnection } from "../../src/server/db/postgres-tls.js";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { Client } from "pg";
import { downloadUserMedia } from "@/server/media/media-download";
import { processUserImage } from "@/server/media/user-image";
import {
  uploadImage,
  verifyStoredImage,
} from "@/integrations/square/square-blob";
import { rollbackMedia } from "@/server/media/media-cleanup";
import {
  groupLegacyMedia,
  migrateMediaGroup,
  type LegacyMediaReference,
} from "@/server/media/media-migration";

async function main() {
  const args = process.argv.slice(2);
  const option = (name: string) => args[args.indexOf(name) + 1];
  const dryRun = args.includes("--dry-run");
  const limit = args.includes("--limit") ? Number(option("--limit")) : Infinity;
  const kind = args.includes("--type") ? option("--type") : null;
  if (
    !(limit > 0) ||
    (kind && !["avatar", "banner", "screenshot", "journal"].includes(kind))
  )
    throw new Error("invalid migration options");
  if (!process.env.DIRECT_URL && !process.env.DATABASE_URL)
    throw new Error("DIRECT_URL is required");
  const db = new Client({
    ...postgresConnection(process.env, "DIRECT_URL"),
    connectionTimeoutMillis: 10_000,
  });
  await db.connect();
  try {
    let owner: string | null = null;
    if (args.includes("--user")) {
      const {
        rows: [data],
      } = await db.query<{ id: string }>(
        "select id from public.profiles where username=$1",
        [option("--user").replace(/^@/, "")],
      );
      if (!data) throw new Error("migration user not found");
      owner = data.id;
    }
    const references: LegacyMediaReference[] = [];
    for (const table of [
      "profiles",
      "profile_image_history",
      "screenshots",
      "diary_entry_images",
    ] as const) {
      const columns =
        table === "profiles"
          ? "id,avatar_url,banner_url"
          : table === "profile_image_history"
            ? "id,profile_id,kind,image_url"
            : "id,profile_id,image_url";
      let cursor: string | null = null;
      for (;;) {
        const data: Record<string, string>[] = (
          await db.query<Record<string, string>>(
            `select ${columns} from public.${table} where ($1::uuid is null or ${table === "profiles" ? "id" : "profile_id"}=$1::uuid) and ($2::uuid is null or id>$2::uuid) order by id limit 100`,
            [owner, cursor],
          )
        ).rows;
        for (const row of data ?? []) {
          const r = row as unknown as Record<string, string>;
          const kinds =
            table === "profiles"
              ? ["avatar", "banner"]
              : [
                  table === "profile_image_history"
                    ? r.kind.toLowerCase()
                    : table === "screenshots"
                      ? "screenshot"
                      : "journal",
                ];
          for (const type of kinds) {
            const column = table === "profiles" ? `${type}_url` : "image_url";
            if ((!kind || kind === type) && r[column])
              references.push({
                table,
                column,
                id: r.id,
                owner: table === "profiles" ? r.id : r.profile_id,
                kind: type as LegacyMediaReference["kind"],
                value: r[column],
              });
          }
        }
        if ((data?.length ?? 0) < 100) break;
        cursor = data[data.length - 1].id;
      }
    }
    const groups = groupLegacyMedia(references).slice(0, limit);
    let failures = 0;
    for (const refs of groups) {
      const first = refs[0];
      try {
        const result = await migrateMediaGroup(refs, {
          dryRun,
          find: async () => {
            const {
              rows: [data],
            } = await db.query<{ storage_key: string }>(
              "select storage_key from public.media_migrations where profile_id=$1 and kind=$2 and legacy_url=$3",
              [first.owner, first.kind, first.value],
            );
            return data?.storage_key ?? null;
          },
          upload: async () =>
            (
              await uploadImage(
                await processUserImage(
                  await downloadUserMedia(first.value),
                  first.kind,
                ),
                first.owner,
                first.kind,
              )
            ).key,
          verify: async (key) => {
            await verifyStoredImage(key);
          },
          rollback: (key) => rollbackMedia(key, first.owner),
          remember: async (key) => {
            await db.query(
              "insert into public.media_migrations(profile_id,kind,legacy_url,storage_key) values($1,$2,$3,$4)",
              [first.owner, first.kind, first.value, key],
            );
          },
          update: async (ref, key) => {
            const validColumns: Record<string, string[]> = {
              profiles: ["avatar_url", "banner_url"],
              profile_image_history: ["image_url"],
              screenshots: ["image_url"],
              diary_entry_images: ["image_url"],
            };
            if (!validColumns[ref.table]?.includes(ref.column))
              throw new Error("Invalid migration target");
            await db.query(
              `update public.${ref.table} set ${ref.column}=$1${ref.table === "profiles" ? "" : ",remote_id=null"} where id=$2 and ${ref.column}=$3`,
              [key, ref.id, ref.value],
            );
          },
        });
        console.info("media.migration.success", {
          type: first.kind,
          profileId: first.owner,
          dryRun,
          ...result,
        });
      } catch (error) {
        failures++;
        console.error("media.migration.failed", {
          type: first.kind,
          profileId: first.owner,
          message: error instanceof Error ? error.message : "unknown",
        });
      }
    }
    console.info("media.migration.summary", {
      dryRun,
      groups: groups.length,
      failures,
    });
    if (failures) process.exitCode = 1;
  } finally {
    await db.end();
  }
}
void main().catch(() => {
  console.error("media.migration.failed", {
    message: "migration could not start",
  });
  process.exitCode = 1;
});
