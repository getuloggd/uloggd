import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * With several accounts in one browser, Better Auth's /sign-out signs every
 * one of them out (the multi-session plugin's hook). That is the meaning of
 * POST /[lang]/auth/signout and nothing else; every other way out names the
 * account it means. A caller that reached /sign-out by habit would sign out
 * accounts nobody asked about, so this reads the sources for it.
 */

async function sources(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const file = path.join(directory, entry.name);
        return entry.isDirectory()
          ? sources(file)
          : /\.(ts|tsx)$/.test(entry.name)
            ? [file]
            : [];
      }),
    )
  ).flat();
}

const read = (file: string) => readFile(file, "utf8");
const SIGN_OUT_ROUTE = path.join(
  "src",
  "app",
  "[lang]",
  "(platform)",
  "auth",
  "signout",
  "route.ts",
);

test("only the sign-out route signs every account out", async () => {
  const callers: string[] = [];
  for (const file of await sources("src")) {
    const source = await read(file);
    if (/authClient\.signOut\(|\.api\.signOut\(/.test(source))
      callers.push(file);
  }
  assert.deepEqual(callers, [SIGN_OUT_ROUTE]);
});

test("each other way out leaves one account", async () => {
  // The code step, "Entrar de novo" in settings and in the Arcade: this
  // account alone, and no other made active, so signing in again lands on it.
  for (const file of [
    "src/features/auth/components/mfa-challenge.tsx",
    "src/features/settings/components/presence-proof.tsx",
    "src/features/arcade/components/portal/sign-in-again.tsx",
  ])
    assert.match(
      await read(file),
      /leaveDeviceAccount\(\{ then: "none" \}\)/,
      file,
    );
  // Deleting the account: it leaves, and the next account becomes active.
  const deletion = await read("src/app/api/account/route.ts");
  assert.match(
    deletion,
    /leaveDeviceAccount\(request\.headers, \{\s*then: "next",?\s*\}\)/,
  );
  assert.ok(
    deletion.indexOf("deleteOwnAccount(") <
      deletion.indexOf("leaveDeviceAccount("),
  );
  assert.doesNotMatch(
    await read("src/features/settings/components/delete-account.tsx"),
    /signOut/,
  );
  // The forms on one account's own pages, which are one form
  // (leave-account-form.test.mts has what it sends).
  for (const file of [
    "src/app/[lang]/(platform)/suspended/page.tsx",
    "src/features/auth/components/username-panel.tsx",
  ]) {
    const source = await read(file);
    assert.match(source, /<LeaveAccountForm\s+lang=\{lang\}/, file);
    assert.doesNotMatch(source, /auth\/signout/, file);
  }
  assert.match(
    await read("src/features/auth/components/leave-account-form.tsx"),
    /action=\{`\/\$\{lang\}\/auth\/signout\?scope=current`\}/,
  );
  const route = await read(SIGN_OUT_ROUTE);
  assert.match(route, /searchParams\.get\("scope"\) === "current"/);
  assert.match(
    route,
    /leaveDeviceAccount\(request\.headers, \{ then: "next" \}\)/,
  );
});
