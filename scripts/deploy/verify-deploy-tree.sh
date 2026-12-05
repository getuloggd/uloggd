#!/usr/bin/env bash
# The deploy tree's checks, before anything is uploaded: no environment file,
# every file the launcher and the runtime need, Linux binaries only, and the
# standalone verifiers. The same list as the "Verify the deploy tree" step of
# .github/workflows/deploy.yml, kept here for scripts/local/deploy.ps1; when
# one changes, change the other.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "${root}"

if find square-deploy -name '.env*' -type f | grep -q .; then
  echo 'verify-deploy-tree: deploy tree contains an environment file' >&2
  exit 1
fi
required='
squarecloud.app
server.js
src/server/runtime/server-memory.js
src/server/runtime/worker-guard.js
src/server/runtime/internal-origin.js
src/server/runtime/push-worker.js
src/server/runtime/catalog-worker.js
src/server/db/postgres-tls.js
src/integrations/igdb/igdb-gate.js
src/integrations/igdb/igdb-client.js
.next/standalone/server.js
.next/standalone/src/server/runtime/catalog-sync.mjs
.next/standalone/src/server/runtime/verify-runtime.mjs
.next/standalone/src/server/cache/next-handler.js
.next/standalone/src/server/seo/fonts/Inter-Regular.ttf
.next/standalone/src/server/seo/fonts/Inter-SemiBold.ttf
.next/standalone/src/server/seo/fonts/Inter-Bold.ttf
.next/standalone/src/server/seo/fonts/Inter-ExtraBold.ttf
.next/standalone/src/server/seo/fonts/Inter-OFL.txt
.next/standalone/node_modules/redis/dist/index.js
.next/standalone/node_modules/@redis/client/dist/index.js
.next/standalone/node_modules/@aws-sdk/client-s3/dist-cjs/index.js
.next/standalone/node_modules/pg/lib/index.js
.next/standalone/node_modules/bcrypt/bcrypt.js
.next/standalone/node_modules/bcrypt/prebuilds/linux-x64/bcrypt.glibc.node
.next/standalone/node_modules/@node-rs/argon2/index.js
.next/standalone/node_modules/@node-rs/argon2-linux-x64-gnu/argon2.linux-x64-gnu.node
.next/standalone/node_modules/@smithy/core/dist-cjs/index.js
.next/standalone/.next/static
.next/standalone/public
.next/standalone/public/.well-known/microsoft-identity-association.json
.next/standalone/node_modules/@img/sharp-linux-x64/lib
.next/standalone/qirvox/node/index.js
.next/standalone/qirvox/node/qirvox.linux-x64-gnu.node
.next/standalone/media-native/node/index.js
.next/standalone/media-native/node/package.json
.next/standalone/media-native/node/uloggd-media.linux-x64-gnu.node
.next/standalone/media-native/node/notices/libvpx-LICENSE
.next/standalone/media-native/node/notices/libvpx-PATENTS
.next/standalone/media-native/node/notices/openh264-LICENSE
'
for entry in $required; do
  if [ ! -e "square-deploy/${entry}" ]; then
    echo "verify-deploy-tree: deploy tree is missing ${entry}" >&2
    exit 1
  fi
done
img=square-deploy/.next/standalone/node_modules/@img
if ls "$img" 2>/dev/null | grep -qE 'win32|darwin'; then
  echo 'verify-deploy-tree: deploy tree carries a non-linux sharp binary' >&2
  exit 1
fi
if ! head -c 4 "$img"/sharp-linux-x64/lib/*.node | od -An -tx1 | grep -q '7f 45 4c 46'; then
  echo 'verify-deploy-tree: the packaged sharp binary is not an ELF object' >&2
  exit 1
fi
if ! head -c 4 square-deploy/.next/standalone/qirvox/node/qirvox.linux-x64-gnu.node | od -An -tx1 | grep -q '7f 45 4c 46'; then
  echo 'verify-deploy-tree: the packaged Qirvox module is not an ELF object' >&2
  exit 1
fi
node scripts/deploy/check-linux-addon.mjs square-deploy/.next/standalone/media-native/node/uloggd-media.linux-x64-gnu.node --max-glibc 2.30
# A path recorded with Windows separators is a file name with backslashes on
# Linux: the cache handler built that way took every request down.
node -e '
  const fs = require("node:fs");
  const backslash = String.fromCharCode(92);
  for (const file of process.argv.slice(1)) {
    const handlers = fs.readFileSync(file, "utf8").match(/"cacheHandler":"[^"]*"/g) ?? [];
    if (handlers.some((value) => value.includes(backslash))) {
      console.error("verify-deploy-tree: " + file + " records the cache handler with a backslash");
      process.exit(1);
    }
  }
' square-deploy/.next/standalone/server.js square-deploy/.next/standalone/.next/required-server-files.json
du -sh square-deploy
node scripts/deploy/verify-standalone-media.mjs square-deploy/.next/standalone
node scripts/deploy/verify-standalone-auth.mjs square-deploy/.next/standalone
node scripts/deploy/verify-standalone-runtime.mjs square-deploy/.next/standalone
node scripts/deploy/turbopack-externals.mjs check square-deploy/.next/standalone
echo "verify-deploy-tree: ok"
