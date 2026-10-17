import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Compass } from "lucide-react";
import { getAuthUser } from "@/server/auth/session";
import { buttonClass } from "@/components/ui/button";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { onboardingLibraryClass } from "@/features/auth/components/auth-ui";
import {
  pageHeadingClass,
  pageLeadClass,
} from "@/components/shared/page-sections";
import { BackloggdImportSettings } from "@/features/settings/components/backloggd-import-settings";
import { privatePageMetadata } from "@/server/seo/seo";
import { tri } from "@/shared/i18n/ui-text";
import { serverApi, settleServer } from "@/server/api/api-server";
import { hasLocale } from "@/shared/i18n/dictionaries";

export const metadata = privatePageMetadata;

/**
 * The step between having a name and having anything to look at.
 *
 * Nine accounts here picked a username and never added a single game, and four
 * of them had already uploaded an avatar or written a bio, people who meant
 * to stay. Onboarding was one screen, and it let out onto a home page whose
 * personal half is empty until a library exists: what you left unfinished,
 * what is queued, who plays what you play. All three render nothing.
 *
 * The Backloggd import already worked. It was in settings, four clicks from a
 * page nobody visits on their first day, which for the audience most likely
 * to be here (people who already keep a list somewhere else) is the shortest
 * path on the site and the best hidden.
 *
 * Skippable, and it says so plainly. A first-run screen that cannot be left is
 * worse than the empty home it is trying to prevent.

 */
export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login`);

  const [{ data: me }, { data: age }] = await Promise.all([
    settleServer(serverApi.get<{ owner: { username: string | null } }>("/me")),
    settleServer(
      serverApi.get<{ data: { birth_date: string | null } }>(
        "/account/birth-date",
      ),
    ),
  ]);
  const profile = me?.owner ?? null;
  // The steps that are actually required come first. This one is reachable
  // after onboarding is done, so it has to check rather than assume.
  if (!profile?.username || !age?.data.birth_date)
    redirect(`/${lang}/onboarding/username`);
  // Deliberately not redirected away once the library has games. The import
  // calls `router.refresh()` when it finishes, so a redirect on "you have
  // games now" would fire at exactly that moment and throw away the summary
  // of what came across, including the titles it could not match, which is
  // the part worth reading. Only the step before this one decides who is sent
  // here; arriving with a full library just means seeing the import tool.

  return (
    <main className={onboardingLibraryClass}>
      <header className="flex min-w-0 flex-col gap-2">
        <span className={eyebrowClass}>
          {tri(lang, "Último passo", "Last step", "Último paso")}
        </span>
        <h1 className={pageHeadingClass}>
          {tri(
            lang,
            "Traga sua biblioteca",
            "Bring your library",
            "Trae tu biblioteca",
          )}
        </h1>
        <p className={pageLeadClass}>
          {tri(
            lang,
            "O uloggd fica útil quando sabe o que você joga: o que ficou pela metade, o que está na fila e quem tem o seu gosto. Se você já guarda uma lista no Backloggd, isso leva um minuto.",
            "uloggd becomes useful once it knows what you play: what you left half-finished, what is queued, and who shares your taste. If you already keep a list on Backloggd, this takes a minute.",
            "uloggd se vuelve útil cuando sabe qué juegas: lo que quedó a medias, lo que está en cola y quién comparte tu gusto. Si ya guardas una lista en Backloggd, esto lleva un minuto.",
          )}
        </p>
      </header>

      <BackloggdImportSettings lang={lang} username={profile.username} />

      {/* The way out, and deliberately not a quiet footnote: a first-run
          screen that looks compulsory is one people abandon the tab on. */}
      <footer className="flex flex-wrap items-center justify-between gap-3">
        <Link className={buttonClass()} href={`/${lang}/search`} data-ui>
          <Compass size={16} aria-hidden />
          {tri(
            lang,
            "Prefiro escolher no catálogo",
            "I would rather pick from the catalog",
            "Prefiero elegir del catálogo",
          )}
        </Link>
        <Link
          className={buttonClass({ className: "text-dim" })}
          href={`/${lang}`}
          data-ui
        >
          {tri(lang, "Pular por agora", "Skip for now", "Omitir por ahora")}
          <ArrowRight size={15} aria-hidden />
        </Link>
      </footer>
    </main>
  );
}
