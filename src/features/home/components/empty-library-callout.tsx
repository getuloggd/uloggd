import Link from "next/link";
import { ArrowRight, Library } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What the home page says to somebody whose library is empty.
 *
 * Three sections above and below this one read a library (what was left
 * unfinished, what is queued, who plays what you play), and all three render
 * nothing without one. So the page had a hole in the middle and no explanation
 * for it, and nine accounts sat on that page having never added a game.
 *
 * It points at the same import the onboarding step offers, because that step
 * only exists for accounts created after it shipped and these people are
 * already past it.
 *
 * Bordered (dashed) rather than filled, so it reads as a prompt in the gap
 * rather than as one more panel competing with the community sections
 * around it. It sits straight in the page's column, so it takes the page's
 * gutters (`--home-gutter`, community.css) and the sections' room above and
 * below; it ran from edge to edge of the column.
 */
export function EmptyLibraryCallout({ lang }: { lang: UiLang }) {
  return (
    <section
      className="mx-(--home-gutter) my-7.5 grid grid-cols-1 items-start gap-x-3.5 gap-y-1.5 rounded-12 border border-dashed border-line-strong bg-panel p-4.5 max-sm:my-6.5 sm:grid-cols-[auto_minmax(0,1fr)]"
      aria-labelledby="empty-library"
    >
      <Library size={20} aria-hidden className="mt-0.5 text-muted" />
      <div className="min-w-0">
        <h2
          id="empty-library"
          className="m-0 text-15 font-[640] tracking-[-0.02em] text-fg"
        >
          {tri(
            lang,
            "Sua biblioteca está vazia",
            "Your library is empty",
            "Tu biblioteca está vacía",
          )}
        </h2>
        <p className="m-0 mt-1.5 max-w-[62ch] text-12 leading-normal text-dim">
          {tri(
            lang,
            "É ela que diz o que continuar, o que está na fila e quem tem o seu gosto. Traga a sua do Backloggd ou escolha alguns jogos no catálogo.",
            "It is what tells you what to continue, what is queued, and who shares your taste. Bring yours over from Backloggd, or pick a few games from the catalog.",
            "Es lo que dice qué continuar, qué está en cola y quién comparte tu gusto. Trae la tuya de Backloggd o elige algunos juegos del catálogo.",
          )}
        </p>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 sm:col-start-2">
        <Link
          className={actionClass}
          href={`/${lang}/onboarding/library`}
          data-ui
        >
          {tri(
            lang,
            "Importar do Backloggd",
            "Import from Backloggd",
            "Importar de Backloggd",
          )}
          <ArrowRight size={15} aria-hidden />
        </Link>
        <Link className={actionClass} href={`/${lang}/search`} data-ui>
          {tri(lang, "Ver o catálogo", "Browse the catalog", "Ver el catálogo")}
        </Link>
      </div>
    </section>
  );
}

const actionClass = buttonClass();
