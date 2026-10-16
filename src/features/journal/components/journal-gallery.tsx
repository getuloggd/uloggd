import Image from "next/image";
import { SensitiveCover } from "@/components/shared/sensitive-cover";
import { SpoilerCover } from "@/components/shared/spoiler-cover";
import type { JournalImage } from "@/features/journal/journal-images";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The images attached to a journal entry, in the order their author chose.
 *
 * Signed storage URLs cannot go through the Next image optimizer, so these are
 * served as-is; the upload pipeline already caps them at 2048px WebP.
 *
 * A spoiler entry keeps its gallery behind a spoiler cover, and a sensitive
 * one behind the sensitive cover. When it is both, the sensitive cover is the
 * only one (and says the spoilers too), so the reader is asked once. The
 * caller's class goes on whatever is outermost, the cover or the list, since
 * that is what its layout places.
 */
export function JournalGallery({
  images,
  lang,
  spoilers = false,
  sensitive = false,
  className,
}: {
  images: JournalImage[];
  lang: UiLang;
  spoilers?: boolean;
  sensitive?: boolean;
  className?: string;
}) {
  if (!images.length) return null;
  const covered = spoilers || sensitive;
  const gallery = (
    <ol
      className={cn("journal-gallery", !covered && className)}
      data-count={images.length}
    >
      {images.map((image) => (
        <li key={image.id}>
          <Image
            src={image.url}
            alt={image.caption ?? ""}
            width={image.width}
            height={image.height}
            sizes="(max-width: 760px) 100vw, 620px"
            unoptimized
          />
        </li>
      ))}
    </ol>
  );
  if (sensitive)
    return (
      <SensitiveCover
        sensitive
        spoilers={spoilers}
        lang={lang}
        className={className}
      >
        {gallery}
      </SensitiveCover>
    );
  if (spoilers)
    return (
      <SpoilerCover kind="images" lang={lang} className={className}>
        {gallery}
      </SpoilerCover>
    );
  return gallery;
}
