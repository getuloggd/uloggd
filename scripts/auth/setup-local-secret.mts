import { randomBytes } from "node:crypto";
import { readFile, appendFile } from "node:fs/promises";
import { parse } from "dotenv";

const source = await readFile(".env.local", "utf8");
const env = parse(source);
const additions: string[] = [];
if (!env.BETTER_AUTH_SECRET)
  additions.push(`BETTER_AUTH_SECRET=${randomBytes(48).toString("base64url")}`);
if (!env.BETTER_AUTH_URL)
  additions.push(
    `BETTER_AUTH_URL=${env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000"}`,
  );
if (additions.length)
  await appendFile(".env.local", "\n" + additions.join("\n") + "\n");
console.log(
  JSON.stringify({
    added: additions.map((line) => line.split("=", 1)[0]),
    secretsPrinted: false,
  }),
);
