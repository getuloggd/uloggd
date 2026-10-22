import type { ConnectionOptions } from "node:tls";
export function postgresTls(values?: {
  ca?: string;
  cert?: string;
  key?: string;
}): ConnectionOptions & { rejectUnauthorized: true };
/** Every host the URL can send pg or a libpq tool to is loopback. */
export function loopbackPostgres(url: URL): boolean;
export function postgresConnection(
  env?: Record<string, string | undefined>,
  name?: string,
): {
  connectionString: string;
  ssl: false | (ConnectionOptions & { rejectUnauthorized: true });
};
