"use client";

import { XboxIcon } from "@/components/shared/provider-icons";
import { Tooltip } from "@/components/ui/tooltip";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * "Playing X right now" on Xbox, beside the handle, the same quiet chip as
 * Steam's (SteamPlayingCard says why it is a chip). It opens the player's
 * page on Xbox.com, which is also where the profile's Xbox icon goes: Xbox
 * has no public store page per title id to send it to.
 */
export function XboxPlayingCard({
  game,
  gamertag,
  lang,
}: {
  game: string;
  gamertag: string;
  lang: UiLang;
}) {
  const playing = uiText(lang).playing;
  return (
    <Tooltip label={`${playing} ${game}`}>
      <a
        className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border border-[#107c10]/40 bg-[#107c10]/10 py-0.75 pr-2.5 pl-1 text-11 leading-snug text-dim no-underline transition-colors hover:border-[#107c10]/70 hover:bg-[#107c10]/20 hover:text-fg"
        href={`https://www.xbox.com/play/user/${encodeURIComponent(gamertag)}`}
        target="_blank"
        rel="noreferrer"
        data-xbox-playing
      >
        <span
          className="grid size-5 flex-none place-items-center rounded-full bg-[#107c10] text-[#ffffff]"
          aria-hidden
        >
          <XboxIcon size={11} />
        </span>
        <span className="flex min-w-0 items-baseline gap-1.25">
          <span className="flex-none text-muted">{playing}</span>
          <strong className="min-w-0 truncate font-semibold text-inherit">
            {game}
          </strong>
        </span>
      </a>
    </Tooltip>
  );
}
