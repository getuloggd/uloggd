import { EyeOff } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { ReactEventHandler, ReactNode } from "react";
import { CoverDisclosure } from "./cover-disclosure";

/**
 * Hides a picture until the viewer asks for it.
 *
 * The same disclosure the spoiler cover draws (`CoverDisclosure`),
 * deliberately: someone who has learned that a closed row means "you decide
 * whether to look" should not have to learn a second control for a stronger
 * version of the same idea. It is the heavier of the two, a panel rather than
 * a row, and it states what is behind it without needing the picture.
 *
 * Separate from the spoiler cover rather than sharing its flag, because the
 * two answer different questions. A spoiler warning is a courtesy about a
 * story; this is about who should be seeing the image. Sharing one control
 * would mean opening a plot detail also opts someone into everything else.
 *
 * Both can apply to one picture, and then this is the only cover: whoever
 * opens it has made the decision that matters, and being asked twice about
 * the same picture reads as a bug. `spoilers` says the other half in its
 * hint, so the reader still knows a spoiler is behind it.
 *
 * `onToggle` hears it open and close, for what has to follow: a video inside
 * goes on playing, and sounding, once the cover is closed over it, so a
 * caller that puts one there pauses it there. A plain prop, so the cover
 * still renders on the server wherever nobody passes one.
 */
export function SensitiveCover({
  sensitive,
  spoilers = false,
  lang,
  size,
  className,
  onToggle,
  children,
}: {
  sensitive: boolean;
  /** Also a spoiler: said here, since this is the one cover asked. */
  spoilers?: boolean;
  lang: UiLang;
  size?: "compact" | "page";
  className?: string;
  onToggle?: ReactEventHandler<HTMLDetailsElement>;
  children: ReactNode;
}) {
  if (!sensitive) return children;
  return (
    <CoverDisclosure
      tone="sensitive"
      size={size}
      icon={EyeOff}
      title={tri(
        lang,
        "Conteúdo sensível",
        "Sensitive content",
        "Contenido sensible",
      )}
      touchHint={
        spoilers
          ? tri(
              lang,
              "Também contém spoilers. Toque para mostrar",
              "Also contains spoilers. Tap to show",
              "También contiene spoilers. Toca para mostrar",
            )
          : tri(lang, "Toque para mostrar", "Tap to show", "Toca para mostrar")
      }
      pointerHint={
        spoilers
          ? tri(
              lang,
              "Também contém spoilers. Clique para mostrar",
              "Also contains spoilers. Click to show",
              "También contiene spoilers. Haz clic para mostrar",
            )
          : tri(
              lang,
              "Clique para mostrar",
              "Click to show",
              "Haz clic para mostrar",
            )
      }
      hide={tri(
        lang,
        "Ocultar conteúdo sensível",
        "Hide sensitive content",
        "Ocultar contenido sensible",
      )}
      className={className}
      onToggle={onToggle}
    >
      {children}
    </CoverDisclosure>
  );
}
