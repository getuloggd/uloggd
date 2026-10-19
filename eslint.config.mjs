import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "square-deploy/**",
    // Written by fumadocs-mdx during the build, not by anybody here.
    ".source/**",
    // Playwright replaces these directories while a browser suite runs.
    "test-results/**",
    ".migration-artifacts/**",
    "playwright-report/**",
    // Written by napi-rs on every build of the Qirvox module.
    "qirvox/node/index.d.ts",
    "qirvox/node/node_modules/**",
    // The Rust build of uloggd-media.
    "media-native/target/**",
    // The SDK's build output, and the developers' starter project, which
    // depends on the published package and has its own toolchain.
    "packages/arcade-sdk/dist/**",
    "packages/arcade-sdk/template/**",
  ]),
  {
    // The launcher and its modules run under plain Node before
    // any bundler is involved, so they are CommonJS on purpose.
    files: [
      "server.js",
      "src/server/runtime/server-memory.js",
      "src/server/runtime/worker-guard.js",
      "src/integrations/igdb/igdb-client.js",
      "tests/unit/fixtures/*.cjs",
      "scripts/catalog/catalog-runtime.cjs",
      // A Node-API module loads only through require().
      "qirvox/node/index.js",
      "media-native/node/index.js",
    ],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    files: ["src/components/ui/**/*.{ts,tsx}", "src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/features/**",
                "@/server/**",
                "@/integrations/**",
                "@/app/**",
              ],
              message:
                "Shared code and UI primitives cannot depend on product domains, server code or providers.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/integrations/**/*.{ts,tsx,js}", "src/server/**/*.{ts,tsx,js}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/features/**/components/**",
                "@/components/**",
                "@/app/**",
              ],
              message:
                "Server infrastructure and providers must not depend on page or feature UI.",
            },
          ],
        },
      ],
    },
  },
]);

export default eslintConfig;
