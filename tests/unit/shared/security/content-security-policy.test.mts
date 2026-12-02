import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  OPENER_POLICY,
  SITE_DOCUMENT_SOURCE,
  SITE_FRAME_SOURCES,
  siteContentSecurityPolicy,
  sitePermissionsPolicy,
} from "@/shared/security/content-security-policy";

/** The one builder of the site's security headers. */
const MEDIA = "https://media.uloggd.com";

function directives(policy: string) {
  return policy.split(";").map((part) => part.trim().split(/\s+/));
}
function only(policy: string, name: string) {
  const found = directives(policy).filter(([directive]) => directive === name);
  assert.equal(found.length, 1, `${name} appears ${found.length} times`);
  return found[0].slice(1);
}

test("the site policy is today's, with the frames the site already draws added", () => {
  const before = `base-uri 'self'; object-src 'none'; frame-ancestors 'self'; connect-src 'self' blob: https://challenges.cloudflare.com https://cdn.jsdelivr.net ${MEDIA} https://blob.squarecloud.dev https://images.igdb.com https://cloudflareinsights.com https://api.klipy.com`;
  assert.equal(
    siteContentSecurityPolicy(MEDIA),
    `${before}; frame-src https://www.spawnd.gg https://www.youtube-nocookie.com https://challenges.cloudflare.com`,
  );
  assert.deepEqual(only(siteContentSecurityPolicy(MEDIA), "frame-src"), [
    ...SITE_FRAME_SOURCES,
  ]);
});

test("comment GIFs reach KLIPY's API and load its media, and nothing wider", () => {
  // The picker calls KLIPY from the browser (KLIPY's rules forbid a proxy);
  // the GIF itself is a webp, an mp4 and a jpg poster from static,
  // static1 or static2.klipy.com in plain <img> and <video>, which only an
  // img-src or media-src could refuse. Neither exists, so the API is the
  // one origin to name, exactly, with no wildcard host.
  const policy = siteContentSecurityPolicy(MEDIA);
  const connect = only(policy, "connect-src");
  assert.ok(connect.includes("https://api.klipy.com"));
  assert.deepEqual(
    connect.filter((source) => /klipy/.test(source)),
    ["https://api.klipy.com"],
  );
  assert.ok(!connect.some((source) => source.includes("*")));
  for (const directive of ["default-src", "img-src", "media-src"])
    assert.doesNotMatch(policy, new RegExp(`(^|; )${directive} `), directive);
  assert.ok(!only(policy, "frame-src").some((source) => /klipy/.test(source)));
});

test("every frame the site draws today comes from a listed origin", async () => {
  // The grep the design asks for whenever the rule changes, kept honest: a
  // new <iframe> fails here until its origin is decided on.
  const known: Record<string, string> = {
    "src/app/[lang]/(platform)/publisher/[slug]/page.tsx":
      "https://www.youtube-nocookie.com",
    "src/components/shared/markdown/markdown-content.tsx":
      "https://www.youtube-nocookie.com",
    "src/features/media/components/media-lightbox.tsx":
      "https://www.youtube-nocookie.com",
    // Its URL is built from SPAWND_ORIGIN in src/integrations/spawnd.
    "src/features/games/components/spawnd-game-panel.tsx":
      "https://www.spawnd.gg",
  };
  const found: string[] = [];
  async function walk(directory: string) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.posix.join(directory, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
        const source = await readFile(file, "utf8");
        if (/<iframe\b|createElement\(\s*["']iframe["']\s*\)/.test(source))
          found.push(file);
      }
    }
  }
  await walk("src");
  // The builder only names the grep in a comment.
  const site = found.filter(
    (file) => file !== "src/shared/security/content-security-policy.ts",
  );
  assert.deepEqual(site.sort(), Object.keys(known).sort());
  for (const [file, origin] of Object.entries(known)) {
    assert.ok(SITE_FRAME_SOURCES.includes(origin), `${origin} for ${file}`);
    assert.ok(
      (await readFile(file, "utf8")).includes(origin.replace("https://", "")) ||
        file.endsWith("spawnd-game-panel.tsx"),
      `${file} no longer frames ${origin}`,
    );
  }
  const spawnd = await readFile("src/integrations/spawnd/spawnd.ts", "utf8");
  assert.match(spawnd, /SPAWND_ORIGIN = "https:\/\/www\.spawnd\.gg"/);
  // Turnstile draws its frame from the widget script, not from our markup.
  assert.ok(SITE_FRAME_SOURCES.includes("https://challenges.cloudflare.com"));
});

test("every page denies Local Network Access by name, and sign-in drops its opener", () => {
  assert.deepEqual(sitePermissionsPolicy().split(", "), [
    "local-network-access=()",
    "local-network=()",
    "loopback-network=()",
  ]);
  assert.equal(OPENER_POLICY, "same-origin");
  assert.equal(SITE_DOCUMENT_SOURCE, "/:lang(pt-BR|en|es)/:path*");
});
