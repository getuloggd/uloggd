/* Shared by Next, offline tools and the unbundled cluster launcher. */
/* eslint-disable @typescript-eslint/no-require-imports */
const { createSecureContext } = require("node:tls");
const { X509Certificate } = require("node:crypto");

function postgresTls({ ca, cert, key } = {}) {
  const pem = (value) => {
    if (!value?.trim()) return undefined;
    let normalized = value.trim();
    if (normalized.startsWith('"') && normalized.endsWith('"')) {
      try {
        normalized = JSON.parse(normalized);
      } catch {
        throw new Error("PostgreSQL TLS material is invalid");
      }
    } else if (normalized.startsWith("'") && normalized.endsWith("'")) {
      normalized = normalized.slice(1, -1);
    }
    return normalized.replace(/\\n/g, "\n").trim() || undefined;
  };
  const values = { ca: pem(ca), cert: pem(cert), key: pem(key) };
  if (Boolean(values.cert) !== Boolean(values.key))
    throw new Error(
      "PostgreSQL client certificate and key must be configured together",
    );
  if ((values.cert || values.key) && !values.ca)
    throw new Error("PostgreSQL mutual TLS requires a trusted CA certificate");
  try {
    for (const value of [values.ca, values.cert]) {
      if (!value) continue;
      const blocks = value.match(
        /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g,
      );
      // OpenSSL bundles may include harmless Bag Attributes around PEM blocks.
      if (!blocks?.length) throw new Error();
      for (const block of blocks) new X509Certificate(block);
    }
    createSecureContext(values);
  } catch {
    throw new Error("PostgreSQL TLS material is invalid");
  }
  return { rejectUnauthorized: true, ...values };
}

function postgresConnection(env = process.env, name = "DATABASE_URL") {
  const raw =
    env[name] || (name === "DIRECT_URL" ? env.DATABASE_URL : undefined);
  if (!raw) throw new Error(`${name} is not configured`);
  let url;
  try {
    url = new URL(raw);
    if (!["postgres:", "postgresql:"].includes(url.protocol)) throw new Error();
  } catch {
    throw new Error(`${name} is not a valid PostgreSQL connection`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const prefix = name.replace(/_URL$/, "");
  const tlsPrefix = name === "DIRECT_URL" ? "DATABASE" : prefix;
  const values = {
    ca: env[`${tlsPrefix}_CA_CERT`],
    cert: env[`${tlsPrefix}_CLIENT_CERT`],
    key: env[`${tlsPrefix}_CLIENT_KEY`],
  };
  // Isolated fixtures must not inherit the production server's mTLS identity.
  const ssl =
    local && !url.searchParams.has("sslmode") ? false : postgresTls(values);
  const mode = url.searchParams.get("sslmode");
  if (!local && ["disable", "allow", "prefer", "no-verify"].includes(mode))
    throw new Error(`${name} must use verified TLS outside loopback`);
  // pg-connection-string would otherwise overwrite our CA and client identity.
  for (const parameter of [
    "sslmode",
    "sslcert",
    "sslkey",
    "sslrootcert",
    "ssl",
    "uselibpqcompat",
  ])
    url.searchParams.delete(parameter);
  return { connectionString: url.toString(), ssl };
}

module.exports = { postgresTls, postgresConnection };
