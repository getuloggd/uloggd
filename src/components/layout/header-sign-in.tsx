import Link from "next/link";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

const SIGN_IN =
  "inline-flex h-10 flex-none items-center rounded-8 border border-line bg-panel px-3.5 text-12 font-[650] whitespace-nowrap text-fg no-underline transition-[background-color,border-color] duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";
const SIGN_UP =
  "inline-flex h-10 flex-none items-center rounded-8 border border-brand bg-brand px-3.5 text-12 font-[650] whitespace-nowrap text-white no-underline transition-[background-color,border-color] duration-(--motion-quick) hover:border-brand-bright hover:bg-brand-bright hover:text-white focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/**
 * Signed out, the header's right side: signing in, outlined, and creating an
 * account, the one filled control. They used to sit at the foot of the
 * sidebar; they are here instead, not as well. Each keeps its label on one
 * line and its width (`flex-none whitespace-nowrap`): the search beside them
 * is the part that gives way, where at 768px "Criar conta" broke onto two
 * lines in a 40px button.
 *
 * "Entrar" keeps the sidebar link's `data-account`: it is the account's
 * place for somebody signed out, as the account menu's trigger is for
 * somebody signed in, and that mark is how the browser specs tell the two
 * states apart. Outside `.sidebar`, so the skeletons' own reading of the
 * sidebar (`useSignedInSkeleton`) still finds nothing there.
 */
export function HeaderSignIn({
  lang,
  signInLabel,
}: {
  lang: UiLang;
  signInLabel: string;
}) {
  return (
    <>
      <Link className={SIGN_IN} href={`/${lang}/login`} data-ui data-account>
        {signInLabel}
      </Link>
      <Link className={SIGN_UP} href={`/${lang}/login?mode=signup`} data-ui>
        {tri(lang, "Criar conta", "Create account", "Crear cuenta")}
      </Link>
    </>
  );
}
