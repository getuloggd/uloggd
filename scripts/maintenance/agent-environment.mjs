#!/usr/bin/env node
/**
 * What this checkout can and cannot do right now, in a few lines, for a
 * person or an agent starting work. Run by the Claude Code SessionStart hook
 * (.claude/settings.json) and by any agent before it relies on a database, a
 * browser run or production.
 *
 * It answers the questions that otherwise cost a failed command each: is
 * this the owner's Windows machine or a cloud sandbox, is there a local test
 * database, are production credentials present (so production-touching
 * scripts would really touch production), is port 3100 taken, is there a
 * build to serve, which CLIs exist. It reads file existence and opens TCP
 * connections; it never prints a value from an environment file.
 */
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import net from "node:net";

const root = process.cwd();
const has = (path) => existsSync(`${root}/${path}`);

function git(args) {
  try {
    return execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function command(name) {
  try {
    execFileSync(process.platform === "win32" ? "where" : "which", [name], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

function port(host, number, timeout = 400) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port: number });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeout, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

/** Whether a dotenv file sets a variable to something non-empty. */
function sets(file, name) {
  if (!has(file)) return false;
  const line = readFileSync(`${root}/${file}`, "utf8")
    .split(/\r?\n/)
    .find((entry) => entry.startsWith(`${name}=`));
  return Boolean(line && line.slice(name.length + 1).trim());
}

// Next binds "localhost" to ::1 on Windows, so 3100 is checked on both.
const [database, server4, server6] = await Promise.all([
  port("127.0.0.1", 5549),
  port("127.0.0.1", 3100),
  port("::1", 3100),
]);
const server = server4 || server6;

const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]);
const head = git(["rev-parse", "--short=8", "HEAD"]);
const dirty = git(["status", "--porcelain"]);
const local =
  process.platform === "win32" && has(".migration-artifacts/tools/pgsql");
const productionCredentials = sets(".env.local", "DATABASE_URL");
const testEnvironment = has(".env.test.local");

const lines = [
  `uloggd environment (${new Date().toISOString().slice(0, 16)}Z)`,
  `- machine: ${local ? "owner's Windows workstation (PowerShell + Git Bash)" : `${process.platform} sandbox, not the owner's workstation`}; node ${process.version}`,
  `- git: ${branch ?? "?"} at ${head ?? "?"}, ${dirty === null ? "?" : dirty ? `${dirty.split("\n").length} changed path(s)` : "clean"}`,
  `- production credentials (.env.local): ${productionCredentials ? "PRESENT, so db:apply/db:migrate, catalog:*, media:* and bare test runs reach production" : "absent, nothing here can reach production"}`,
  `- local test env (.env.test.local): ${testEnvironment ? "present" : "absent, so DB and signed-in browser tests will skip or refuse"}`,
  `- local test PostgreSQL 127.0.0.1:5549: ${database ? "running" : local ? "stopped (start it: local-test-stack skill, step 1)" : "not available here"}`,
  `- port 3100: ${server ? "IN USE (a test server is up; reuse it or stop it before a build)" : "free"}`,
  `- build to serve: ${has(".next/standalone/server.js") ? "present (npm run e2e:serve)" : "none (npm run build first)"}`,
  `- qirvox native module: ${has("qirvox/node/index.js") && (has("qirvox/node/qirvox.win32-x64-msvc.node") || has("qirvox/node/qirvox.linux-x64-gnu.node")) ? "built" : "not built (search falls back to PostgreSQL)"}`,
  `- deploy: ${has(".env.deploy.local") ? "configured (npm run deploy:local, only when the user asks)" : "not configured here; deploys happen on the owner's workstation"}`,
  `- CLIs: ${["cargo", "squarecloud", "codex", "gh"].map((name) => `${name} ${command(name) ? "yes" : "no"}`).join(", ")}`,
];
console.log(lines.join("\n"));
