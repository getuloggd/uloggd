import { defineConfig } from "drizzle-kit";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/server/db/schema/auth.ts",
  out: "./db/drizzle",
  dbCredentials: {
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "",
  },
  schemaFilter: ["uloggd_auth"],
  strict: true,
});
