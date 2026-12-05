import { serverApi, settleServer } from "@/server/api/api-server";
import type { Metadata } from "next";
import type {
  AccountProfile,
  AccountPeople,
  AccountState,
} from "@/features/auth/account-types";
import type { OwnAgeProfile } from "@/features/age/own-age-profile";
import type { XboxConnection } from "@/features/connections/xbox-connection";
import { notFound, redirect } from "next/navigation";
import { AccountSettings } from "@/features/settings/components/account-settings";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { getSiteConfig } from "@/shared/constants/site-config";
import { privatePageMetadata } from "@/server/seo/seo";
import { tri } from "@/shared/i18n/ui-text";
import {
  parseSettingsTab,
  settingsDocumentTitle,
  settingsSignInPath,
} from "@/features/settings/settings-tabs";

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/[lang]/settings">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return privatePageMetadata;
  const { tab } = await searchParams;
  return {
    ...privatePageMetadata,
    title: settingsDocumentTitle(
      parseSettingsTab(typeof tab === "string" ? tab : null),
      lang,
    ),
  };
}

export default async function SettingsPage({
  params,
  searchParams,
}: PageProps<"/[lang]/settings">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { tab } = await searchParams;
  // Keys moved to the developer portal, inside apps; an old link to the tab
  // that held them goes there.
  if (tab === "developer") redirect(`/${lang}/developers/applications`);
  const user = await getAuthUser();
  if (!user)
    redirect(settingsSignInPath(lang, typeof tab === "string" ? tab : null));
  // Only the profile is required: every tab is drawn from it. The rest each
  // feed one card, and a page reading six things wants a missing one to leave
  // a hole in that card, not to take Security and Appearance down with it.
  const [
    { data: profile },
    age,
    state,
    blockResult,
    requestResult,
    identitiesResult,
    xboxResult,
  ] = await Promise.all([
    serverApi.get<{ data: AccountProfile }>("/profile"),
    settleServer(serverApi.get<{ data: OwnAgeProfile }>("/account/birth-date")),
    settleServer(serverApi.get<AccountState>("/account/state")),
    settleServer(serverApi.get<AccountPeople>("/social/blocks")),
    settleServer(serverApi.get<AccountPeople>("/social/follow-requests")),
    settleServer(
      serverApi.get<{ data: { provider: string }[] }>("/account/identities"),
    ),
    settleServer(
      serverApi.get<{ data: XboxConnection | null }>(
        "/account/connections/xbox",
      ),
    ),
  ]);
  if (!profile?.username) redirect(`/${lang}/onboarding/username`);
  const blocked = blockResult.data?.data ?? [];
  const requests = requestResult.data?.data ?? [];
  const handle = `@${profile.username}`;
  // The same appeal the suspended page sends, with the account named, because
  // that is the first thing an appeal is asked for.
  const appealHref = `mailto:${getSiteConfig().supportEmail}?subject=${encodeURIComponent(
    tri(
      lang,
      `Contestação de infração ${handle}`,
      `Infraction appeal ${handle}`,
      `Apelación de infracción ${handle}`,
    ),
  )}&body=${encodeURIComponent(
    tri(
      lang,
      `Conta: ${handle}\n\nPor que acredito que houve um engano:\n`,
      `Account: ${handle}\n\nWhy I believe this is a mistake:\n`,
      `Cuenta: ${handle}\n\nPor qué creo que hubo un error:\n`,
    ),
  )}`;
  return (
    <AccountSettings
      profile={{ ...profile, birth_date: age.data?.data?.birth_date ?? null }}
      vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""}
      blockedProfiles={blocked}
      followRequests={requests}
      blockedFetchedCount={blocked.length}
      requestsFetchedCount={requests.length}
      blockedTotal={blockResult.data?.page.total_items ?? 0}
      requestTotal={requestResult.data?.page.total_items ?? 0}
      blockedReadFailed={blockResult.error != null}
      requestsReadFailed={requestResult.error != null}
      infractions={state.data?.data.infractions ?? null}
      infractionHistory={state.data?.data.infraction_history ?? null}
      appealHref={appealHref}
      currentEmail={user.email}
      hasPassword={
        identitiesResult.data
          ? (identitiesResult.data.data ?? []).some(
              (identity) => identity.provider === "email",
            )
          : null
      }
      xboxConnection={xboxResult.data?.data ?? null}
      lang={lang}
    />
  );
}
