import { getMediaUrl } from "@/features/media/media-url";
import type { Metadata } from "next";
import { Ban } from "lucide-react";
import { notFound, redirect } from "next/navigation";
import { Suspense, type CSSProperties } from "react";
import {
  SteamPlayingPresence,
  XboxPlayingPresence,
  TwitchLivePresence,
} from "@/features/profile/components/profile-presence";
import { RecordView } from "@/features/games/components/record-view";
import { ClaimMinerals } from "@/features/wallet/components/claim-minerals";
import { RelativeTime } from "@/components/shared/relative-time";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { readProfileLayout } from "@/features/profile/server/profile-layout-data";
import { ProfileLayoutRenderer } from "@/features/profile/components/layout/profile-layout-renderer";
import {
  profileBundleRequests,
  shapeProfileBundle,
} from "@/features/profile/layout/block-data";
import {
  layoutOwnsPageBanner,
  layoutPageStyle,
} from "@/features/profile/components/layout/layout-grid";
import type {
  ProfileSummary,
  ProfileWallet,
} from "@/features/profile/profile-types";
import type { ProfileSocial } from "@/features/profile/profile-social-types";
import { jsonLd, socialMetadata, SITE_URL } from "@/server/seo/seo";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import "@/features/profile/styles/profile.css";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cssUrl } from "@/shared/utils/css-url";

type Props = PageProps<"/[lang]/u/[username]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, username } = await params;
  if (!hasLocale(lang)) return {};
  const response = await getPublicProfile(username);
  const profile = response?.data;
  if (!profile?.username)
    return {
      title: tri(
        lang,
        "Perfil não encontrado",
        "Profile not found",
        "Perfil no encontrado",
      ),
    };
  // Nothing about a suspended account should reach link previews or search.
  const suspension = response?.suspension;
  if (suspension?.length)
    return {
      title: tri(
        lang,
        "Conta suspensa",
        "Account suspended",
        "Cuenta suspendida",
      ),
      robots: { index: false, follow: false },
    };
  const name = profile.display_name || `@${profile.username}`;
  // The bio's words, not its Markdown: a link preview draws no `**`. Read
  // whole, then cut by characters, so no emoji is split.
  const description =
    Array.from(markdownPlainText(profile.bio, "bio")).slice(0, 180).join("") ||
    tri(
      lang,
      `Veja a biblioteca, avaliações e jornada de @${profile.username} no uloggd.`,
      `See @${profile.username}'s library, reviews, and gaming journey on uloggd.`,
      `Mira la biblioteca, las reseñas y el recorrido de @${profile.username} en uloggd.`,
    );
  return {
    title: name,
    description,
    ...socialMetadata({
      lang,
      path: `/u/${profile.username}`,
      title: name,
      description,
      type: "profile",
      image: null,
      // The colocated generated card is always 1200x630, with the uploaded
      // banner as atmosphere and the avatar as identity when available.
      largeImage: true,
    }),
  };
}

function SuspendedProfile({
  lang,
  username,
  until,
}: {
  lang: UiLang;
  username: string;
  until: string | null;
}) {
  const pt = lang === "pt-BR";
  return (
    // Not `profile-page`: that one pulls itself up under the header to sit
    // behind a banner, and with no banner to sit behind it dragged this card
    // off the top of the screen.
    <main className="profile-suspended-page">
      <section className="profile-suspended">
        <span aria-hidden>
          <Ban size={24} />
        </span>
        <h1>
          {tri(
            lang,
            "Conta suspensa",
            "Account suspended",
            "Cuenta suspendida",
          )}
        </h1>
        <p>
          {pt
            ? `O perfil de @${username} está indisponível porque a conta foi suspensa por violar as diretrizes do uloggd.`
            : `@${username}'s profile is unavailable because the account was suspended for breaking the uloggd guidelines.`}
        </p>
        {until && (
          <small>
            {tri(
              lang,
              "A suspensão termina ",
              "The suspension ends ",
              "La suspensión termina ",
            )}
            <RelativeTime value={until} lang={lang} />
          </small>
        )}
      </section>
    </main>
  );
}

export default async function ProfilePage({ params }: Props) {
  const { lang, username } = await params;
  if (!hasLocale(lang)) notFound();
  const profileRead = getPublicProfile(username);
  const requests = profileBundleRequests(username);
  // These resources resolve usernames themselves, so they can run before the
  // profile arrives, and so can the layout: one request for the published
  // document (or the default), already validated by the API.
  const details = settleServer(
    Promise.all([
      serverApi.get<{ data: ProfileSummary }>(requests.summary.path),
      serverApi.get<ProfileSocial>(requests.social.path),
      serverApi.get<ProfileWallet>(requests.minerals.path),
    ]),
  );
  const layoutRead = readProfileLayout(username);
  const [response, user] = await Promise.all([profileRead, getAuthUser()]);
  const profile = response?.data;
  if (!response || !profile?.username) notFound();
  if (profile.username.toLowerCase() !== username.toLowerCase())
    redirect(`/${lang}/u/${profile.username}`);
  if (response.suspension.length)
    return (
      <SuspendedProfile
        lang={lang}
        username={profile.username}
        until={response.suspension[0].banned_until}
      />
    );
  const [loaded, { layout, media }] = await Promise.all([details, layoutRead]);
  if (loaded.error) throw loaded.error;
  const [summary, social, minerals] = loaded.data!;
  const bundle = shapeProfileBundle(
    { profile: response, summary, social, minerals },
    user?.id ?? null,
  );
  const profileUrl = `${SITE_URL}/${lang}/u/${profile.username}`;
  // The banner is the page's own background only while the header that owns
  // it opens the page; anywhere else the header draws it in its own box.
  const ownsTop = layoutOwnsPageBanner(layout);
  const pageBanner =
    profile.banner_url && ownsTop
      ? cssUrl(getMediaUrl(profile.banner_url))
      : null;
  const name = profile.display_name || `@${profile.username}`;
  return (
    <main
      className="profile-page"
      data-context-kind="profile"
      data-context-title={profile.display_name || profile.username}
      data-context-href={`/${lang}/u/${profile.username}`}
      style={{
        ...layoutPageStyle(layout.page),
        // `profile-page` pulls itself up under the site header so the banner
        // can sit behind it. Without that header on top there is nothing to
        // sit behind, and the pull-up would put whatever opens the layout
        // under the site header. Inline: the rule is unlayered.
        ...(ownsTop ? {} : { marginTop: 0 }),
        ...(pageBanner
          ? ({
              "--profile-banner-image": pageBanner,
            } as CSSProperties)
          : {}),
      }}
      data-has-banner={Boolean(pageBanner) || undefined}
    >
      {/* Only on your own profile: it is the one page where finding out
          about a draw still owed belongs, and the claim is idempotent so a
          refresh shows nothing rather than paying twice. */}
      {bundle.isOwner && <ClaimMinerals />}
      {/* A private profile is described to a crawler as existing and nothing
          more. Public ones carry the fields a search result can use: who this
          is, and what they publish here. Organizations describe themselves as
          such, since a store indexed as a person is wrong in a way that
          outlives the page. */}
      {!profile.is_private && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={jsonLd({
            "@context": "https://schema.org",
            "@type": "ProfilePage",
            "@id": profileUrl,
            url: profileUrl,
            dateCreated: profile.created_at,
            inLanguage: lang,
            isPartOf: { "@id": `${SITE_URL}/#website` },
            mainEntity: {
              "@type": "Person",
              name: profile.display_name || `@${profile.username}`,
              alternateName: `@${profile.username}`,
              url: profileUrl,
              image: getMediaUrl(profile.avatar_url) ?? undefined,
              description: markdownPlainText(profile.bio, "bio") || undefined,
              // Only links the account itself published, which is what sameAs
              // is for: statements by this entity about where else it is.
              sameAs: [
                profile.youtube_username &&
                  `https://youtube.com/@${profile.youtube_username}`,
                profile.instagram_username &&
                  `https://instagram.com/${profile.instagram_username}`,
                profile.twitter_username &&
                  `https://x.com/${profile.twitter_username}`,
                profile.twitch_username &&
                  `https://twitch.tv/${profile.twitch_username}`,
                profile.steam_id &&
                  `https://steamcommunity.com/profiles/${profile.steam_id}`,
              ].filter(Boolean),
            },
          })}
        />
      )}
      {user && !bundle.isOwner && (
        <RecordView type="profile" profileId={profile.id} />
      )}
      <ProfileLayoutRenderer
        layout={layout}
        media={media}
        bundle={bundle}
        lang={lang}
        // Live presence asks Twitch, Steam and Xbox, so each is its own boundary
        // with nothing reserved: the profile never waits on a decoration.
        // Twitch is only asked when there is a channel and its owner agreed
        // to be surfaced.
        slots={{
          steam: (
            <Suspense fallback={null}>
              <SteamPlayingPresence
                steamId={profile.steam_id}
                visible={Boolean(profile.steam_playing_visible)}
                lang={lang}
              />
            </Suspense>
          ),
          xbox: profile.xbox_gamertag && profile.xbox_playing_visible && (
            <Suspense fallback={null}>
              <XboxPlayingPresence
                profileId={profile.id}
                gamertag={profile.xbox_gamertag}
                visible={Boolean(profile.xbox_playing_visible)}
                lang={lang}
              />
            </Suspense>
          ),
          twitch: profile.twitch_username && profile.twitch_live_visible && (
            <Suspense fallback={null}>
              <TwitchLivePresence
                username={profile.twitch_username}
                visible={Boolean(profile.twitch_live_visible)}
                name={name}
                lang={lang}
              />
            </Suspense>
          ),
        }}
      />
    </main>
  );
}
