import { notFound } from "next/navigation";
import { Globe2, Layers3, Trophy } from "lucide-react";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { getAuthUser } from "@/server/auth/session";
import {
  WorkspaceHero,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { ReloadError } from "@/components/ui/reload-error";
import { awardsLabel, type AwardPreview } from "@/features/awards/awards";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { AwardCreate } from "./award-create";
import { AwardsCollection } from "./awards-collection";

type Shelf = {
  data: AwardPreview[];
  has_more: boolean;
  matching: number;
  totals?: {
    total: number;
    published: number;
    public: number;
    drafts: number;
    categories: number;
  };
};

/**
 * Somebody's awards, at `/awards/<username>`.
 *
 * The page every other shelf here is: the owner's banner behind the header,
 * their avatar, the title, what the page is for, the button that makes a new
 * one, and the numbers on the right; then the shelf with its search and
 * order. It was a page of its own, with its own hero, its own tabs and its
 * own cards, which is why it read as a different site.
 *
 * Published editions only, for the owner as for anybody: drafts live on
 * `/drafts` with every other draft. So the shelf asks for PUBLISHED, and the
 * numbers count the published editions this viewer can read (the read's
 * "categories" sums those alone), which for the owner includes their private
 * ones, as the shelf below lists them. The owner's hero counted drafts in
 * "Premiações" and had a "Rascunhos" number of its own; a visitor's had
 * "Publicadas", the same number as "Premiações" twice. The third is how many
 * are public, as the lists hero has "Públicas".
 */
export async function AwardsShelf({
  lang,
  username,
}: {
  lang: UiLang;
  username: string;
}) {
  const [profileAnswer, viewer, shelf] = await Promise.all([
    getPublicProfile(username),
    getAuthUser(),
    settleServer(
      serverApi.get<Shelf>(
        `/awards?username=${encodeURIComponent(username)}&page=1&status=PUBLISHED`,
      ),
    ),
  ]);
  const profile = profileAnswer?.data;
  if (!profile?.username) notFound();
  const owner = viewer?.id === profile.id;
  const name = profile.display_name || `@${profile.username}`;
  const totals = shelf.data?.totals ?? {
    total: 0,
    published: 0,
    public: 0,
    drafts: 0,
    categories: 0,
  };
  return (
    <main className={cn(workspacePageClass, "lists-page")}>
      <WorkspaceHero
        profile={profile}
        // The owner's own shelf says so, as every workspace does; anybody
        // else's names its owner.
        title={
          owner
            ? tri(lang, "Suas premiações", "Your awards", "Tus premios")
            : {
                name,
                template: tri(
                  lang,
                  "Premiações de {name}",
                  "{name}'s awards",
                  "Premios de {name}",
                ),
              }
        }
        description={
          owner
            ? tri(
                lang,
                "Crie suas categorias, escolha quem concorre e dê o prêmio aos seus favoritos.",
                "Create your categories, choose the nominees and award your favorites.",
                "Crea tus categorías, elige los nominados y premia a tus favoritos.",
              )
            : tri(
                lang,
                `As premiações de @${profile.username}.`,
                `Awards by @${profile.username}.`,
                `Los premios de @${profile.username}.`,
              )
        }
        stats={[
          {
            icon: <Trophy size={14} />,
            label: awardsLabel(lang),
            value: totals.published,
          },
          {
            icon: <Layers3 size={14} />,
            label: tri(lang, "Categorias", "Categories", "Categorías"),
            value: totals.categories,
          },
          {
            icon: <Globe2 size={14} />,
            label: tri(lang, "Públicas", "Public", "Públicas"),
            value: totals.public,
          },
        ]}
      >
        {owner && <AwardCreate lang={lang} year={new Date().getFullYear()} />}
      </WorkspaceHero>
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        {shelf.data ? (
          <AwardsCollection
            lang={lang}
            username={profile.username}
            owner={owner}
            // The hero says whose they are; the shelf's own heading only
            // names what it holds, beside the count.
            heading={awardsLabel(lang)}
            initial={shelf.data}
            grandTotal={totals.published}
            drafts={owner ? totals.drafts : 0}
          />
        ) : (
          <ReloadError lang={lang} />
        )}
      </div>
    </main>
  );
}
