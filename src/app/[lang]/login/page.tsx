import type { Metadata } from "next";
import {
  ArrowRight,
  Gamepad2,
  LibraryBig,
  ListChecks,
  MessageSquareText,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { IconTile } from "@/components/shared/page-sections";
import { LoginPanel } from "@/features/auth/components/login-panel";
import { getAuthUser } from "@/server/auth/session";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getDictionary, hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { privatePageMetadata } from "@/server/seo/seo";

export async function generateMetadata({
  params,
}: PageProps<"/[lang]/login">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const d = await getDictionary(lang);
  return {
    title: d.auth.metadataTitle,
    description: d.auth.description,
    ...privatePageMetadata,
  };
}

export default async function LoginPage({
  params,
}: PageProps<"/[lang]/login">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const [user, d] = await Promise.all([getAuthUser(), getDictionary(lang)]);
  if (user) {
    const { data: me } = await settleServer(
      serverApi.get<{ owner: { username: string | null } }>("/me"),
    );
    redirect(me?.owner.username ? `/${lang}` : `/${lang}/onboarding/username`);
  }
  const highlights = [
    [
      LibraryBig,
      tri(
        lang,
        "Organize sua biblioteca",
        "Organize your library",
        "Organiza tu biblioteca",
      ),
      tri(
        lang,
        "Acompanhe o que quer jogar, o que está jogando e o que já terminou.",
        "Track what you want to play, what you are playing, and what you have finished.",
        "Sigue lo que quieres jugar, lo que estás jugando y lo que ya terminaste.",
      ),
    ],
    [
      ListChecks,
      tri(
        lang,
        "Crie listas do seu jeito",
        "Create lists your way",
        "Crea listas a tu manera",
      ),
      tri(
        lang,
        "Monte rankings, coleções e listas personalizadas com os jogos que quiser.",
        "Build rankings, collections, and custom lists with any games you want.",
        "Crea rankings, colecciones y listas personalizadas con los juegos que quieras.",
      ),
    ],
    [
      MessageSquareText,
      tri(
        lang,
        "Compartilhe suas opiniões",
        "Share your opinions",
        "Comparte tus opiniones",
      ),
      tri(
        lang,
        "Publique avaliações e registre o que cada jogo significou para você.",
        "Publish reviews and record what each game meant to you.",
        "Publica reseñas y registra lo que cada juego significó para ti.",
      ),
    ],
    [
      Sparkles,
      tri(
        lang,
        "Descubra novos jogos",
        "Discover new games",
        "Descubre nuevos juegos",
      ),
      tri(
        lang,
        "Encontre sua próxima experiência através de avaliações, listas e perfis.",
        "Find your next experience through reviews, lists, and profiles.",
        "Encuentra tu próxima experiencia mediante reseñas, listas y perfiles.",
      ),
    ],
    [
      Gamepad2,
      tri(
        lang,
        "Construa seu perfil gamer",
        "Build your gaming profile",
        "Construye tu perfil gamer",
      ),
      tri(
        lang,
        "Mostre seus jogos favoritos, seu histórico e tudo que faz parte da sua jornada.",
        "Show your favorite games, your history, and everything in your gaming journey.",
        "Muestra tus juegos favoritos, tu historial y todo lo que forma parte de tu recorrido.",
      ),
    ],
    [
      RefreshCw,
      tri(
        lang,
        "Continue em qualquer dispositivo",
        "Continue on any device",
        "Continúa en cualquier dispositivo",
      ),
      tri(
        lang,
        "Sua biblioteca, listas e preferências permanecem sincronizadas com sua conta.",
        "Your library, lists, and preferences stay synchronized with your account.",
        "Tu biblioteca, listas y preferencias permanecen sincronizadas con tu cuenta.",
      ),
    ],
  ] as const;
  return (
    <main className="mx-auto grid w-full max-w-[1180px] items-start gap-10 px-4 py-8 sm:px-6 md:py-12 lg:grid-cols-[minmax(0,1fr)_minmax(400px,460px)] lg:gap-16 lg:px-8 lg:py-16">
      <div className="lg:sticky lg:top-24 lg:order-last">
        <LoginPanel lang={lang} dictionary={d} />
      </div>
      <aside
        className="flex flex-col gap-8 lg:pt-4"
        aria-labelledby="login-library-title"
      >
        <header className="flex flex-col gap-4">
          <h2
            id="login-library-title"
            className="text-[clamp(2rem,4.6vw,3.25rem)] leading-[1.04] font-[780] tracking-[-0.045em] text-balance text-fg"
          >
            {d.auth.libraryLabel}
          </h2>
          <p className="max-w-[520px] text-16 leading-relaxed text-dim">
            {d.auth.libraryHint}
          </p>
        </header>
        <ul className="grid gap-3 sm:grid-cols-2">
          {highlights.map(([Icon, title, description]) => (
            <li
              key={title}
              className="flex gap-4 rounded-14 border border-line bg-panel p-4"
            >
              <IconTile icon={Icon} />
              <div className="flex min-w-0 flex-col gap-1">
                <h3 className="text-14 font-semibold text-fg">{title}</h3>
                <p className="text-13 leading-relaxed text-dim">
                  {description}
                </p>
              </div>
            </li>
          ))}
        </ul>
        <Link
          className="inline-flex w-fit items-center gap-1.5 text-13 font-semibold text-brand-bright no-underline hover:underline"
          href={`/${lang}/about`}
          data-ui
        >
          {tri(
            lang,
            "Conheça a história do uloggd",
            "Read how uloggd came to be",
            "Conoce la historia de uloggd",
          )}
          <ArrowRight size={14} aria-hidden />
        </Link>
      </aside>
    </main>
  );
}
