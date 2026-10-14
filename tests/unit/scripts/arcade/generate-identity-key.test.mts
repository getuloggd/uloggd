import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * The owner's key script: the private key goes to a file outside any
 * repository and never to the terminal, and what it writes is a key
 * `ARCADE_ID_KEYS` accepts once a state is added.
 */
const run = promisify(execFile);
const SCRIPT = path.join(
  process.cwd(),
  "scripts/arcade/generate-identity-key.mjs",
);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/identity-keys-probe.mts",
);

async function script(
  args: string[],
  env: Record<string, string | undefined> = process.env,
) {
  try {
    const { stdout, stderr } = await run(process.execPath, [SCRIPT, ...args], {
      env: env as NodeJS.ProcessEnv,
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    const failed = error as { code: number; stdout: string; stderr: string };
    return { code: failed.code, stdout: failed.stdout, stderr: failed.stderr };
  }
}

test("the key goes to the file, and only the public half to the terminal", async () => {
  const directory = mkdtempSync(path.join(tmpdir(), "uloggd-arcade-key-"));
  try {
    const file = path.join(directory, "arc.json");
    const made = await script(["--out", file, "--kid", "arc-2026-10"]);
    assert.equal(made.code, 0, made.stderr);
    const key = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(Object.keys(key).sort(), [
      "alg",
      "crv",
      "d",
      "kid",
      "kty",
      "use",
      "x",
      "y",
    ]);
    assert.equal(key.kid, "arc-2026-10");
    assert.match(made.stdout, /^kid {2}arc-2026-10$/m);
    assert.ok(made.stdout.includes(key.x));
    assert.ok(made.stdout.includes(key.y));
    assert.ok(!made.stdout.includes(key.d), "the private key was printed");
    assert.ok(!made.stderr.includes(key.d));

    // Never overwritten.
    const again = await script(["--out", file]);
    assert.notEqual(again.code, 0);
    assert.match(again.stderr, /never overwrites/);
    assert.equal(JSON.parse(readFileSync(file, "utf8")).d, key.d);

    // With a state, it is a key the server signs with.
    const { stdout } = await run(
      process.execPath,
      ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
      {
        env: {
          ...process.env,
          ULOGGD_E2E: "",
          PROBE_CASES: JSON.stringify([
            {
              name: "made",
              env: {
                ARCADE_ID_KEYS: JSON.stringify([{ ...key, state: "sign" }]),
              },
              calls: [{ op: "available" }, { op: "jwks" }],
            },
          ]),
        },
      },
    );
    const answer = JSON.parse(stdout.trim().split("\n").pop()!).made;
    assert.equal(answer.results[0].value, true);
    assert.equal(answer.results[1].value.keys[0].x, key.x);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a path inside the repository or a bad kid is refused before any key exists", async () => {
  for (const out of [
    "arcade-key.json",
    "scripts/arcade/arcade-key.json",
    path.join(process.cwd(), "tests", "arcade-key.json"),
  ]) {
    const refused = await script(["--out", out]);
    assert.notEqual(refused.code, 0, out);
    assert.match(
      refused.stderr,
      /inside this repository|inside a git work tree/,
    );
    assert.equal(existsSync(path.resolve(out)), false, out);
  }
  const directory = mkdtempSync(path.join(tmpdir(), "uloggd-arcade-key-"));
  try {
    for (const kid of ["2026-10", "arc-2026-13", "ARC-2026-10", "arc-26-10"]) {
      const file = path.join(directory, `${kid}.json`);
      const refused = await script(["--out", file, "--kid", kid]);
      assert.notEqual(refused.code, 0, kid);
      assert.match(refused.stderr, /the kid must look like arc-YYYY-MM/);
      assert.equal(existsSync(file), false);
    }
    const missing = await script([]);
    assert.notEqual(missing.code, 0);
    assert.match(missing.stderr, /--out/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("a folder in the repository named with two leading dots is still inside it, with git gone", async () => {
  // Without git on PATH the work-tree check cannot run, so the repository
  // check alone must refuse. At the root, where the relative path then
  // starts with "..keys", which only looks like a way out.
  const folder = path.join(process.cwd(), `..keys-${process.pid}`);
  mkdirSync(folder, { recursive: true });
  try {
    const file = path.join(folder, "arc.json");
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => name.toUpperCase() !== "PATH",
      ),
    );
    const refused = await script(["--out", file], env);
    assert.notEqual(refused.code, 0);
    assert.match(refused.stderr, /inside this repository/);
    assert.equal(existsSync(file), false);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
