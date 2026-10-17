import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { EyeOff, Gamepad2, ImagePlus, Images } from "lucide-react";
import {
  WorkspaceHero,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { primaryActionClass } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";
import { ShotsGallery } from "@/features/screenshots/components/shots-gallery";
import { ProfileSummaryCount } from "@/features/profile/components/profile-summary-count";
import { socialMetadata } from "@/server/seo/seo";
import { getAuthUser } from "@/server/auth/session";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { hasLocale, resolveLocale } from "@/shared/i18n/dictionaries";
import "@/features/profile/styles/profile.css";

type Props = {
  params: Promise<{ lang: string; username: string }>;
  searchParams: Promise<{
    page?: string;
    q?: string;
    spoilers?: string;
    sort?: string;
    game?: string;
  }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, username } = await params;
  if (!hasLocale(lang)) return {};
  const profile = (await getPublicProfile(username))?.data;
  if (!profile?.username) return {};
  const name = profile.display_name || `@${profile.username}`;
  const description = tri(
    lang,
    `As capturas que @${profile.username} publicou no uloggd.`,
    `The screenshots @${profile.username} has published on uloggd.`,
    `Las capturas que @${profile.username} ha publicado en uloggd.`,
  );
  const title = tri(
    lang,
    `Capturas de ${name}`,
    `${name}'s screenshots`,
    `Capturas de ${name}`,
  );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/shots/${profile.username}`,
      title,
      description,
      type: "profile",
      // The card beside this page (opengraph-image.tsx) answers, not the
      // site-wide fallback.
      image: null,
    }),
  };
}

export default async function ScreenshotsGalleryPage({ params }: Props) {
  // The filters live in the URL and the gallery reads them itself, so this no
  // longer needs them: the frame is the same page whichever filter is on.
  const { lang: rawLang, username } = await params;
  if (!hasLocale(rawLang)) notFound();
  const lang = resolveLocale(rawLang);
  const [response, viewer] = await Promise.all([
    getPublicProfile(username),
    getAuthUser(),
  ]);
  const profile = response?.data;
  if (!profile?.username) notFound();

  const t = uiText(lang);
  const name = profile.display_name || `@${profile.username}`;
  const base = `/${lang}/shots/${profile.username}`;
  const isOwner = viewer?.id === profile.id;

  return (
    <main className={cn(workspacePageClass, "reviews-page")}>
      <WorkspaceHero
        profile={profile}
        // The owner's gallery says so, as every workspace does; anybody
        // else's names its owner.
        title={
          isOwner
            ? tri(lang, "Suas capturas", "Your screenshots", "Tus capturas")
            : {
                name,
                template: tri(
                  lang,
                  "Capturas de {name}",
                  "{name}'s screenshots",
                  "Capturas de {name}",
                ),
              }
        }
        description={tri(
          lang,
          `A galeria pública de momentos que @${profile.username} guardou.`,
          `The public gallery of moments @${profile.username} kept.`,
          `La galería pública de momentos que @${profile.username} guardó.`,
        )}
        stats={[
          {
            icon: <Images size={14} />,
            label: t.screenshots,
            value: (
              <ProfileSummaryCount
                lang={lang}
                username={profile.username}
                field="screenshots"
              />
            ),
          },
          // One number said nothing the page was not already showing. These
          // two are the questions a gallery raises: of how many games, and
          // how much of it is behind a cover.
          {
            icon: <Gamepad2 size={14} />,
            label: t.games,
            value: (
              <ProfileSummaryCount
                lang={lang}
                username={profile.username}
                field="screenshot_games"
              />
            ),
          },
          {
            icon: <EyeOff size={14} />,
            label: tri(lang, "Com spoiler", "Spoilers", "Con spoiler"),
            value: (
              <ProfileSummaryCount
                lang={lang}
                username={profile.username}
                field="screenshot_spoilers"
              />
            ),
          },
        ]}
      >
        {/* The owner's way in, as the other workspaces have theirs ("Nova
            lista", "Nova premiação"): the route the header's "+" takes,
            which asks for the game first. */}
        {isOwner && (
          <Link
            href={`/${lang}/search?create=screenshot`}
            data-ui
            className={cn(primaryActionClass, "max-sm:w-full")}
          >
            <ImagePlus size={16} aria-hidden />
            {tri(
              lang,
              "Publicar captura",
              "Publish screenshot",
              "Publicar captura",
            )}
          </Link>
        )}
      </WorkspaceHero>
      <div
        className={cn(
          workspaceBodyClass,
          "workspace-page-body reviews-workspace",
        )}
        data-pagination-scope
      >
        <ShotsGallery
          username={profile.username}
          lang={lang}
          base={base}
          isOwner={isOwner}
        />
      </div>
    </main>
  );
}
