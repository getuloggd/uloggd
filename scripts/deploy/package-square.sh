#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
out="${root}/square-deploy"

cd "${root}"

# Turbopack, the default bundler, as everywhere else. It imports each server
# external (pg, redis, sharp, the S3 client...) as `pg-<hash>`, resolved
# through a link it writes at .next/node_modules/pg-<hash>, and the standalone
# output keeps that link pointing at this machine's node_modules. A deploy
# carried the name without its link once, and every request that opened the
# pool died with ERR_MODULE_NOT_FOUND. So the compiled server gets each
# package's own name back, which the standalone node_modules answers, and the
# links go (scripts/deploy/turbopack-externals.mjs); the finished tree is
# checked below before anything can ship it.
npm run build
# The rich text editors' load budget (docs/architecture/rich-text.md): no
# route's first load may hold TipTap, ProseMirror, lowlight, highlight.js or
# emoji-mart. Here because this is the build that ships; deploy:local runs
# ci.ps1 without its build.
node scripts/maintenance/check-editor-first-load.mjs

if [ ! -d "${root}/.next/standalone" ]; then
  echo "package-square: .next/standalone is missing; is output: \"standalone\" set in next.config.ts?" >&2
  exit 1
fi

# Before the copy below: Git Bash's cp turns a link into a copy of the whole
# package it points at (142 MiB for @tensorflow/tfjs), Linux's cp keeps it as
# a link, and neither is what the server needs.
node scripts/deploy/turbopack-externals.mjs rename "${root}/.next/standalone"

rm -rf "${out}"
mkdir -p "${out}/.next"

cp -R "${root}/.next/standalone" "${out}/.next/standalone"
# Runtime secrets come from the host environment. Local Next builds can trace
# .env files into standalone output; never include them in a deploy archive.
for env_file in "${out}/.next/standalone"/.env*; do
  if [ -f "${env_file}" ]; then rm -f -- "${env_file}"; fi
done
cp -R "${root}/.next/static" "${out}/.next/standalone/.next/static"

# The standalone output already has a public directory, so copying the
# folder itself would land it inside as public/public (served at /public/...)
# and leave the dot folders out of the root: /.well-known/ answered 404 in
# production. Copy what public holds, dot entries included, into it instead.
if [ -d "${root}/public" ]; then
  mkdir -p "${out}/.next/standalone/public"
  cp -R "${root}/public/." "${out}/.next/standalone/public/"
fi

cp "${root}/server.js" "${out}/server.js"
# The launcher requires every one of these. Leaving one behind would not fail
# here; it would fail on Square Cloud, on boot, with every worker down.
mkdir -p "${out}/src/server/runtime" "${out}/src/integrations/igdb" "${out}/.next/standalone/src/server/cache"
cp "${root}/src/server/runtime/server-memory.js" "${out}/src/server/runtime/server-memory.js"
cp "${root}/src/server/runtime/worker-guard.js" "${out}/src/server/runtime/worker-guard.js"
cp "${root}/src/server/runtime/internal-origin.js" "${out}/src/server/runtime/internal-origin.js"
cp "${root}/src/server/runtime/push-worker.js" "${out}/src/server/runtime/push-worker.js"
cp "${root}/src/server/runtime/catalog-worker.js" "${out}/src/server/runtime/catalog-worker.js"
node scripts/deploy/build-catalog-runner.mjs
mkdir -p "${out}/src/server/db"
cp "${root}/src/server/db/postgres-tls.js" "${out}/src/server/db/postgres-tls.js"
cp "${root}/src/integrations/igdb/igdb-gate.js" "${out}/src/integrations/igdb/igdb-gate.js"
cp "${root}/src/integrations/igdb/igdb-client.js" "${out}/src/integrations/igdb/igdb-client.js"
# Beside the standalone server, where Next's own tracing puts it and where the
# recorded path below points.
cp "${root}/src/server/cache/next-handler.js" "${out}/.next/standalone/src/server/cache/next-handler.js"

# Next records the handler's path relative to the build directory, in the
# separators of whatever built it. Built on Windows, that is `..\src/server/cache/next-handler.js`,
# which on Linux is not a path at all: it is one filename with a backslash in
# it, and the server dies at boot saying it cannot find the module. The value
# is rewritten here rather than in the config, because the config's own value
# is the one Next normalises.
node -e '
  const fs = require("node:fs");
  const file = process.argv[1];
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!config.config.cacheHandler) {
    console.error("package-square: the build recorded no cache handler");
    process.exit(1);
  }
  config.config.cacheHandler = "../src/server/cache/next-handler.js";
  fs.writeFileSync(file, JSON.stringify(config));
' "${out}/.next/standalone/.next/required-server-files.json"

# The same config is inlined into the standalone server.js, and that copy is
# the one the server boots with. Built on Windows it carried
# "..\\src\\server\\cache\\next-handler.js", and every request on Linux died
# with ERR_INVALID_MODULE_SPECIFIER. Rewritten the same way, and refused if
# any cache handler path with a backslash is left anywhere it is recorded.
node -e '
  const fs = require("node:fs");
  const file = process.argv[1];
  const source = fs.readFileSync(file, "utf8");
  const pattern = /"cacheHandler":"[^"]*"/g;
  const found = source.match(pattern) ?? [];
  if (!found.length) {
    console.error("package-square: server.js records no cache handler");
    process.exit(1);
  }
  fs.writeFileSync(
    file,
    source.replace(pattern, "\"cacheHandler\":\"../src/server/cache/next-handler.js\""),
  );
' "${out}/.next/standalone/server.js"
node -e '
  const fs = require("node:fs");
  const backslash = String.fromCharCode(92);
  for (const file of process.argv.slice(1)) {
    const handlers = fs.readFileSync(file, "utf8").match(/"cacheHandler":"[^"]*"/g) ?? [];
    if (handlers.some((value) => value.includes(backslash))) {
      console.error("package-square: " + file + " still records the cache handler with a backslash");
      process.exit(1);
    }
  }
' "${out}/.next/standalone/server.js" "${out}/.next/standalone/.next/required-server-files.json"

if [ ! -f "${out}/.next/standalone/src/server/cache/next-handler.js" ]; then
  echo "package-square: the cache handler is missing from the deploy" >&2
  exit 1
fi
cp "${root}/squarecloud.app" "${out}/squarecloud.app"

img_dir="${out}/.next/standalone/node_modules/@img"
if [ -d "${img_dir}" ]; then
  tmp="$(mktemp -d)"
  for target in ${SQUARE_SHARP_TARGETS:-sharp-linux-x64 sharp-libvips-linux-x64}; do
    version="$(node -p "const p=require('./node_modules/sharp/package.json'); p.optionalDependencies['@img/${target}'] || p.version")"
    rm -f "${tmp}"/*.tgz
    if ! (cd "${tmp}" && npm pack "@img/${target}@${version}" >/dev/null 2>&1); then
      echo "package-square: could not fetch @img/${target}@${version}" >&2
      exit 1
    fi
    tarball="$(ls "${tmp}"/*.tgz | head -1)"
    rm -rf "${img_dir:?}/${target}"
    mkdir -p "${img_dir}/${target}"
    tar -xzf "${tarball}" -C "${img_dir}/${target}" --strip-components=1
  done
  rm -rf "${tmp}"
  for stale in "${img_dir}"/*; do
    name="$(basename "${stale}")"
    case " colour ${SQUARE_SHARP_TARGETS:-sharp-linux-x64 sharp-libvips-linux-x64} " in
      *" ${name} "*) ;;
      *) rm -rf "${stale}" ;;
    esac
  done
  echo "package-square: linux sharp binaries installed"
fi

# Windows tracing sees the Windows companion, so add the target Linux binding.
argon_dir="${out}/.next/standalone/node_modules/@node-rs/argon2-linux-x64-gnu"
argon_version="$(node -p 'require("./node_modules/@node-rs/argon2/package.json").optionalDependencies["@node-rs/argon2-linux-x64-gnu"]')"
argon_tmp="$(mktemp -d)"
(cd "${argon_tmp}" && npm pack "@node-rs/argon2-linux-x64-gnu@${argon_version}" >/dev/null)
mkdir -p "${argon_dir}"
tar -xzf "$(ls "${argon_tmp}"/*.tgz | head -1)" -C "${argon_dir}" --strip-components=1
rm -rf "${argon_tmp}"
# The search engine's Node-API module, built for Linux by the deploy workflow
# (napi build in qirvox/node). The app loads it from qirvox/node relative to
# the standalone server's directory; without it search falls back to
# PostgreSQL, but a deploy that meant to ship it should not quietly not.
qirvox_dir="${out}/.next/standalone/qirvox/node"
if [ ! -f "${root}/qirvox/node/qirvox.linux-x64-gnu.node" ]; then
  echo "package-square: qirvox/node/qirvox.linux-x64-gnu.node is missing; build it with npm run build in qirvox/node on Linux" >&2
  exit 1
fi
mkdir -p "${qirvox_dir}"
cp "${root}/qirvox/node/index.js" "${root}/qirvox/node/package.json" "${root}/qirvox/node/qirvox.linux-x64-gnu.node" "${qirvox_dir}/"
# uloggd-media's Node-API module (clip validation, remuxing and keyframe
# decoding), linked by zig: npm run media:native:build -- --linux, which the
# deploy workflow and deploy:local (ci.ps1 -Linux) run. The app loads it from
# media-native/node beside the standalone server, as it loads Qirvox. Without
# it every clip upload fails while the rest of the site works, so a deploy
# without it stops here.
media_dir="${out}/.next/standalone/media-native/node"
if [ ! -f "${root}/media-native/node/uloggd-media.linux-x64-gnu.node" ]; then
  echo "package-square: media-native/node/uloggd-media.linux-x64-gnu.node is missing; build it with npm run media:native:build -- --linux" >&2
  exit 1
fi
mkdir -p "${media_dir}"
cp "${root}/media-native/node/index.js" "${root}/media-native/node/package.json" "${root}/media-native/node/uloggd-media.linux-x64-gnu.node" "${media_dir}/"
# The decoders compiled into the module are distributed in it, and their
# licences ask for their notices to go along: libvpx's licence and patent
# grant, openh264's licence (docs/operations/local-ci-and-deploy.md).
mkdir -p "${media_dir}/notices"
cp "${root}/media-native/vpx-sys/libvpx/LICENSE" "${media_dir}/notices/libvpx-LICENSE"
cp "${root}/media-native/vpx-sys/libvpx/PATENTS" "${media_dir}/notices/libvpx-PATENTS"
cp "${root}/media-native/core/openh264-LICENSE" "${media_dir}/notices/openh264-LICENSE"

# What this artifact is, read by /api/health/replica and the logs so replicas
# running different builds can be told apart. Written once here: every
# replica of one deploy receives this same file.
node -e '
  const fs = require("node:fs");
  const { execSync } = require("node:child_process");
  const commit = process.env.GITHUB_SHA || execSync("git rev-parse HEAD").toString().trim();
  const qirvox = /^version\s*=\s*"([^"]+)"/m.exec(fs.readFileSync("qirvox/core/Cargo.toml", "utf8"))?.[1] ?? null;
  fs.writeFileSync(process.argv[1], JSON.stringify({
    commit,
    builtAt: new Date().toISOString(),
    version: require("./package.json").version,
    qirvox,
  }));
' "${out}/.next/standalone/build-info.json"

# Source maps are optional debugging metadata and exceed the upload size budget
# when complete modules are included for independent runtime jobs.
find "${out}" -type f -name '*.map' -delete
# So are the trace lists: `next build` reads them to assemble the standalone
# tree, and nothing reads them after. Turbopack's come to 17 MiB of the
# archive, which with them no longer fits the 100 MiB the API accepts.
find "${out}/.next/standalone/.next" -type f -name '*.nft.json' -delete
# npm's command shims: links on Linux (sharp's nested semver brought one,
# which the check below refused on the runner), .cmd files on Windows. The
# server runs none of them.
find "${out}" -type d -path '*/node_modules/.bin' -prune -exec rm -rf {} +

# No link anywhere in the tree (an archive drops a link, or keeps a path that
# exists only on the builder), no hashed name the server cannot resolve, and
# every external package the server names resolves inside the tree. Refusing
# here costs a build; not refusing cost a production outage.
node scripts/deploy/turbopack-externals.mjs check "${out}/.next/standalone"

echo "package-square: deploy tree ready at ${out}"
