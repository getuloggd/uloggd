import bcrypt from "bcrypt";
import { hash, verify, parseOptions, type Options } from "@node-rs/argon2";

export const ARGON2_POLICY = {
  algorithm: 2, // Argon2id; the binding declares ambient const enums.
  version: 1, // Argon2 version 0x13 (PHC v=19).
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
  outputLen: 32,
} as const satisfies Options;

let active = 0;
const waiting: (() => void)[] = [];
async function bounded<T>(work: () => Promise<T>) {
  // Two hashes use 128 MiB per process. Waiting does not allocate Argon memory.
  if (active >= 2) {
    if (waiting.length >= 16) throw new Error("Password processing is busy");
    await new Promise<void>((resolve, reject) => {
      const next = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        const index = waiting.indexOf(next);
        if (index >= 0) waiting.splice(index, 1);
        reject(new Error("Password processing is busy"));
      }, 5000);
      waiting.push(next);
    });
  } else active++;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

export function passwordFormat(value: string) {
  if (/^\$2[aby]\$(?:0[4-9]|[12]\d|3[01])\$[./A-Za-z0-9]{53}$/.test(value))
    return "bcrypt";
  if (
    /^\$argon2id\$v=(?:16|19)\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.test(
      value,
    )
  )
    return "argon2id";
  return "unknown";
}

export function needsPasswordRehash(value: string) {
  const format = passwordFormat(value);
  if (format === "bcrypt") return true;
  if (format !== "argon2id") return false;
  try {
    const parameters = parseOptions(value);
    return (
      parameters.version !== ARGON2_POLICY.version ||
      parameters.memoryCost < ARGON2_POLICY.memoryCost ||
      parameters.timeCost < ARGON2_POLICY.timeCost ||
      parameters.parallelism !== ARGON2_POLICY.parallelism ||
      parameters.outputLen < ARGON2_POLICY.outputLen ||
      parameters.saltLen < 16
    );
  } catch {
    return false;
  }
}

export async function hashPassword(password: string) {
  if (Buffer.byteLength(password, "utf8") > 72)
    throw new Error("Password exceeds the byte limit");
  return bounded(() => hash(password, ARGON2_POLICY));
}

export async function verifyPassword({
  hash: value,
  password,
}: {
  hash: string;
  password: string;
}) {
  if (Buffer.byteLength(password, "utf8") > 72 || value.length > 512)
    return false;
  try {
    if (passwordFormat(value) === "bcrypt") {
      // A corrupted database hash must not request minutes of bcrypt work.
      if (Number(value.slice(4, 6)) > 16) return false;
      return bounded(() =>
        bcrypt.compare(password, value.replace(/^\$2y\$/, "$2b$")),
      );
    }
    if (passwordFormat(value) !== "argon2id") return false;
    const parameters = parseOptions(value);
    if (
      parameters.memoryCost > 262144 ||
      parameters.timeCost > 12 ||
      parameters.parallelism > 4 ||
      parameters.outputLen > 64
    )
      return false;
    return await bounded(() => verify(value, password));
  } catch {
    return false;
  }
}
