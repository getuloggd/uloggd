import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The way back from any page that belongs to a profile: reviews, lists,
 * screenshots, awards, the library, connections, stats, the year, the
 * wallet. One component so it reads, sits and behaves the same on every one
 * of them; stats used to say "@name" with a smaller arrow, and awards had
 * none at all.
 */
export function ProfileBackLink({
  lang,
  username,
}: {
  lang: UiLang;
  username: string;
}) {
  return (
    <Link
      prefetch={false}
      className="page-back-link"
      href={`/${lang}/u/${username}`}
    >
      <ArrowLeft size={15} aria-hidden /> {uiText(lang).backToProfile}
    </Link>
  );
}
