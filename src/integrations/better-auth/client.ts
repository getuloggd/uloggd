"use client";

import { createAuthClient } from "better-auth/react";
import {
  twoFactorClient,
  inferAdditionalFields,
  lastLoginMethodClient,
} from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";

export const authClient = createAuthClient({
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
