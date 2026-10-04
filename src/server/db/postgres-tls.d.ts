import type { ConnectionOptions } from "node:tls";
export function postgresTls(values?: {
  ca?: string;
  cert?: string;
  key?: string;
}): ConnectionOptions & { rejectUnauthorized: true };
export function postgresConnection(
  env?: Record<string, string | undefined>,
  name?: string,
): {
  connectionString: string;
  ssl: false | (ConnectionOptions & { rejectUnauthorized: true });
};
