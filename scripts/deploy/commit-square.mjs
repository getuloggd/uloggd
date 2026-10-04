import { openAsBlob } from "node:fs";
import { stat } from "node:fs/promises";

const app = process.env.SQUARE_APPLICATION_ID;
const token = process.env.SQUARE_TOKEN;
const archive = process.argv[2];
if (!app || !token || !archive)
  throw new Error("Square application, token and archive are required");
if ((await stat(archive)).size >= 100 * 1024 * 1024)
  throw new Error("Square deploy archive exceeds the 100 MiB API limit");

async function request(action, body, timeout) {
  const response = await fetch(
    `https://api.squarecloud.app/v2/apps/${encodeURIComponent(app)}/${action}`,
    {
      method: "POST",
      redirect: "error",
      headers: { Authorization: token },
      body,
      signal: AbortSignal.timeout(timeout),
    },
  );
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.status !== "success")
    throw new Error(`Square ${action} failed (HTTP ${response.status})`);
  console.info(`Square ${action} accepted`);
}

const form = new FormData();
form.set(
  "file",
  await openAsBlob(archive, { type: "application/octet-stream" }),
  "uloggd-standalone.zip",
);
// Large uploads can outlast the CLI's request timeout. Require an explicit API
// acknowledgement; a zero CLI exit code alone is not proof of acceptance.
await request("commit", form, 300_000);
await request("restart", undefined, 180_000);
