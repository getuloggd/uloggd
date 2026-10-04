import "server-only";
import { createUloggdAuth } from "@/integrations/better-auth/config";
import { createResendAuthMailer } from "@/integrations/resend/auth-mailer";
import { database } from "@/server/db/drizzle";

type UloggdAuth = ReturnType<typeof createUloggdAuth>;
declare global {
  var uloggdAuth: UloggdAuth | undefined;
}

export function getAuth(): UloggdAuth {
  if (!globalThis.uloggdAuth) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.AUTH_FROM_EMAIL;
    if (!apiKey || !from)
      throw new Error("Authentication email provider is not configured");
    globalThis.uloggdAuth = createUloggdAuth(
      database(),
      createResendAuthMailer(apiKey, from),
    );
  }
  return globalThis.uloggdAuth;
}
