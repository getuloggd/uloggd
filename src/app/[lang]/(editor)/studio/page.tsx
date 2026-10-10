import type { Metadata } from "next";
import { X } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { secondaryActionClass } from "@/components/shared/page-sections";
import { ReloadError } from "@/components/ui/reload-error";
import type { AccountProfile } from "@/features/auth/account-types";
import {
  profileBundleRequests,
  shapeProfileBundle,
} from "@/features/profile/layout/block-data";
import type {
  ProfileSummary,
  ProfileWallet,
} from "@/features/profile/profile-types";
import type { ProfileSocial } from "@/features/profile/profile-social-types";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { exitEditorText } from "@/features/profile/studio/studio-text";
import { StudioWorkspace } from "@/features/profile/studio/studio-workspace";
import type { StudioInitial } from "@/features/profile/studio/use-studio";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import "@/features/profile/styles/profile.css";

type Params = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { lang } = await params;
  return {
    ...privatePageMetadata,
    title: hasLocale(lang)
      ? tri(lang, "Studio do perfil", "Profile Studio", "Studio del perfil")
      : undefined,
  };
}

/**
 * `/studio`: where the owner composes their profile, full screen in the
 * editor's frame (`(editor)/layout.tsx`) rather than inside the site's shell.
 *
 * Theirs alone, so a visitor is sent to sign in and comes back here. The
 * server reads the owner's layout state and, with the same reads the public
 * profile makes, everything about the profile its blocks share (the profile,
 * its counts, the social state, the level), so the canvas opens on the real
 * page instead of placeholders. Each block's own data is read by the canvas,
 * which only this route loads.
 */
export default async function StudioPage({ params }: Params) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=/${lang}/studio`);
  const [layout, account] = await Promise.all([
    settleServer(serverApi.get<{ data: StudioInitial }>("/profile/layout")),
    settleServer(serverApi.get<{ data: AccountProfile }>("/profile")),
  ]);
  if (account.data && !account.data.data?.username)
    redirect(`/${lang}/onboarding/username`);
  const username = account.data?.data.username;
  const requests = username ? profileBundleRequests(username) : null;
  const [profile, details] = await Promise.all([
    username ? getPublicProfile(username) : null,
    requests
      ? settleServer(
          Promise.all([
            serverApi.get<{ data: ProfileSummary }>(requests.summary.path),
            serverApi.get<ProfileSocial>(requests.social.path),
            serverApi.get<ProfileWallet>(requests.minerals.path),
          ]),
        )
      : null,
  ]);
  if (!layout.data || !username || !profile?.data || !details?.data)
    return (
      // Outside the site's shell there is no sidebar to leave by, so the
      // failure keeps the editor's own way out.
      <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6">
        <ReloadError lang={lang} />
        <Link
          href={
            username ? `/${lang}/u/${encodeURIComponent(username)}` : `/${lang}`
          }
          data-ui
          className={secondaryActionClass}
        >
          <X size={15} aria-hidden />
          {exitEditorText(lang)}
        </Link>
      </main>
    );
  const [summary, social, minerals] = details.data;
  const bundle = shapeProfileBundle(
    { profile, summary, social, minerals },
    user.id,
  );
  return (
    <StudioWorkspace
      initial={layout.data.data}
      lang={lang}
      username={username}
      bundle={bundle}
    />
  );
}
