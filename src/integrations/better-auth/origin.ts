type Environment = Record<string, string | undefined>;

/**
 * The site's public origin, as `BETTER_AUTH_URL` declares it.
 *
 * One source for two things that must agree: where Better Auth expects its
 * callbacks, and where a route handler sends people afterwards. A route
 * handler cannot take this from the request. Behind Square Cloud's edge,
 * `request.url` is the cleartext listener this process owns
 * (`https://squarecloud.app:80`), and a redirect built on it sends the browser
 * to a host that does not speak TLS on that port.
 */
export function canonicalAuthOrigin(environment: Environment = process.env) {
  const value = environment.BETTER_AUTH_URL;
  if (!value) throw new Error("BETTER_AUTH_URL is not configured");
  const url = new URL(value);
  if (
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error("BETTER_AUTH_URL must be an origin");
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname)
    )
  )
    throw new Error("BETTER_AUTH_URL must use HTTPS");
  return url.origin;
}
