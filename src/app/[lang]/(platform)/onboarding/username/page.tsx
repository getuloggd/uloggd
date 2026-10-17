import { notFound, redirect } from "next/navigation";
import { UsernamePanel } from "@/features/auth/components/username-panel";
import { BirthDatePanel } from "@/features/auth/components/birth-date-panel";
import { serverApi, settleServer } from "@/server/api/api-server";
import { AuthStepFrame } from "@/features/auth/components/auth-step-frame";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  // Three asks, in parallel, because the three answers live behind three
  // routes: who you are, whether the age step is done, and whether there is
  // anything in the library yet.
  const [{ data: me }, { data: age }, { data: library }] = await Promise.all([
    settleServer(serverApi.get<{ owner: { username: string | null } }>("/me")),
    settleServer(
      serverApi.get<{ data: { birth_date: string | null } }>(
        "/account/birth-date",
      ),
    ),
    settleServer(
      serverApi.get<{ page: { total_items: number } }>("/library?page=1"),
    ),
  ]);
  if (!me) redirect(`/${lang}/login`);
  const games = library?.page.total_items ?? 0;
  // Named and dated, so this screen is done. One more offer before the home
  // page, and only for an account with nothing in it: the home page's personal
  // half is blank without a library, and nine accounts stopped exactly here.
  if (me.owner.username && age?.data.birth_date)
    redirect(games ? `/${lang}` : `/${lang}/onboarding/library`);
  return (
    <AuthStepFrame>
      {me.owner.username ? (
        <BirthDatePanel lang={lang} />
      ) : (
        <UsernamePanel lang={lang} />
      )}
    </AuthStepFrame>
  );
}
