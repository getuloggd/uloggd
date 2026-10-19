import { mock } from "node:test";
import { DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import type { BlobTransport } from "@/integrations/square/blob-storage-core";

/**
 * Runs the real `uploadImage` and `uploadClip` (square-blob.ts) against a
 * Blob that refuses what each scenario says and a database that only
 * records what it is asked, and prints, per scenario, the error, the keys
 * put and deleted, the statements and the orphans logged. Run in a child
 * process by `tests/unit/integrations/square/square-blob-queue.test.mts`:
 * the pool's mock has to be in place before square-blob is imported, and
 * its `server-only` marker needs the react-server condition.
 */

const OWNER = "11111111-1111-4111-8111-111111111111";

type Call = { sql: string; values: unknown[] };
let calls: Call[] = [];
let queueDown = false;
mock.module("@/server/db/pool", {
  namedExports: {
    apiPool: () => ({
      query: async (sql: string, values: unknown[]) => {
        calls.push({ sql, values });
        if (queueDown) throw new Error("database unavailable");
        return { rows: [], rowCount: 1 };
      },
    }),
  },
});

const orphans: string[] = [];
const error = console.error;
console.error = (event: unknown, detail?: { key?: string }) => {
  if (event === "media.upload.orphan" && detail?.key) orphans.push(detail.key);
};
// The upload's progress lines would land on stdout before the answer.
console.info = () => {};

const { uploadClip, uploadImage } =
  await import("@/integrations/square/square-blob");

function blob(refuse: { put?: (key: string) => boolean; deletes?: boolean }) {
  const puts: string[] = [];
  const deletes: string[] = [];
  const transport = {
    send: async (command: unknown) => {
      if (command instanceof PutObjectCommand) {
        const key = String(command.input.Key);
        puts.push(key);
        if (refuse.put?.(key)) throw new Error("timeout");
      } else if (command instanceof DeleteObjectCommand) {
        deletes.push(String(command.input.Key));
        if (refuse.deletes) throw new Error("blob unavailable");
      }
      return {};
    },
  } as unknown as BlobTransport;
  return { puts, deletes, transport };
}

const picture = {
  buffer: Buffer.from("picture"),
  extension: "avif" as const,
  contentType: "image/avif" as const,
  optimizedBytes: 7,
};
const clip = {
  video: {
    buffer: Buffer.from("video"),
    extension: "webm" as const,
    contentType: "video/webm" as const,
    optimizedBytes: 5,
  },
  poster: {
    buffer: Buffer.from("poster"),
    extension: "avif" as const,
    contentType: "image/avif" as const,
    optimizedBytes: 6,
  },
  thumbnail: {
    buffer: Buffer.from("thumb"),
    extension: "webp" as const,
    contentType: "image/webp" as const,
    optimizedBytes: 5,
  },
};
const poster = (key: string) => key.endsWith(".avif");
const always = () => true;

const scenarios: Record<
  string,
  {
    refuse: Parameters<typeof blob>[0];
    queueDown?: boolean;
    run: (transport: ReturnType<typeof blob>["transport"]) => Promise<unknown>;
  }
> = {
  clipStored: { refuse: {}, run: (t) => uploadClip(clip, OWNER, t) },
  clipRolledBack: {
    refuse: { put: poster },
    run: (t) => uploadClip(clip, OWNER, t),
  },
  clipDeletesFail: {
    refuse: { put: poster, deletes: true },
    run: (t) => uploadClip(clip, OWNER, t),
  },
  clipQueueDown: {
    refuse: { put: poster, deletes: true },
    queueDown: true,
    run: (t) => uploadClip(clip, OWNER, t),
  },
  pictureStored: {
    refuse: {},
    run: (t) => uploadImage(picture, OWNER, "screenshot", t),
  },
  pictureDeleteFails: {
    refuse: { put: always, deletes: true },
    run: (t) => uploadImage(picture, OWNER, "screenshot", t),
  },
};

const answers: Record<string, unknown> = {};
for (const [name, scenario] of Object.entries(scenarios)) {
  calls = [];
  orphans.length = 0;
  queueDown = scenario.queueDown ?? false;
  const { puts, deletes, transport } = blob(scenario.refuse);
  let failed: string | null = null;
  try {
    await scenario.run(transport);
  } catch (reason) {
    failed = String(reason);
  }
  answers[name] = {
    error: failed,
    puts,
    deletes,
    calls,
    orphans: [...orphans],
  };
}
console.error = error;
console.log(JSON.stringify({ owner: OWNER, answers }));
