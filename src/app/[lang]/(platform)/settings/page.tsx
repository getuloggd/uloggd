import { serverApi } from "@/server/api/api-server";
import type {
  AccountProfile,
  AccountPeople,
  AccountState,
} from "@/features/auth/account-types";
import type { OwnAgeProfile } from "@/features/age/own-age-profile";
import { notFound, redirect } from "next/navigation";
import { AccountSettings } from "@/features/settings/components/account-settings";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";

export default async function SettingsPage({
  params,
  searchParams,
}: PageProps<"/[lang]/settings">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  // Keys moved to the developer portal, inside apps; an old link to the tab
  // that held them goes there.
  if ((await searchParams).tab === "developer")
    redirect(`/${lang}/developers/applications`);
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=/${lang}/settings?tab=general`);
  const [
    { data: profile },
    { data: age },
    { data: state },
    blockResult,
    requestResult,
    identitiesResult,
  ] = await Promise.all([
    serverApi.get<{ data: AccountProfile }>("/profile"),
    serverApi.get<{ data: OwnAgeProfile }>("/account/birth-date"),
    serverApi.get<AccountState>("/account/state"),
    serverApi.get<AccountPeople>("/social/blocks"),
    serverApi.get<AccountPeople>("/social/follow-requests"),
    serverApi.get<{ data: { provider: string }[] }>("/account/identities"),
  ]);
  if (!profile?.username) redirect(`/${lang}/onboarding/username`);
  return (
    <AccountSettings
      profile={{ ...profile, birth_date: age?.birth_date ?? null }}
      vapidPublicKey={process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""}
      blockedProfiles={blockResult.data}
      followRequests={requestResult.data}
      blockedFetchedCount={(blockResult.data ?? []).length}
      requestsFetchedCount={(requestResult.data ?? []).length}
      blockedTotal={blockResult.page.total_items ?? 0}
      requestTotal={requestResult.page.total_items ?? 0}
      infractions={state.infractions}
      currentEmail={user.email}
      hasPassword={(
        (identitiesResult.data ?? []) as { provider: string }[]
      ).some((identity) => identity.provider === "email")}
      lang={lang}
    />
  );
}
