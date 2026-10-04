import { resolve, isAbsolute, sep } from "node:path";
import { createRequire, Module } from "node:module";
const root = resolve(process.argv[2] || ".next/standalone");
const original = Module._resolveFilename;
Module._resolveFilename = function (...args) {
  const file = original.apply(this, args);
  if (isAbsolute(file) && file !== root && !file.startsWith(root + sep))
    throw Error(`Auth dependency escapes the standalone tree: ${args[0]}`);
  return file;
};
try {
  const load = createRequire(resolve(root, "server.js"));
  const bcrypt = load("bcrypt");
  const value = await bcrypt.hash("StandaloneAccess123!", 4);
  if (!(await bcrypt.compare("StandaloneAccess123!", value)))
    throw Error("Native bcrypt probe failed");
  const { Pool } = load("pg");
  const pool = new Pool({ max: 1 });
  await pool.end();
  console.log(
    "Standalone PostgreSQL and native bcrypt resolve inside the deployment",
  );
} finally {
  Module._resolveFilename = original;
}
