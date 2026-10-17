import Link from "next/link";
import type { ReactNode } from "react";
import { LayoutTemplate, Settings, Trophy } from "lucide-react";
import { FaInstagram, FaXTwitter, FaYoutube } from "react-icons/fa6";
import { SteamIcon, TwitchIcon } from "@/components/shared/provider-icons";
import { FollowButton } from "@/features/connections/components/follow-button";
import { ProfileActions } from "@/features/profile/components/profile-actions";
import { SendMinerals } from "@/features/wallet/components/send-minerals";
import type { PublicProfile } from "@/features/profile/profile-types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { ProfileBundle } from "@/features/profile/layout/block-data";

/**
 * The heading over a part of the profile, the one every section of it has
 * always worn, with an optional link at the end of the row ("Ver todas").
 */
export function BlockTitle({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="social-section-title">
      <div className="min-w-0">
        <h2 className="truncate">{title}</h2>
      </div>
      {action}
    </div>
  );
}

/** The owner's title, or the block's own name when they left it blank. */
export function titleOr(title: string, fallback: string) {
  return title.trim() || fallback;
}

export type SocialNetwork = {
  network: "youtube" | "instagram" | "twitter" | "twitch" | "steam";
  name: string;
  href: string;
  handle: string;
  icon: ReactNode;
};

/** A row's `justify-content` for a block's alignment. */
const ROW_ALIGN = { start: "flex-start", center: "center", end: "flex-end" };

/**
 * The networks the profile published, in the order the header shows them.
 * Their marks are sized in rem (19px and so on at the usual root), like the
 * rows they sit in, so a canvas that scales its blocks from a reference in
 * rem keeps them in proportion at a reader's larger text size.
 */
export function socialNetworks(profile: PublicProfile): SocialNetwork[] {
  const links: SocialNetwork[] = [];
  if (profile.youtube_username)
    links.push({
      network: "youtube",
      name: "YouTube",
      href: `https://youtube.com/@${profile.youtube_username}`,
      handle: `@${profile.youtube_username}`,
      icon: <FaYoutube size="1.1875rem" aria-hidden />,
    });
  if (profile.instagram_username)
    links.push({
      network: "instagram",
      name: "Instagram",
      href: `https://instagram.com/${profile.instagram_username}`,
      handle: `@${profile.instagram_username}`,
      icon: <FaInstagram size="1.1875rem" aria-hidden />,
    });
  if (profile.twitter_username)
    links.push({
      network: "twitter",
      name: "Twitter / X",
      href: `https://x.com/${profile.twitter_username}`,
      handle: `@${profile.twitter_username}`,
      icon: <FaXTwitter size="1.125rem" aria-hidden />,
    });
  if (profile.twitch_username)
    links.push({
      network: "twitch",
      name: "Twitch",
      href: `https://twitch.tv/${profile.twitch_username}`,
      handle: profile.twitch_username,
      icon: <TwitchIcon size="1.0625rem" aria-hidden />,
    });
  if (profile.steam_id)
    links.push({
      network: "steam",
      name: "Steam",
      href: `https://steamcommunity.com/profiles/${profile.steam_id}`,
      handle: profile.steam_username ?? profile.steam_id,
      icon: <SteamIcon size="1.125rem" aria-hidden />,
    });
  return links;
}

/** The row of brand-coloured squares the header has always had. */
export function SocialIcons({
  profile,
  lang,
  flush,
  label,
  align,
}: {
  profile: PublicProfile;
  lang: UiLang;
  /**
   * Without the space the header's rule puts above the row, for a row that
   * sits inside another one. Inline because that rule is unlayered.
   */
  flush?: boolean;
  /** The landmark's name, when the header's own row may share the page. */
  label?: string;
  /** Where the row lines up, in a canvas; inline because the row's rule is unlayered. */
  align?: "start" | "center" | "end";
}) {
  const links = socialNetworks(profile);
  if (!links.length) return null;
  return (
    <nav
      className="profile-social-links"
      style={
        flush || align
          ? {
              ...(flush && { marginTop: 0 }),
              ...(align && { justifyContent: ROW_ALIGN[align] }),
            }
          : undefined
      }
      aria-label={
        label ?? tri(lang, "Redes sociais", "Social networks", "Redes sociales")
      }
    >
      {links.map((link) => (
        <a
          key={link.network}
          data-network={link.network}
          href={link.href}
          target="_blank"
          rel="noreferrer"
          aria-label={`${link.name} · ${link.handle}`}
        >
          {link.icon}
        </a>
      ))}
    </nav>
  );
}

/**
 * Two of the header's buttons that stay together when the row wraps. Four
 * buttons do not fit a phone's row, and wrapping one at a time left the last
 * ("Personalizar", "Enviar minérios") alone on a second row; in pairs it is
 * two and two. `justify-[inherit]` keeps a pair that wraps inside itself on
 * the row's side, and a pair with nothing in it (the follow button signed
 * out) takes no room. `ProfileActionsPlaceholder` draws the same pairs.
 */
export const PROFILE_ACTION_PAIR =
  "flex min-w-0 flex-wrap items-center justify-[inherit] gap-2 empty:hidden";

/**
 * What a visitor can do here: the more menu (block, report), the awards, and
 * either editing and customizing the profile or following and sending
 * minerals. The header
 * always carries these, whatever its variant, which is why it cannot be
 * removed from a layout.
 */
export function IdentityActions({
  bundle,
  lang,
}: {
  bundle: ProfileBundle;
  lang: UiLang;
}) {
  const { profile, viewerId } = bundle;
  const name = profile.display_name || `@${profile.username}`;
  return (
    <>
      <div className={PROFILE_ACTION_PAIR}>
        <ProfileActions
          profileId={profile.id}
          viewerId={viewerId}
          username={profile.username}
          lang={lang}
          viewerBlocked={bundle.viewerBlocked}
          blockedByTarget={bundle.blockedByTarget}
        />
        <Link
          className="profile-edit-link"
          href={`/${lang}/awards/${encodeURIComponent(profile.username)}`}
        >
          <Trophy size={15} />
          {tri(lang, "Premiações", "Awards", "Premios")}
        </Link>
      </div>
      {/* In the studio the owner is already editing; these two would leave
          it. */}
      {bundle.isOwner && !bundle.inStudio ? (
        <div className={PROFILE_ACTION_PAIR}>
          <Link
            className="profile-edit-link"
            href={`/${lang}/settings?tab=profile`}
          >
            <Settings size={15} />{" "}
            {tri(lang, "Editar perfil", "Edit profile", "Editar perfil")}
          </Link>
          {/* The page's composition is edited in the Studio, apart from the
              profile's details, so it is its own way in. */}
          <Link className="profile-edit-link" href={`/${lang}/studio`}>
            <LayoutTemplate size={15} />{" "}
            {tri(lang, "Personalizar", "Customize", "Personalizar")}
          </Link>
        </div>
      ) : !bundle.isOwner && !bundle.interactionBlocked ? (
        <div className={PROFILE_ACTION_PAIR}>
          <FollowButton
            viewerId={viewerId}
            profileId={profile.id}
            username={profile.username}
            initial={bundle.summary.viewer_follows}
            mutualRecent={bundle.social.recent_mutual}
            profileName={name}
            lang={lang}
          />
          {/* Only on somebody else's profile, and only for a signed-in
              viewer: there is nobody to send to otherwise. The wallet passed
              in is the sender's, for the ceilings on the steppers; the
              database checks every amount again. */}
          {viewerId && (
            <SendMinerals
              lang={lang}
              recipientUsername={profile.username}
              recipientName={name}
              wallet={bundle.social.viewer_wallet}
            />
          )}
        </div>
      ) : null}
    </>
  );
}
