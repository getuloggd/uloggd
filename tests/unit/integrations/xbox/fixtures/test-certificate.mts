import {
  generateKeyPairSync,
  randomBytes,
  sign,
  type KeyObject,
} from "node:crypto";

/**
 * A throwaway RSA key and a self-signed certificate for it, made when the
 * tests run so no private key is ever written to the repository. Registered
 * nowhere: Microsoft has never seen it.
 *
 * Node reads X.509 but does not write it, so the certificate is assembled
 * here in DER by hand: the few ASN.1 types a self-signed certificate needs.
 */
const length = (n: number) => {
  if (n < 128) return Buffer.from([n]);
  const bytes: number[] = [];
  for (let rest = n; rest > 0; rest >>= 8) bytes.unshift(rest & 255);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
};
const tlv = (tag: number, body: Buffer) =>
  Buffer.concat([Buffer.from([tag]), length(body.length), body]);
const sequence = (...parts: Buffer[]) => tlv(0x30, Buffer.concat(parts));
const set = (...parts: Buffer[]) => tlv(0x31, Buffer.concat(parts));
const integer = (value: Buffer) =>
  tlv(0x02, value[0] & 0x80 ? Buffer.concat([Buffer.from([0]), value]) : value);
const oid = (dotted: string) => {
  const [first, second, ...rest] = dotted.split(".").map(Number);
  const bytes = [40 * first + second];
  for (const part of rest) {
    const chunk = [part & 127];
    for (let value = part >> 7; value > 0; value >>= 7)
      chunk.unshift((value & 127) | 128);
    bytes.push(...chunk);
  }
  return tlv(0x06, Buffer.from(bytes));
};
const utcTime = (date: Date) =>
  tlv(
    0x17,
    Buffer.from(`${date.toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`),
  );

const SHA256_WITH_RSA = sequence(
  oid("1.2.840.113549.1.1.11"),
  Buffer.from([5, 0]),
);

function pem(label: string, der: Buffer) {
  const lines = der
    .toString("base64")
    .match(/.{1,64}/g)!
    .join("\n");
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----\n`;
}

export type TestCertificate = {
  certificatePem: string;
  privateKeyPem: string;
  der: Buffer;
  publicKey: KeyObject;
};

export function makeTestCertificate({
  bits = 2048,
  notBefore = new Date(Date.now() - 86_400_000),
  notAfter = new Date(Date.now() + 365 * 86_400_000),
}: {
  bits?: number;
  notBefore?: Date;
  notAfter?: Date;
} = {}): TestCertificate {
  const pair = generateKeyPairSync("rsa", { modulusLength: bits });
  const name = sequence(
    set(sequence(oid("2.5.4.3"), tlv(0x0c, Buffer.from("uloggd xbox test")))),
  );
  const serial = Buffer.concat([Buffer.from([1]), randomBytes(8)]);
  const tbs = sequence(
    tlv(0xa0, integer(Buffer.from([2]))),
    integer(serial),
    SHA256_WITH_RSA,
    name,
    sequence(utcTime(notBefore), utcTime(notAfter)),
    name,
    pair.publicKey.export({ type: "spki", format: "der" }),
  );
  const signature = sign("sha256", tbs, pair.privateKey);
  const der = sequence(
    tbs,
    SHA256_WITH_RSA,
    tlv(0x03, Buffer.concat([Buffer.from([0]), signature])),
  );
  return {
    certificatePem: pem("CERTIFICATE", der),
    privateKeyPem: pair.privateKey.export({
      type: "pkcs8",
      format: "pem",
    }) as string,
    der,
    publicKey: pair.publicKey,
  };
}
