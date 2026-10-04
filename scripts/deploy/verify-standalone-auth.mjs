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
  const argon2 = load("@node-rs/argon2");
  const modern = await argon2.hash("StandaloneAccess123!", {
    algorithm: 2,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
    outputLen: 32,
  });
  if (
    !modern.startsWith("$argon2id$") ||
    !(await argon2.verify(modern, "StandaloneAccess123!"))
  )
    throw Error("Native Argon2id probe failed");
  const { Pool } = load("pg");
  const pool = new Pool({ max: 1 });
  await pool.end();
  console.log(
    "Standalone PostgreSQL, bcrypt and Argon2id resolve inside the deployment",
  );
} finally {
  Module._resolveFilename = original;
}
