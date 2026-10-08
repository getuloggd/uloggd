/**
 * The Web Push Topic for a notification: its id without hyphens, 32
 * base64url characters, the header's limit. A push service keeps one
 * undelivered message per topic, so a retried send replaces the copy still
 * waiting instead of adding a second. Anything that cannot be a topic gives
 * none, and the message is sent without one.
 */
export function pushTopic(id: string): string | undefined {
  const topic = id.replace(/-/g, "");
  return /^[A-Za-z0-9_-]{1,32}$/.test(topic) ? topic : undefined;
}
