"use client";

import { createAuthClient } from "better-auth/react";
import {
  twoFactorClient,
  inferAdditionalFields,
  lastLoginMethodClient,
} from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";
import { noticeStaleAccount, viewerHeaders } from "@/shared/api/viewer-fetch";

/**
 * The reads the server checks as writes (`ceremonyStartPaths` in
 * stale-viewer.ts): the passkey registration's options, which would open the
 * device's passkey dialog for whichever account is active.
 */
const CEREMONY_STARTS = ["/passkey/generate-register-options"];

function startsCeremony(url: URL | string) {
  const path = new URL(String(url), "http://localhost").pathname;
  return CEREMONY_STARTS.some((start) => path.endsWith(start));
}

export const authClient = createAuthClient({
  // Every write names the account the page was rendered for, as the API
  // client and `viewerFetch` do, so a tab left open on another account is
  // refused (409 `account_changed`, `stale-viewer.ts`) rather than changing
  // whichever account is active now; the refusal offers the reload. The
  // sign-ins carry it too, and the server leaves them unchecked. It also goes
  // on the read that starts adding a passkey (`startsCeremony`), which the
  // server checks as a write. These run on every call, whatever hooks a call
  // passes itself (Better Auth installs them as a fetch plugin of their own).
  fetchOptions: {
    onRequest: (context) => {
      const method = context.method.toUpperCase();
      if (
        (method === "GET" || method === "HEAD") &&
        !startsCeremony(context.url)
      )
        return;
      for (const [name, value] of Object.entries(viewerHeaders()))
        context.headers.set(name, value);
    },
    onError: (context) => {
      noticeStaleAccount(context.response.status, context.error);
    },
  },
  plugins: [
    twoFactorClient(),
    passkeyClient(),
    lastLoginMethodClient({ cookieName: "uloggd.last_used_login_method" }),
    inferAdditionalFields({
      user: {
        legacyMfaReenrollment: {
          type: "boolean",
          input: false,
          required: false,
          defaultValue: false,
        },
        legacyPasskeyReenrollment: {
          type: "boolean",
          input: false,
          required: false,
          defaultValue: false,
        },
      },
      session: {
        mfaVerified: {
          type: "boolean",
          input: false,
          required: false,
          defaultValue: false,
        },
      },
    }),
  ],
});
