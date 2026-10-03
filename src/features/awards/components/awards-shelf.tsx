import Link from "next/link";
import { notFound } from "next/navigation";
import { FilePen, Layers3, Trophy, Users } from "lucide-react";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { getAuthUser } from "@/integrations/supabase/auth/session";
import { WorkspaceHero } from "@/components/shared/workspace-hero";
import { ReloadError } from "@/components/ui/reload-error";
import { awardsLabel, type AwardPreview } from "@/features/awards/awards";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { AwardCreate } from "./award-create";
import { AwardsCollection } from "./awards-collection";

type Shelf = {
  data: AwardPreview[];
  has_more: boolean;
  matching: number;
  totals?: {
    total: number;
    published: number;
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
 * selects. It was a page of its own, with its own hero, its own tabs and its
 * own cards, which is why it read as a different site.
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
        `/awards?username=${encodeURIComponent(username)}&page=1`,
      ),
    ),
  ]);
  const profile = profileAnswer?.data;
  if (!profile?.username) notFound();
  const owner = viewer?.id === profile.id;
  const totals = shelf.data?.totals ?? {
    total: 0,
    published: 0,
    drafts: 0,
    categories: 0,
  };
  return (
    <main className="social-page lists-page workspace-layout-page awards-page">
      <WorkspaceHero
        profile={profile}
        title={awardsLabel(lang)}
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
            value: owner ? totals.total : totals.published,
          },
          {
            icon: <Layers3 size={14} />,
            label: tri(lang, "Categorias", "Categories", "Categorías"),
            value: totals.categories,
          },
          owner
            ? {
                icon: <FilePen size={14} />,
                label: tri(lang, "Rascunhos", "Drafts", "Borradores"),
                value: totals.drafts,
              }
            : {
                icon: <Users size={14} />,
                label: tri(lang, "Publicadas", "Published", "Publicadas"),
                value: totals.published,
              },
        ]}
      >
        <div className="awards-shelf-actions">
          {owner && <AwardCreate lang={lang} year={new Date().getFullYear()} />}
          <Link
            className="awards-community-link"
            href={`/${lang}/awards?view=community`}
          >
            <Users size={15} />
            {tri(
              lang,
              "Premiações da comunidade",
              "Community awards",
              "Premios de la comunidad",
            )}
          </Link>
        </div>
      </WorkspaceHero>
      <div className="workspace-page-body">
        {shelf.data ? (
          <AwardsCollection
            lang={lang}
            username={profile.username}
            owner={owner}
            heading={
              owner
                ? tri(lang, "Suas premiações", "Your awards", "Tus premios")
                : awardsLabel(lang)
            }
            initial={shelf.data}
            grandTotal={owner ? totals.total : totals.published}
          />
        ) : (
          <ReloadError lang={lang} />
        )}
      </div>
    </main>
  );
}

/** Everybody's published editions, at `/awards?view=community`. */
export async function AwardsCommunity({
  lang,
  signedInAs,
}: {
  lang: UiLang;
  signedInAs: string | null;
}) {
  const { data } = await settleServer(
    serverApi.get<Shelf>("/awards?view=community&page=1"),
  );
  return (
    <main className="social-page lists-page awards-page">
      <header className="social-page-header awards-community-header">
        <span>
          <Trophy size={14} />
          {awardsLabel(lang)}
        </span>
        <h1>
          {tri(
            lang,
            "Premiações da comunidade",
            "Community awards",
            "Premios de la comunidad",
          )}
        </h1>
        <p>
          {tri(
            lang,
            "As edições publicadas por quem usa o uloggd: categorias, indicados e vencedores escolhidos por cada um.",
            "Editions published by people on uloggd: categories, nominees and winners chosen by each of them.",
            "Las ediciones publicadas por quienes usan uloggd: categorías, nominados y ganadores elegidos por cada uno.",
          )}
        </p>
        {signedInAs && (
          <Link
            className="awards-community-link"
            href={`/${lang}/awards/${signedInAs}`}
          >
            <Trophy size={15} />
            {tri(lang, "Minhas premiações", "My awards", "Mis premios")}
          </Link>
        )}
      </header>
      {data ? (
        <AwardsCollection
          lang={lang}
          username={null}
          owner={false}
          heading={tri(lang, "Publicadas", "Published", "Publicadas")}
          initial={data}
          grandTotal={data.matching}
        />
      ) : (
        <ReloadError lang={lang} />
      )}
    </main>
  );
}
