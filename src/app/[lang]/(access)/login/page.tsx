import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect, notFound } from "next/navigation";
import { LoginPanel } from "@/features/auth/components/login-panel";
import { authFrameClass } from "@/features/auth/components/auth-ui";
import { ContinueAs } from "@/features/auth/components/continue-as";
import {
  isAddAccountRequest,
  mayAddDeviceAccount,
} from "@/features/auth/add-account";
import { safeInternalNext } from "@/features/auth/auth-validation";
import type { DeviceAccount } from "@/features/auth/device-accounts";
import { deviceAccountCookieCount } from "@/integrations/better-auth/cookies";
import { readDeviceAccounts } from "@/server/auth/device-accounts";
import { getAuthUser } from "@/server/auth/session";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getDictionary, hasLocale } from "@/shared/i18n/dictionaries";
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

/**
 * The accounts this browser still holds while none of them is active (a
 * code step given up, the active account signed out of), for "Continuar
 * como @a". Asked only when the browser has a device cookie at all, and
 * an empty list when the read fails: the form below still works. The
 * cookies the read would refresh are left for the next request that can
 * set them; a page cannot.
 */
async function waitingAccounts(
  cookie: string | null,
  request: Headers,
): Promise<DeviceAccount[]> {
  if (!deviceAccountCookieCount(cookie)) return [];
  try {
    return (await readDeviceAccounts(request)).answer.accounts;
  } catch {
    return [];
  }
}

export default async function LoginPage({
  params,
  searchParams,
}: PageProps<"/[lang]/login">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const request = new Headers(await headers());
  const cookie = request.get("cookie");
  const query = await searchParams;
  const [user, d] = await Promise.all([getAuthUser(), getDictionary(lang)]);
  // "Adicionar conta" is the one way a signed-in visitor reaches the form,
  // and only while the browser has room for another account (the proxy
  // lets the same visits through).
  const adding = isAddAccountRequest(query) && mayAddDeviceAccount(cookie);
  if (user && !adding) {
    const { data: me } = await settleServer(
      serverApi.get<{ owner: { username: string | null } }>("/me"),
    );
    redirect(me?.owner.username ? `/${lang}` : `/${lang}/onboarding/username`);
  }
  const waiting = user ? [] : await waitingAccounts(cookie, request);
  const next = safeInternalNext(
    typeof query.next === "string" ? query.next : null,
    lang,
  );
  return (
    <main className={authFrameClass}>
      <LoginPanel
        lang={lang}
        dictionary={d}
        addAccount={Boolean(user)}
        savedAccounts={
          waiting.length ? (
            <ContinueAs lang={lang} accounts={waiting} next={next} />
          ) : null
        }
      />
    </main>
  );
}
