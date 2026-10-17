"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";

/**
 * A picture that tries `fallbackSrc` when `src` cannot be loaded.
 *
 * `onUnavailable` is told once nothing is left to try, so the caller can draw
 * its own "no longer available" state in the picture's place. Left to the
 * browser, a missing file was its broken-image glyph with the alt text
 * spilling over the frame (next/image stops hiding the alt once a load
 * fails), and a capture's description is often its alt.
 */
export function SafeImage({
  src,
  fallbackSrc,
  alt,
  onError,
  onUnavailable,
  ...props
}: ImageProps & { fallbackSrc?: string; onUnavailable?: () => void }) {
  // Which source failed, and whether that was the last one to try. Keyed by
  // the source, so a new picture starts from its own first attempt.
  const [failure, setFailure] = useState<{
    src: ImageProps["src"];
    final: boolean;
  } | null>(null);
  const failed = failure?.src === src ? failure : null;
  const canFallBack = Boolean(fallbackSrc) && src !== fallbackSrc;
  return (
    <Image
      {...props}
      alt={alt}
      src={failed && canFallBack && fallbackSrc ? fallbackSrc : src}
      onError={(event) => {
        if (!failed && canFallBack) setFailure({ src, final: false });
        else if (!failed?.final) {
          setFailure({ src, final: true });
          onUnavailable?.();
        }
        onError?.(event);
      }}
    />
  );
}
