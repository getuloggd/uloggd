import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { postgresConnection } from "../../src/server/db/postgres-tls.js";

/** Credentials travel in the environment; TLS files and diagnostics stay private. */
export async function postgresCommand(
  name: string,
  args: string[],
  connectionName: string,
  directory: string,
) {
  await mkdir(directory, { recursive: true });
  const temporary = await mkdtemp(path.join(directory, "tls-"));
  const connection = postgresConnection(process.env, connectionName);
  const url = new URL(connection.connectionString);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || "5432",
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGSSLMODE: connection.ssl ? "verify-full" : "disable",
    PGCONNECT_TIMEOUT: "10",
    PGSERVICE: undefined,
    PGSSLROOTCERT: undefined,
    PGSSLCERT: undefined,
    PGSSLKEY: undefined,
  };
  try {
    if (connection.ssl) {
      for (const [field, variable] of [
        ["ca", "PGSSLROOTCERT"],
        ["cert", "PGSSLCERT"],
        ["key", "PGSSLKEY"],
      ] as const) {
        const value = connection.ssl[field];
        if (!value) continue;
        const file = path.join(temporary, field + ".pem");
        await writeFile(file, value as string, { mode: 0o600 });
        env[variable] = file;
      }
    }
    return await new Promise<string>((resolve, reject) => {
      const executable = path.join(
        process.env.POSTGRES_TOOLS_DIR ??
          ".migration-artifacts/tools/pgsql/bin",
        name + (process.platform === "win32" ? ".exe" : ""),
      );
      const child = spawn(executable, args, { windowsHide: true, env });
      let output = "";
      let diagnostics = "";
      child.stdout.on("data", (value) => {
        output += value;
      });
      child.stderr.on("data", (value) => {
        diagnostics += value;
      });
      child.once("error", () =>
        reject(new Error("PostgreSQL executable unavailable")),
      );
      child.once("close", (code) => {
        void writeFile(
          path.join(directory, name + ".private.log"),
          diagnostics,
          { mode: 0o600 },
        ).then(() => {
          if (code === 0) resolve(output);
          else
            reject(
              new Error(
                `${name} failed (${code}); inspect private diagnostics`,
              ),
            );
        }, reject);
      });
    });
  } finally {
    // mkdtemp is inside the explicit private directory; only our fresh files.
    const resolved = path.resolve(temporary);
    if (!resolved.startsWith(path.resolve(directory) + path.sep))
      throw new Error("Invalid TLS temporary directory");
    await rm(resolved, { recursive: true, force: true });
  }
}
