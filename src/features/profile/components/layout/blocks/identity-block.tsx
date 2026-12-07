import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import { CalendarDays } from "lucide-react";
import { getMediaUrl } from "@/features/media/media-url";
import { avatarInitial } from "@/features/profile/avatar";
import { ProfileAvatarViewer } from "@/features/profile/components/profile-avatar-viewer";
import { AvatarFrame } from "@/features/shop/frames/avatar-frame";
import { isFrame } from "@/features/shop/shop-types";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import { RelativeTime } from "@/components/shared/relative-time";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import { statusPillClass } from "@/components/ui/status-pill";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { withEmoji } from "@/shared/text/emoji";
import { cn } from "@/shared/utils/utils";
import type { ProfileBundle } from "@/features/profile/layout/block-data";
import type { BlockSlots, BlockViewProps } from "../block-types";
import { IdentityActions, SocialIcons } from "./block-parts";

/**
 * The profile's header, in three shapes.
 *
 * hero is the header as it always was: the banner across the top, the avatar
 * overlapping it, the actions on the right. It needs the whole width, so in a
 * narrower column it is drawn as a card. card is a compact column for a
 * sidebar, the banner as a short cover. centered puts everything on one axis.
 *
 * Every shape carries the verified mark and the actions: the follow and
 * block controls live here, which is why the header is required.
 */
export function IdentityBlock(props: BlockViewProps<"identity">) {
  const variant = props.block.config.variant;
  if (variant === "hero" && props.placement.fullWidth)
    return <IdentityHero {...props} />;
  return <IdentityCompact {...props} centered={variant === "centered"} />;
}

/** Whether the page draws the banner behind its top, for `main`'s attributes. */
export function pageBannerUrl(bundle: ProfileBundle, banner: boolean) {
  return banner && bundle.profile.banner_url
    ? getMediaUrl(bundle.profile.banner_url)
    : null;
}

/**
 * Presence: Steam beside the handle (one short line about right now) and the
 * Twitch card under the header. Hidden when either side blocked the other,
 * along with everything else this account would be telling the viewer (the
 * achievements strip included).
 */
function presence(bundle: ProfileBundle, slots: BlockSlots | undefined) {
  return bundle.interactionBlocked ? {} : (slots ?? {});
}

function NameRow({
  bundle,
  lang,
  compact,
}: {
  bundle: ProfileBundle;
  lang: UiLang;
  /** The compact shapes size the row themselves; the hero keeps its rules. */
  compact?: { centered: boolean };
}) {
  const { profile } = bundle;
  return (
    // The row carries the name's size so the marks, sized in em, match it.
    <div
      className={
        compact
          ? cn(
              "flex min-w-0 items-center gap-1.5 text-20",
              compact.centered && "justify-center",
            )
          : "profile-verified-title"
      }
    >
      <h1
        className={
          compact
            ? "min-w-0 truncate text-20 font-semibold tracking-tight text-fg"
            : undefined
        }
      >
        {withEmoji(profile.display_name) || `@${profile.username}`}
      </h1>
      {profile.verified && <VerifiedBadge lang={lang} profileId={profile.id} />}
    </div>
  );
}

/**
 * "Segue você", beside the handle, when this account follows whoever is
 * reading: the same words a followers list uses for the same fact. Never on
 * your own profile, where it could only be about yourself.
 */
export function FollowsYou({
  bundle,
  lang,
  className,
}: {
  bundle: ProfileBundle;
  lang: UiLang;
  className?: string;
}) {
  if (bundle.isOwner || !bundle.summary.follows_viewer) return null;
  return (
    <span className={statusPillClass({ className })}>
      {tri(lang, "Segue você", "Follows you", "Te sigue")}
    </span>
  );
}

function Connections({
  bundle,
  lang,
  className,
}: {
  bundle: ProfileBundle;
  lang: UiLang;
  className?: string;
}) {
  const t = uiText(lang);
  const base = `/${lang}/u/${bundle.profile.username}/connections`;
  return (
    <div
      className={cn("profile-connections-summary", className)}
      aria-label={t.connections}
    >
      <Link href={`${base}?tab=following`}>
        <strong>{bundle.summary.following ?? 0}</strong>
        <span>{t.following}</span>
      </Link>
      <Link href={`${base}?tab=followers`}>
        <strong>{bundle.summary.followers ?? 0}</strong>
        <span>{t.followers}</span>
      </Link>
    </div>
  );
}

function Joined({ bundle, lang }: { bundle: ProfileBundle; lang: UiLang }) {
  return (
    <p className="profile-joined">
      <CalendarDays size={13} />
      {/* One span, so the words are separated by ordinary spaces. As loose
          children of the flex row, each word was its own flex item and
          picked up the 6px gap between every pair. */}
      <span>
        {tri(lang, "Entrou", "Joined", "Se unió")}{" "}
        <RelativeTime value={bundle.profile.created_at} lang={lang} />
      </span>
    </p>
  );
}

/**
 * The achievements strip (`AchievementsStrip`), handed in by whoever reads
 * it: the public renderer in a boundary of its own, so the header never
 * waits on the badges, and the canvas from its session's answers. Until it
 * arrives, and on a profile with nothing to show, the box is empty and
 * hidden, so it leaves no gap. `data-centered` centres the strip's rows.
 */
function AchievementsSlot({
  achievements,
  centered = false,
  className,
}: {
  achievements?: BlockSlots["achievements"];
  centered?: boolean;
  className?: string;
}) {
  return achievements ? (
    <div
      data-centered={centered || undefined}
      className={cn("min-w-0 max-w-full empty:hidden", className)}
    >
      {achievements}
    </div>
  ) : null;
}

/** The Twitch card, when the owner is live, with the room it always had. */
function TwitchSlot({
  twitch,
  className = "mt-7.5",
}: {
  twitch?: BlockSlots["twitch"];
  className?: string;
}) {
  return twitch ? (
    <div className={cn("w-full min-w-0 empty:hidden", className)}>{twitch}</div>
  ) : null;
}

/**
 * The header as it always was. Moved here from the page with its classes
 * (profile.css owns how it looks); only the case without a banner is new,
 * and it cancels the overlap the banner needs with inline styles, because the
 * rules that pull the header up are unlayered and would beat a utility.
 */
function IdentityHero({
  block,
  bundle,
  lang,
  placement,
  slots,
}: BlockViewProps<"identity">) {
  const { profile } = bundle;
  const config = block.config;
  const live = presence(bundle, slots);
  const name = profile.display_name || profile.username;
  const bannerUrl = pageBannerUrl(bundle, config.banner);
  const flat: CSSProperties | undefined = config.banner
    ? undefined
    : { marginTop: 0, paddingTop: 0 };
  return (
    <>
      {config.banner &&
        (placement.pageBanner ? (
          // On top of the page the picture is the page's own background
          // (`main[data-has-banner]::before`); this box holds its place and
          // the button that opens it.
          <div className="profile-banner" data-empty={!bannerUrl || undefined}>
            {bannerUrl && (
              <ProfileAvatarViewer
                url={bannerUrl}
                name={name}
                username={profile.username}
                lang={lang}
                kind="banner"
              />
            )}
          </div>
        ) : (
          // Further down the page there is no page background to use, so the
          // picture is drawn in the box, inside the column rather than out to
          // the page's edges, fading into the page the same way.
          <div className="relative aspect-8/3 overflow-hidden rounded-12 bg-brand-wash">
            {bannerUrl && (
              <>
                <Image
                  src={bannerUrl}
                  alt=""
                  fill
                  sizes="100vw"
                  unoptimized
                  className="object-cover"
                />
                <ProfileAvatarViewer
                  url={bannerUrl}
                  name={name}
                  username={profile.username}
                  lang={lang}
                  kind="banner"
                />
              </>
            )}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-linear-to-b from-transparent from-50% to-canvas"
            />
          </div>
        ))}
      <header className="profile-header" data-context-actions style={flat}>
        {/* A frame spills 19% past the avatar; on a phone, where the header
            has no padding of its own, it is moved in so none of it is cut. */}
        <div
          className={cn(
            "profile-avatar-anchor",
            isFrame(profile.avatar_frame) && "max-[620px]:ms-1.5",
          )}
          style={flat}
        >
          {profile.thought && (
            <div className="profile-thought-bubble [--thought-fill:black] [[data-theme=light]_&]:[--thought-fill:white]">
              {/* The bubble's own look, carried here: the stylesheet's rule
                  for its paragraph skips a rich text. */}
              <RichText
                text={profile.thought}
                dialect="thought"
                lang={lang}
                className="text-11 leading-[1.45] font-[520] text-balance wrap-anywhere"
              />
              {/* A thought, not a speech: two puffs trail down to the
                  avatar instead of a pointed tail, in the bubble's own
                  fill and line. The larger one is joined to the bubble,
                  over its edge, with no line of its own on top, so the two
                  read as one outline; only the smaller one floats free
                  (the owner, 2026-10-25). */}
              <span
                aria-hidden
                className="absolute -bottom-3 left-4 size-3.5 rounded-full border border-(--thought-line) border-t-transparent bg-(--thought-fill)"
              />
              <span
                aria-hidden
                className="absolute -bottom-5 left-1.5 size-1.5 rounded-full border border-(--thought-line) bg-(--thought-fill)"
              />
            </div>
          )}
          {profile.avatar_url ? (
            <ProfileAvatarViewer
              url={getMediaUrl(profile.avatar_url)}
              name={name}
              username={profile.username}
              lang={lang}
            />
          ) : (
            <div className="profile-avatar">{avatarInitial(profile)}</div>
          )}
          {isFrame(profile.avatar_frame) && (
            <AvatarFrame
              frame={profile.avatar_frame}
              px={112}
              motion="ambient"
            />
          )}
        </div>
        <div className="profile-identity" style={flat}>
          <div className="profile-title-row">
            <div>
              <NameRow bundle={bundle} lang={lang} />
              <div className="profile-meta-row">
                {/* Inside the handle's line, so it stays beside it when the
                    phone stacks this row one item per line. */}
                <p className="profile-handle">
                  @{profile.username}
                  {profile.pronouns ? ` · ${profile.pronouns}` : ""}
                  <FollowsYou bundle={bundle} lang={lang} className="ml-2" />
                </p>
                <Joined bundle={bundle} lang={lang} />
                {live.steam}
                {live.xbox}
              </div>
            </div>
          </div>
          {/* Its own row under the name, the whole width on a phone, where
              this box is the header's grid and the row gap spaces it. */}
          <AchievementsSlot
            achievements={live.achievements}
            className="col-span-full mt-2.5 max-[620px]:mt-0 @max-[30rem]/block:mt-0"
          />
          {config.bio && profile.bio && (
            <RichText
              text={profile.bio}
              dialect="bio"
              lang={lang}
              className="profile-bio"
            />
          )}
          {config.connections && <Connections bundle={bundle} lang={lang} />}
          <div
            className="profile-action-cluster"
            style={config.banner ? undefined : { top: 0 }}
          >
            {config.social && <SocialIcons profile={profile} lang={lang} />}
            <IdentityActions bundle={bundle} lang={lang} />
          </div>
        </div>
      </header>
      <TwitchSlot twitch={live.twitch} />
    </>
  );
}

/**
 * card and centered: written in utilities, sized by the block's own width
 * rather than the window, so they hold together in a quarter of the page.
 */
function IdentityCompact({
  block,
  bundle,
  lang,
  slots,
  centered,
}: BlockViewProps<"identity"> & { centered: boolean }) {
  const { profile } = bundle;
  const config = block.config;
  const live = presence(bundle, slots);
  const name = profile.display_name || profile.username;
  const bannerUrl = pageBannerUrl(bundle, config.banner);
  return (
    <header
      className={cn(
        "flex min-w-0 flex-col",
        !centered && "overflow-hidden rounded-12 border border-line bg-panel",
      )}
      data-context-actions
    >
      {config.banner && (
        <div
          className={cn(
            "relative w-full overflow-hidden bg-brand-wash",
            bannerUrl ? "aspect-3/1" : "h-16",
            centered && "rounded-12",
          )}
        >
          {bannerUrl && (
            <>
              <Image
                src={bannerUrl}
                alt=""
                fill
                sizes="(max-width: 620px) 100vw, 50vw"
                unoptimized
                className="object-cover"
              />
              <ProfileAvatarViewer
                url={bannerUrl}
                name={name}
                username={profile.username}
                lang={lang}
                kind="banner"
              />
            </>
          )}
        </div>
      )}
      <div
        className={cn(
          "flex min-w-0 flex-col gap-3",
          centered ? "items-center text-center" : "p-4 @md/block:p-5",
        )}
      >
        <span
          className={cn(
            "relative grid size-20 flex-none place-items-center rounded-full bg-raised text-20 font-semibold text-fg",
            config.banner && "-mt-14 ring-4",
            config.banner && (centered ? "ring-canvas" : "ring-panel"),
          )}
        >
          {profile.avatar_url ? (
            <Image
              src={getMediaUrl(profile.avatar_url)}
              alt=""
              fill
              sizes="80px"
              unoptimized
              className="rounded-full object-cover"
            />
          ) : (
            avatarInitial(profile)
          )}
          {isFrame(profile.avatar_frame) && (
            <AvatarFrame
              frame={profile.avatar_frame}
              px={80}
              motion="ambient"
            />
          )}
        </span>
        <div className="flex min-w-0 max-w-full flex-col gap-1">
          <NameRow bundle={bundle} lang={lang} compact={{ centered }} />
          {/* The handle gives way to the chip: a long one is cut short
              rather than pushing "Segue você" out of the card. */}
          <div
            className={cn(
              "flex min-w-0 items-center gap-2",
              centered && "justify-center",
            )}
          >
            <p className="min-w-0 truncate text-11 text-muted">
              @{profile.username}
              {profile.pronouns ? ` · ${profile.pronouns}` : ""}
            </p>
            <FollowsYou bundle={bundle} lang={lang} />
          </div>
          <div
            className={cn(
              "flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1",
              centered && "justify-center",
            )}
          >
            <Joined bundle={bundle} lang={lang} />
            {live.steam}
            {live.xbox}
          </div>
        </div>
        <AchievementsSlot
          achievements={live.achievements}
          centered={centered}
        />
        {profile.thought && (
          <RichText
            text={profile.thought}
            dialect="thought"
            lang={lang}
            className="max-w-full rounded-10 border border-line bg-raised px-3 py-2 text-11 font-medium text-fg"
          />
        )}
        {config.bio && profile.bio && (
          <RichText
            text={profile.bio}
            dialect="bio"
            lang={lang}
            className="max-w-160 text-13 leading-normal text-dim"
          />
        )}
        {config.connections && (
          <Connections
            bundle={bundle}
            lang={lang}
            className={centered ? "justify-center" : undefined}
          />
        )}
        <div
          className={cn(
            "flex min-w-0 flex-wrap items-center gap-2",
            centered && "justify-center",
          )}
        >
          {config.social && <SocialIcons profile={profile} lang={lang} flush />}
          <IdentityActions bundle={bundle} lang={lang} />
        </div>
        <TwitchSlot twitch={live.twitch} className="" />
      </div>
    </header>
  );
}
