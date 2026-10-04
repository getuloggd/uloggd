import { randomUUID } from "node:crypto";

export type LegacyUser = {
  id: string;
  email: string;
  encrypted_password: string | null;
  email_confirmed_at: Date | null;
  created_at: Date;
  updated_at: Date | null;
  last_sign_in_at: Date | null;
  has_mfa: boolean;
  has_passkey: boolean;
};

export type LegacyIdentity = {
  id: string;
  user_id: string;
  provider: string;
  provider_id: string;
  email: string | null;
  identity_data: Record<string, unknown> | null;
  created_at: Date;
  updated_at: Date | null;
  last_sign_in_at: Date | null;
};

export function migrateUserRecord(user: LegacyUser) {
  if (!user.email?.trim()) throw new Error("Legacy user is missing an email");
  if (
    user.encrypted_password &&
    !/^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(user.encrypted_password)
  )
    throw new Error("Unsupported legacy password format");
  return {
    id: user.id,
    name: "",
    email: user.email.trim().toLowerCase(),
    emailVerified: user.email_confirmed_at !== null,
    createdAt: user.created_at,
    updatedAt: user.updated_at ?? user.created_at,
    twoFactorEnabled: false,
    legacyMfaReenrollment: user.has_mfa,
    // Legacy WebAuthn user handles and attestation semantics have not been proven compatible.
    legacyPasskeyReenrollment: user.has_passkey,
  };
}

export function migrateCredentialRecord(user: LegacyUser) {
  if (!user.encrypted_password) return null;
  migrateUserRecord(user); // Reject unsupported hashes before writing either record.
  return {
    id: randomUUID(),
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: user.encrypted_password,
    providerEmail: user.email.trim().toLowerCase(),
    createdAt: user.created_at,
    updatedAt: user.updated_at ?? user.created_at,
    lastSignInAt: user.last_sign_in_at,
  };
}

export function migrateIdentityRecord(identity: LegacyIdentity) {
  if (identity.provider === "email") return null;
  if (
    !["google", "discord", "twitch"].includes(identity.provider) ||
    !identity.provider_id
  )
    throw new Error("Unsupported legacy identity");
  const data = identity.identity_data;
  const username =
    data?.preferred_username ?? data?.nickname ?? data?.user_name ?? data?.name;
  return {
    id: identity.id,
    userId: identity.user_id,
    providerId: identity.provider,
    accountId: identity.provider_id,
    providerEmail: identity.email,
    providerUsername: typeof username === "string" ? username : null,
    createdAt: identity.created_at,
    updatedAt: identity.updated_at ?? identity.created_at,
    lastSignInAt: identity.last_sign_in_at,
  };
}
