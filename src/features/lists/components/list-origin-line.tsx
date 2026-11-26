import Link from "next/link";
import { Copy } from "lucide-react";
import type { ListOrigin } from "@/features/activity/content-types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Under the author of a copy: the list it was duplicated from, with a way
 * to it. The answer says so only while the reader may still see the
 * original, and never on a copy of its owner's own list (`duplicated_from`
 * is null then, and absent from a replica that predates it), so this draws
 * nothing in all those cases.
 *
 * Small and dim like the collaborators' line under it, the original's
 * author in the same white as their names. One line: a long username is
 * cut rather than pushing the header sideways on a phone.
 */
export function ListOriginLine({
  origin,
  lang,
}: {
  origin: ListOrigin | null | undefined;
  lang: UiLang;
}) {
  if (!origin?.public_id || !origin.owner?.username) return null;
  return (
    <div className="mt-2 flex max-w-full min-w-0 items-center gap-2 text-12 text-dim">
      <Copy size={13} className="flex-none text-muted" aria-hidden />
      <Link
        href={`/${lang}/lists/${origin.public_id}`}
        className="group min-w-0 truncate text-dim no-underline underline-offset-3 transition-colors duration-(--motion-instant) hover:text-brand-bright hover:underline focus-visible:text-brand-bright focus-visible:underline"
        data-list-origin
      >
        {tri(
          lang,
          "Baseada na lista de ",
          "Based on ",
          "Basada en la lista de ",
        )}
        <span className="font-semibold text-fg group-hover:text-brand-bright group-focus-visible:text-brand-bright">
          @{origin.owner.username}
        </span>
        {tri(lang, "", "'s list", "")}
      </Link>
    </div>
  );
}
