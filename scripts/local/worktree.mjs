#!/usr/bin/env node
/**
 * A second checkout for parallel work, ready to typecheck, lint and test in a
 * few seconds rather than after a fresh `npm ci`.
 *
 *   npm run worktree -- add <name>      ../uloggd-<name> on branch work/<name>
 *   npm run worktree -- remove <name>   removes it; the branch stays
 *   npm run worktree -- list
 *
 * What `git worktree add` alone leaves out, and this adds:
 *
 * - `node_modules` and `.migration-artifacts` (the portable test PostgreSQL
 *   and its data), linked to this checkout's: a junction on Windows, a
 *   symlink elsewhere. Never run `npm install` or `npm ci` in a worktree: it
 *   writes through the link into the main checkout's packages.
 * - `.env.test.local` only. The production `.env.local` is deliberately not
 *   copied: nothing run in a worktree can reach production, so a parallel
 *   agent cannot either.
 * - The generated files a typecheck needs (`.source`, route types).
 *
 * A worktree starts from the last commit: changes not yet committed in this
 * checkout are not in it. `remove` refuses while the worktree has uncommitted
 * changes, and unlinks the shared folders before git removes the rest, so it
 * can never reach the real packages or database. Never delete a worktree
 * folder by hand.
 *
 * Limits: one browser test server at a time on this machine (port 3100,
 * `npm run e2e:serve`) and one build at a time, so browser checks and builds
 * run from one checkout.
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";

const root = process.cwd();
const [action, name] = process.argv.slice(2);
/** Shared with the main checkout through a link rather than copied. */
const LINKED = ["node_modules", ".migration-artifacts"];

function run(command, args, cwd = root) {
  // npx is a batch file on Windows and runs only through a shell; the
  // arguments here are fixed or validated names, passed as one string.
  const result =
    process.platform === "win32" && command === "npx"
      ? spawnSync([command, ...args].join(" "), {
          cwd,
          stdio: "inherit",
          shell: true,
        })
      : spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(" ")} failed`);
}

function target(worktreeName) {
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(worktreeName ?? ""))
    throw new Error("Name it with lowercase letters, digits and hyphens.");
  return path.resolve(root, "..", `uloggd-${worktreeName}`);
}

function add(worktreeName) {
  const dir = target(worktreeName);
  if (existsSync(dir)) throw new Error(`${dir} already exists.`);
  run("git", ["worktree", "add", dir, "-b", `work/${worktreeName}`]);
  for (const shared of LINKED)
    if (existsSync(path.join(root, shared)))
      symlinkSync(
        path.join(root, shared),
        path.join(dir, shared),
        process.platform === "win32" ? "junction" : "dir",
      );
  if (existsSync(path.join(root, ".env.test.local")))
    copyFileSync(
      path.join(root, ".env.test.local"),
      path.join(dir, ".env.test.local"),
    );
  run("npx", ["fumadocs-mdx"], dir);
  run("npx", ["next", "typegen"], dir);
  console.log(
    `\nReady: ${dir} on branch work/${worktreeName}, from the last commit (uncommitted changes in this checkout are not in it). Work and commit there; merge from the main checkout.`,
  );
}

function remove(worktreeName) {
  const dir = target(worktreeName);
  if (!existsSync(dir)) throw new Error(`${dir} does not exist.`);
  // Uncommitted work would be lost with the folder: refuse, and let whoever
  // owns it commit or discard it on purpose.
  const pending = execFileSync("git", ["-C", dir, "status", "--porcelain"], {
    encoding: "utf8",
  }).trim();
  if (pending)
    throw new Error(
      `${dir} has uncommitted changes; commit them on work/${worktreeName} or discard them first.`,
    );
  // The links first, so nothing below can follow one into the real folders.
  for (const shared of LINKED) {
    const link = path.join(dir, shared);
    let stat;
    try {
      stat = lstatSync(link);
    } catch {
      continue;
    }
    if (!stat.isSymbolicLink())
      throw new Error(
        `${link} is not a link; refusing to remove the worktree around real files.`,
      );
    unlinkSync(link);
  }
  // Without --force: what is left is tracked and clean, or ignored and
  // generated, which git removes on its own.
  run("git", ["worktree", "remove", dir]);
  console.log(`Removed ${dir}. Branch work/${worktreeName} is kept.`);
}

try {
  if (action === "add") add(name);
  else if (action === "remove") remove(name);
  else if (action === "list")
    console.log(
      execFileSync("git", ["worktree", "list"], { encoding: "utf8" }),
    );
  else {
    console.error("Usage: npm run worktree -- add|remove <name> | list");
    process.exit(1);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
