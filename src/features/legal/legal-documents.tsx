import type { Root } from "fumadocs-core/page-tree";
import {
  Cookie,
  FileText,
  Gamepad2,
  LockKeyhole,
  ShieldCheck,
} from "lucide-react";
import { getDictionary } from "@/shared/i18n/dictionaries";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The legal documents as a page tree, for the same frame the API reference
 * uses: the list of documents on the left, the text in the middle, its index
 * on the right. One tree for the layout and the phone's page list.
 */
export async function legalPageTree(lang: UiLang): Promise<Root> {
  const d = await getDictionary(lang);
  const page = (slug: string, name: string, icon: React.ReactNode) => ({
    type: "page" as const,
    name,
    url: `/${lang}/legal/${slug}`,
    icon,
  });
  return {
    name: tri(lang, "Legal", "Legal", "Legal"),
    children: [
      page("terms", d.legal.terms, <FileText />),
      page("privacy", d.legal.privacy, <LockKeyhole />),
      page(
        "cookies",
        tri(
          lang,
          "Política de Cookies",
          "Cookie Policy",
          "Política de Cookies",
        ),
        <Cookie />,
      ),
      page("child-safety", d.legal.safety, <ShieldCheck />),
      // Last: it binds the developers who publish on Arcade, not every reader.
      page(
        "arcade-developer-terms",
        tri(
          lang,
          "Termos do Arcade para Desenvolvedores",
          "Arcade Developer Terms",
          "Términos de Arcade para Desarrolladores",
        ),
        <Gamepad2 />,
      ),
    ],
  };
}
