import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
const failures = [];
async function scan(root) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) {
      await scan(file);
      continue;
    }
    if (!/\.(?:ts|tsx|js|mjs|json)$/.test(file)) continue;
    const source = await readFile(file, "utf8");
    if (
      /@supabase\/|integrations\/supabase|process\.env\.(?:NEXT_PUBLIC_SUPABASE|SUPABASE_)|auth\.(?:uid|jwt)\(|request\.jwt\.claims|net\.http_post|private\.igdb_catalog_cache/.test(
        source,
      )
    )
      failures.push(file);
  }
}
await scan("src");
for (const file of [
  "package.json",
  "package-lock.json",
  ".env.example",
  ".github/workflows/deploy.yml",
  ".github/workflows/checks.yml",
]) {
  if (
    /@supabase\/|NEXT_PUBLIC_SUPABASE|SUPABASE_SECRET_KEY/.test(
      await readFile(file, "utf8"),
    )
  )
    failures.push(file);
}
for (const entry of await readdir("db/baseline")) {
  if (!entry.endsWith(".sql")) continue;
  const file = path.join("db/baseline", entry);
  if (
    /\bauth\.(uid|jwt|users|sessions|identities)|request\.jwt|net\.http|private\.igdb_catalog_cache|private\.push_config/.test(
      await readFile(file, "utf8"),
    )
  )
    failures.push(file);
}
if (failures.length) {
  console.error("Provider independence failed:", failures.join("\n"));
  process.exitCode = 1;
} else
  console.log(
    "Runtime, dependency tree, CI environment and portable baseline are independent of Supabase SDK/Auth/JWT/HTTP/cache.",
  );
