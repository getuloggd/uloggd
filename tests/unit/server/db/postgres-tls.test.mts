import { test } from "node:test";
import assert from "node:assert/strict";
import { rootCertificates } from "node:tls";
import {
  loopbackPostgres,
  postgresConnection,
  postgresTls,
} from "../../../../src/server/db/postgres-tls.js";

test("shell quoted and escaped PEM retains the same trusted CA", () => {
  const ca = rootCertificates[0];
  for (const representation of [
    ca,
    JSON.stringify(ca),
    "'" + ca.replaceAll("\n", "\\n") + "'",
  ]) {
    const configured = postgresTls({ ca: representation });
    assert.equal(configured.ca, ca.trim());
    assert.equal(configured.rejectUnauthorized, true);
  }
  assert.throws(
    () => postgresTls({ ca: '"private-sentinel\\q"' }),
    (error: Error) =>
      error.message === "PostgreSQL TLS material is invalid" &&
      !error.message.includes("sentinel"),
  );
});

test("remote PostgreSQL always verifies TLS and URL options cannot override it", () => {
  const connection = postgresConnection({
    DATABASE_URL:
      "postgresql://user:secret@db.example:5432/app?sslmode=require&sslrootcert=bad",
  });
  assert.notEqual(connection.ssl, false);
  assert.equal(connection.ssl && connection.ssl.rejectUnauthorized, true);
  assert.equal(
    new URL(connection.connectionString).searchParams.has("sslmode"),
    false,
  );
  assert.equal(
    new URL(connection.connectionString).searchParams.has("sslrootcert"),
    false,
  );
  assert.throws(
    () =>
      postgresConnection({
        DATABASE_URL: "postgresql://db.example/app?sslmode=disable",
      }),
    /verified TLS/,
  );
});
test("a loopback URL that sends pg elsewhere still verifies TLS", () => {
  // pg connects to a `host` parameter before the URL's own host, so a
  // loopback hostname with one is a remote connection and keeps TLS.
  for (const url of [
    "postgresql://u:secret@127.0.0.1:5432/app?host=db.example",
    "postgresql://u:secret@localhost/app?HOST=db.example",
    "postgresql://u:secret@localhost/app?hostaddr=203.0.113.7",
    "postgresql://u:secret@localhost/app?host=%2Fvar%2Frun%2Fpostgresql",
    "postgresql://u:secret@localhost/app?service=production",
  ]) {
    const connection = postgresConnection({ DATABASE_URL: url });
    assert.notEqual(connection.ssl, false, url);
    assert.equal(connection.ssl && connection.ssl.rejectUnauthorized, true);
    assert.throws(
      () => postgresConnection({ DATABASE_URL: `${url}&sslmode=disable` }),
      /verified TLS/,
      url,
    );
  }
  for (const url of [
    "postgresql://localhost/fixture?host=127.0.0.1",
    "postgresql://127.0.0.1/fixture?hostaddr=::1",
    "postgresql://[::1]/fixture",
  ]) {
    assert.equal(loopbackPostgres(new URL(url)), true, url);
    assert.equal(postgresConnection({ DATABASE_URL: url }).ssl, false, url);
  }
});
test("partial or malformed TLS material fails without exposing secrets", () => {
  assert.throws(
    () => postgresTls({ cert: "private-sentinel" }),
    /configured together/,
  );
  assert.throws(
    () => postgresTls({ cert: "private-sentinel", key: "private-sentinel" }),
    /trusted CA/,
  );
  assert.throws(
    () =>
      postgresTls({
        ca: "bad",
        cert: "private-sentinel",
        key: "private-sentinel",
      }),
    (error: Error) => !error.message.includes("sentinel"),
  );
});
test("independent database configuration and loopback fixtures", () => {
  assert.equal(
    postgresConnection({
      DATABASE_URL: "postgresql://localhost/fixture",
      DATABASE_CA_CERT: "invalid-production-cert",
    }).ssl,
    false,
  );
  const catalog = postgresConnection(
    {
      DATABASE_URL: "postgresql://main.example/main",
      CATALOG_DATABASE_URL: "postgresql://catalog.example/catalog",
    },
    "CATALOG_DATABASE_URL",
  );
  assert.equal(new URL(catalog.connectionString).hostname, "catalog.example");
  assert.throws(
    () => postgresConnection({ DATABASE_URL: "do-not-show-secret" }),
    (error: Error) => !error.message.includes("secret"),
  );
});
