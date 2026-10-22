import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Coins, Gem, Sparkles } from "lucide-react";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { getAuthUser } from "@/server/auth/session";
import { getPublicProfile } from "@/features/profile/server/profiles";
import { serverApi, settleServer } from "@/server/api/api-server";
import type { ProfileWallet } from "@/features/profile/profile-types";
import {
  WorkspaceHero,
  workspaceBodyClass,
  workspacePageClass,
} from "@/components/shared/workspace-hero";
import { WalletWorkspace } from "@/features/wallet/components/wallet-workspace";
import { SendMinerals } from "@/features/wallet/components/send-minerals";
import type { MineralHolding } from "@/features/wallet/minerals";
import { tri } from "@/shared/i18n/ui-text";
import { socialMetadata } from "@/server/seo/seo";
import { cn } from "@/shared/utils/utils";

type Props = { params: Promise<{ lang: string; username: string }> };

async function loadProfile(username: string) {
  return (await getPublicProfile(username))?.data ?? null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, username } = await params;
  if (!hasLocale(lang)) return {};
  const profile = await loadProfile(username);
  if (!profile) return {};
  const name = profile.display_name || `@${profile.username}`;
  const title = tri(
    lang,
    `Carteira de ${name}`,
    `${name}'s wallet`,
    `Cartera de ${name}`,
  );
  const description = tri(
    lang,
    `Veja os minérios que @${profile.username} juntou no uloggd.`,
    `See the minerals @${profile.username} has collected on uloggd.`,
    `Mira los minerales que @${profile.username} ha reunido en uloggd.`,
  );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/wallet/${profile.username}`,
      title,
      description,
      image: null,
      largeImage: true,
    }),
  };
}

/** The visitor's own balances, or nothing when they cannot be read. */
async function readViewerWallet(): Promise<MineralHolding[] | null> {
  const { data: me } = await settleServer(
    serverApi.get<{ owner: { username: string | null } }>("/me"),
  );
  if (!me?.owner.username) return null;
  const { data } = await settleServer(
    serverApi.get<ProfileWallet>(
      `/profiles/${encodeURIComponent(me.owner.username)}/minerals`,
    ),
  );
  return data?.data ?? null;
}

/**
 * Somebody's minerals, laid out like every other workspace here.
 *
 * Public and keyed by username, the way `/library`, `/lists` and `/gallery` are.
 * A wallet is part of a profile, and half of what a collectible is for is that
 * other people can see it.
 *
 * What is not public is the ledger. Balances are a collection; who sent what
 * to whom belongs to the two accounts involved, which the row-level policy
 * enforces and the body only asks for when it is the owner looking.
 */
export default async function WalletPage({ params }: Props) {
  const { lang, username } = await params;
  if (!hasLocale(lang)) notFound();
  const profile = await loadProfile(username);
  if (!profile?.username) notFound();

  // A signed-in visitor can send minerals from here, as from the profile; the
  // dialog's steppers stop at the sender's own balances, read beside the
  // wallet rather than after it.
  const viewerRead = getAuthUser();
  const [wallet, viewer, senderWallet] = await Promise.all([
    serverApi.get<ProfileWallet>(
      `/profiles/${encodeURIComponent(username)}/minerals`,
    ),
    viewerRead,
    viewerRead.then((viewer) =>
      viewer && viewer.id !== profile.id ? readViewerWallet() : null,
    ),
  ]);
  const { data: holdings, standing } = wallet;
  const grants = wallet.grants ?? [];
  const isOwner = viewer?.id === profile.id;
  const name = profile.display_name || `@${profile.username}`;
  const owned = holdings.reduce((sum, holding) => sum + holding.amount, 0);
  const kinds = holdings.filter((holding) => holding.amount > 0).length;

  return (
    <main className={workspacePageClass}>
      <WorkspaceHero
        profile={profile}
        // The owner's own wallet says so, as every workspace does; anybody
        // else's names its owner, on two lines on a phone like the others.
        title={
          isOwner
            ? tri(lang, "Sua carteira", "Your wallet", "Tu cartera")
            : {
                name,
                template: tri(
                  lang,
                  "Carteira de {name}",
                  "{name}'s wallet",
                  "Cartera de {name}",
                ),
              }
        }
        description={
          isOwner
            ? tri(
                lang,
                "O que você registra no uloggd vai sorteando minérios, um de cada vez. Eles vão servir para comprar coisas na loja.",
                "What you log on uloggd keeps drawing minerals, one at a time. They will buy things in the shop.",
                "Lo que registras en uloggd va sorteando minerales, de uno en uno. Servirán para comprar cosas en la tienda.",
              )
            : tri(
                lang,
                "Os minérios que esta conta juntou no uloggd.",
                "The minerals this account has collected on uloggd.",
                "Los minerales que esta cuenta ha reunido en uloggd.",
              )
        }
        stats={[
          {
            icon: <Coins size={14} />,
            label: tri(lang, "Minérios", "Minerals", "Minerales"),
            value: owned,
          },
          {
            icon: <Gem size={14} />,
            label: tri(lang, "Coleção", "Collection", "Colección"),
            value: `${kinds}/${holdings.length}`,
          },
          // Every draw so far, public as the ledger's draws are; the level
          // that stood here left with the levels (2026-10-21).
          {
            icon: <Sparkles size={14} />,
            label: tri(lang, "Sorteios", "Draws", "Sorteos"),
            value: grants.length,
          },
        ]}
      >
        {senderWallet && (
          <SendMinerals
            lang={lang}
            recipientUsername={profile.username}
            recipientName={name}
            wallet={senderWallet}
            variant="hero"
          />
        )}
      </WorkspaceHero>
      {/* The whole width, as the lists' and the awards' bodies: the
          reviews' column (`reviews-workspace`, 1600px at most) stopped it
          73px short of the hero at 1920px. */}
      <div className={cn(workspaceBodyClass, "workspace-page-body")}>
        <WalletWorkspace
          holdings={holdings}
          grants={grants}
          standing={standing}
          lang={lang}
          profileId={profile.id}
          canClaim={isOwner}
        />
      </div>
    </main>
  );
}
