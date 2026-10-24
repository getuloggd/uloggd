#!/usr/bin/env node
/**
 * Cleans up the second checkouts that parallel agents used to get.
 *
 *   npm run worktree -- remove <name>   removes ../uloggd-<name>; the branch stays
 *   npm run worktree -- list
 *
 * `add` is gone: the owner does not want extra checkouts on the notebook
 * (2026-10-24), so agents share this one (.claude/skills/parallel-work).
 * Those worktrees linked `node_modules` and `.migration-artifacts` to this
 * checkout's (a junction on Windows), so `remove` refuses while one has
 * uncommitted changes and unlinks the shared folders before git removes the
 * rest: it can never reach the real packages or database. Never delete a
 * worktree folder by hand.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, lstatSync, unlinkSync } from "node:fs";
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
  // The owner does not want extra checkouts on the notebook (2026-10-24):
  // agents share this one; old worktrees can still be listed and removed.
  if (action === "add")
    throw new Error(
      "worktrees are off: work in this checkout (a local branch if it must stay apart from main). See .claude/skills/parallel-work.",
    );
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
