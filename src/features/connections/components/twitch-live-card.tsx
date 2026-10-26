"use client";

import { motion } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import { Eye, Radio } from "lucide-react";
import { TwitchIcon } from "@/components/shared/provider-icons";
import { RelativeTime } from "@/components/shared/relative-time";
import type { TwitchStream } from "@/integrations/twitch/twitch";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The stream card on a profile, shown only while the channel is actually live.
 *
 * A link out rather than an embedded player. Twitch's player autoplays with
 * sound and loads a third-party frame that watches whoever opens the page, and
 * a profile is not a place anyone expects either. Someone who wants to watch is
 * one click away and arrives on Twitch, where their account and their chat are.
 */
export function TwitchLiveCard({
  stream,
  name,
  lang,
}: {
  stream: TwitchStream;
  /** Whose profile this is, so the heading reads as a person, not a channel. */
  name: string;
  lang: UiLang;
}) {
  const still = useStill();
  // No entrance: the card comes with the profile page, and a page never fades
  // in. Motion wrote its starting frame into the server's HTML, so the card
  // arrived transparent and rose into place as the page hydrated.
  return (
    <a
      className="twitch-live-card"
      href={`https://twitch.tv/${stream.login}`}
      target="_blank"
      rel="noreferrer"
    >
      <span className="twitch-live-thumb">
        {stream.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={stream.thumbnailUrl}
            alt=""
            loading="lazy"
            decoding="async"
          />
        ) : (
          <TwitchIcon size={28} aria-hidden />
        )}
        <span className="twitch-live-badge">
          {/* The dot is the only thing on the card that moves. It said it
              stopped for anyone who asked for less motion, and nothing here
              was reading the preference, so it never did. */}
          <motion.i
            aria-hidden
            animate={still ? { opacity: 1 } : { opacity: [1, 0.35, 1] }}
            transition={
              still
                ? { duration: 0 }
                : { duration: 1.8, repeat: Infinity, ease: "easeInOut" }
            }
          />
          {tri(lang, "AO VIVO", "LIVE", "EN VIVO")}
        </span>
      </span>
      <span className="twitch-live-body">
        <strong className="twitch-live-heading">
          <Radio size={14} aria-hidden />
          {/* "Ao vivo" is said once, by the badge on the picture. */}
          {tri(
            lang,
            `${name} na Twitch`,
            `${name} on Twitch`,
            `${name} en Twitch`,
          )}
        </strong>
        <span className="twitch-live-title">
          {stream.title ||
            tri(
              lang,
              "Transmissão ao vivo",
              "Live stream",
              "Transmisión en vivo",
            )}
        </span>
        <span className="twitch-live-meta">
          {stream.gameName && <b>{stream.gameName}</b>}
          <span>
            <Eye size={13} aria-hidden />
            {new Intl.NumberFormat(lang).format(stream.viewers)}
          </span>
          {/* The same clock the rest of the site tells time with, and it keeps
              ticking while the page stays open. */}
          <RelativeTime value={stream.startedAt} lang={lang} />
        </span>
      </span>
    </a>
  );
}
