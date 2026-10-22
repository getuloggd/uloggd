import "server-only";
import { getNavigationAccount } from "@/server/auth/session";
import { WalletHeaderAnchor } from "@/features/wallet/components/wallet-header-anchor";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The wallet button, and the only place the wallet lives.
 *
 * It used to be in the sidebar and in the account menu as well. Three doors to
 * one room read as three rooms, so the other two are gone and this is it.
 *
 * One component for the desktop header and the mobile one, because they were
 * drifting: a change made to one would quietly have been missing from the
 * other, which is how the two copies came to differ in the first place.
 */

/**
 * The header renders this twice, once per layout; `getNavigationAccount` is
 * cached for the request, so a page view looks the username up once.
 */
async function walletUsername(userId: string) {
  const account = await getNavigationAccount();
  return account?.id === userId ? account.username : null;
}

export async function WalletHeaderLink({
  lang,
  userId,
}: {
  lang: UiLang;
  userId: string;
}) {
  const t = uiText(lang);
  const username = await walletUsername(userId);
  if (!username) return null;
  return (
    <WalletHeaderAnchor href={`/${lang}/wallet/${username}`} label={t.wallet} />
  );
}
