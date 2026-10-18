import type { ReactNode } from "react";
import { LibraryProvider, LibraryStats, LibraryBody } from "./library-loader";
import {
  LibraryPrivacyControl,
  type LibraryVisibility,
} from "./library-privacy-control";
import {
  WorkspaceHero,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Profile = {
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  library_visibility: LibraryVisibility;
};

/**
 * The frame around somebody's library.
 *
 * It waits on the profile and on nothing else. The collection used to be read
 * here, all of it, before the page sent a byte: every row in a serial loop and
 * then every game hydrated from IGDB. The frame is the part that is known
 * immediately, so it is the part that renders immediately, and the collection
 * arrives underneath it.
 *
 * Its hero is the one every page of somebody's own things has: it drew its
 * own copy, the same scrim and sizes written twice, and a square avatar.
 */
export function LibraryScreen({
  profile,
  owner,
  lang,
  showCreatorCovers,
  series,
}: {
  profile: Profile;
  owner: boolean;
  lang: UiLang;
  showCreatorCovers: boolean;
  /**
   * The series section, rendered on the server and handed in.
   *
   * It reads the catalogue, which this side of the app cannot do, and it is
   * slower than the shelf, which is why it arrives as a slot the page can
   * suspend on rather than as something this component fetches.
   */
  series?: ReactNode;
}) {
  const name = profile.display_name || `@${profile.username}`;
  return (
    <LibraryProvider
      username={profile.username}
      showCreatorCovers={showCreatorCovers}
      owner={owner}
    >
      <main className={cn(workspacePageClass, "library-page")}>
        <WorkspaceHero
          profile={profile}
          title={
            owner
              ? tri(lang, "Sua biblioteca", "Your library", "Tu biblioteca")
              : {
                  name,
                  template: tri(
                    lang,
                    "Biblioteca de {name}",
                    "{name}'s library",
                    "Biblioteca de {name}",
                  ),
                }
          }
          // Every other page of somebody's own things says what it holds
          // under its heading; this was the one that did not.
          description={
            owner
              ? tri(
                  lang,
                  "Tudo que você jogou, está jogando ou quer jogar, com suas notas e o tempo registrado.",
                  "Everything you have played, are playing or want to play, with your ratings and the time you logged.",
                  "Todo lo que jugaste, estás jugando o quieres jugar, con tus notas y el tiempo registrado.",
                )
              : tri(
                  lang,
                  `Explore os jogos que fazem parte da jornada de @${profile.username}.`,
                  `Explore the games in @${profile.username}'s journey.`,
                  `Explora los juegos que forman parte del viaje de @${profile.username}.`,
                )
          }
          // Who can see the library sits with its numbers (above them, and
          // beside them from 1024px), by the name it belongs to, rather than
          // in a bar of its own below.
          side={
            owner && (
              <LibraryPrivacyControl
                initial={profile.library_visibility}
                lang={lang}
              />
            )
          }
          // Counted in the browser as the collection arrives.
          stats={<LibraryStats lang={lang} />}
        />
        <div className={cn(workspaceBodyClass, "library-page-body")}>
          <LibraryBody lang={lang} owner={owner} />
          {series}
        </div>
      </main>
    </LibraryProvider>
  );
}
