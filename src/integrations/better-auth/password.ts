import bcrypt from "bcrypt";

/** Keep bcrypt compatible with existing hashes, without its silent 72-byte truncation. */
export async function hashPassword(password: string) {
  if (Buffer.byteLength(password, "utf8") > 72)
    throw new Error("Password exceeds bcrypt's byte limit");
  return bcrypt.hash(password, 12);
}

export async function verifyPassword({
  hash,
  password,
}: {
  hash: string;
  password: string;
}) {
  if (
    Buffer.byteLength(password, "utf8") > 72 ||
    !/^\$2[aby]\$\d{2}\$/.test(hash)
  )
    return false;
  // pgcrypto can emit the $2y$ variant; bcrypt's $2b$ implementation is compatible.
  return bcrypt.compare(password, hash.replace(/^\$2y\$/, "$2b$"));
}
