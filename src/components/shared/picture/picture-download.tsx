"use client";

import {
  Download,
  LoaderCircle,
  RectangleVertical,
  Send,
  Smartphone,
  X,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { LoadError } from "@/components/ui/load-error";
import { Toggle } from "@/components/ui/toggle";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { DrawnPicture } from "./picture-canvas";
import { PICTURE_FORMAT_NAMES, type PictureFormat } from "./picture-layout";

/**
 * The inset well a drawn picture is shown on: one height whatever it holds,
 * the spinner, the picture or the error, so the dialog keeps its size when
 * the picture arrives. Centred on a desktop, the dialog grew from the
 * spinner's 240px to the picture's and "Baixar imagem" jumped 143px down
 * at 1440x900. The height is what the drawn picture was held to, 56% of
 * the window and 34rem at most, the well's padding inside it, so the
 * dialog stays in a 1280x720 window with a title on two lines (about 670
 * of its 688px) and a phone's sheet under its top with "Enviar" too
 * (about 800 of 824px at 390x844). Its one track is the box inside the
 * padding, which the picture's `max-h-full` and `max-w-full` are measured
 * against. It does not give way when the window is short: the dialog
 * scrolls, as it did.
 */
export const pictureWellClass =
  "grid h-[min(56dvh,34rem)] min-w-0 flex-none grid-cols-1 grid-rows-1 place-items-center rounded-12 border border-line bg-inset p-2.5";

/**
 * The picture in the well, contained and centred: as wide as the well when
 * it is wider than the well is (a tier list of two tiers at about 2.5:1 is
 * 578 by 231px on a desktop, the most the dialog has), as tall when it is
 * taller (a bingo card, 366 by 482px at 1440x900; a story), never cropped
 * and never stretched. Edged in the well's own line: the picture's
 * near-black is the dark well's, and a wide picture with room above and
 * below it read as floating in a dark panel.
 */
export const pictureImageClass =
  "block h-auto max-h-full w-auto max-w-full rounded-8 outline outline-line";

const subscribe = () => () => undefined;

let sharesFiles: boolean | undefined;

/**
 * Whether this browser can hand a picture to the device's own sharing (a
 * phone's share sheet): asked once, of an empty PNG, since a browser that
 * shares files answers by the kind of file.
 */
function canShareFiles() {
  if (sharesFiles === undefined)
    try {
      sharesFiles =
        typeof navigator.canShare === "function" &&
        navigator.canShare({
          files: [new File([], "uloggd.png", { type: "image/png" })],
        });
    } catch {
      sharesFiles = false;
    }
  return sharesFiles;
}

/** `canShareFiles`, false on the server and in the first render. */
export function useCanShareFiles() {
  return useSyncExternalStore(subscribe, canShareFiles, () => false);
}

/**
 * Saves `file` through a link with `download`: an address of its own,
 * revoked a while after the click, since revoked in the same tick some
 * browsers dropped the download.
 */
export function savePicture(file: File) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Hands `file` to the device's sharing; a dismissal is not an error. */
export async function sendPicture(file: File, title: string) {
  if (!navigator.canShare?.({ files: [file] })) return;
  try {
    await navigator.share({ files: [file], title });
  } catch {
    // Dismissed, or the device refused: the picture is still here.
  }
}

type Drawn = { url: string; file: File; width: number; height: number };

type State =
  | { kind: "idle" }
  | { kind: "drawing" }
  | { kind: "ready"; image: Drawn }
  | { kind: "failed" };

function formatLabel(format: PictureFormat, lang: UiLang) {
  return format === "post"
    ? tri(lang, "Post", "Post", "Publicación")
    : tri(lang, "Story", "Story", "Historia");
}

/**
 * "Baixar imagem" for a page people post elsewhere (an awards edition, a
 * year in games): a picture in uloggd's look, as a feed post (4:5) or a
 * story (9:16), each carrying the mark and the page's address.
 *
 * The button stands in the page's share row in the share button's own
 * classes (`.share-action-button`, plus the caller's), its word left to
 * screen readers on a phone unless the row has room for it. Opening it
 * draws the picture in the browser with `render` (the page's own data, so
 * it holds nothing the page did not show this reader), in the format
 * chosen above the well, and offers "Baixar imagem" and, where the device
 * can share a file, "Enviar". Choosing the other format draws it again.
 */
export function PictureDownload({
  name,
  fileName,
  lang,
  description,
  render,
  className,
  wordOnPhone = false,
}: {
  /** The page's title: the dialog's, the picture's text alternative and
   *  the title a shared file is sent with. */
  name: string;
  /** The file's name for a format, ending in `.png`. */
  fileName: (format: PictureFormat) => string;
  lang: UiLang;
  description: string;
  /** Draws the picture; aborted when the dialog closes or the format
   *  changes. */
  render: (format: PictureFormat, signal: AbortSignal) => Promise<DrawnPicture>;
  /** The trigger's classes after `share-action-button`. */
  className?: string;
  /** Keep the button's word on a phone, where its row has the room. */
  wordOnPhone?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<PictureFormat>("post");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [saved, setSaved] = useState(false);
  const run = useRef<AbortController | null>(null);
  const preview = useRef<string | null>(null);
  const canSend = useCanShareFiles();
  const label = tri(
    lang,
    "Baixar imagem",
    "Download image",
    "Descargar imagen",
  );

  // The picture's address goes with the component.
  useEffect(
    () => () => {
      run.current?.abort();
      if (preview.current) URL.revokeObjectURL(preview.current);
    },
    [],
  );

  function draw(chosen: PictureFormat) {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setSaved(false);
    setState({ kind: "drawing" });
    void (async () => {
      try {
        const image = await render(chosen, controller.signal);
        if (controller.signal.aborted) return;
        if (preview.current) URL.revokeObjectURL(preview.current);
        const url = URL.createObjectURL(image.blob);
        preview.current = url;
        setState({
          kind: "ready",
          image: {
            url,
            file: new File([image.blob], fileName(chosen), {
              type: "image/png",
            }),
            width: image.width,
            height: image.height,
          },
        });
      } catch {
        if (!controller.signal.aborted) setState({ kind: "failed" });
      }
    })();
  }

  function change(next: boolean) {
    setOpen(next);
    if (next) draw(format);
    // Closed while drawing: the covers still on their way are let go.
    else run.current?.abort();
  }

  function choose(next: PictureFormat) {
    if (next === format) return;
    setFormat(next);
    draw(next);
  }

  const ready = state.kind === "ready" ? state.image : null;
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger asChild>
        <button
          className={cn("share-action-button", className)}
          type="button"
          data-picture-download
        >
          <Download size={15} aria-hidden />
          <span className={wordOnPhone ? undefined : "max-sm:sr-only"}>
            {label}
          </span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content className={dialogPopupClass({ size: "lg" })}>
          <header className={dialogHeaderClass}>
            <div className="min-w-0">
              <span className={eyebrowClass}>{label}</span>
              <Dialog.Title
                className={cn(
                  dialogTitleClass,
                  "mt-1 line-clamp-2 wrap-anywhere",
                )}
              >
                {name}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {description}
              </Dialog.Description>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={uiText(lang).close}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <div
            className="grid grid-cols-2 gap-2"
            role="group"
            aria-label={tri(lang, "Formato", "Format", "Formato")}
          >
            {PICTURE_FORMAT_NAMES.map((one) => (
              <Toggle
                key={one}
                pressed={format === one}
                onPressedChange={(pressed) => pressed && choose(one)}
                className="flex h-10 min-w-0 items-center justify-center gap-2 px-3 text-13 font-semibold"
              >
                {one === "post" ? (
                  <RectangleVertical size={15} aria-hidden />
                ) : (
                  <Smartphone size={15} aria-hidden />
                )}
                {formatLabel(one, lang)}
                <span className="font-medium opacity-70">
                  {one === "post" ? "4:5" : "9:16"}
                </span>
              </Toggle>
            ))}
          </div>
          {/* The picture, the spinner or the error, centred in one well of
              one height, so nothing under it moves when the picture comes. */}
          <div
            className={pictureWellClass}
            aria-busy={state.kind === "drawing" || undefined}
          >
            {ready ? (
              <Image
                src={ready.url}
                alt={name}
                width={ready.width}
                height={ready.height}
                unoptimized
                className={pictureImageClass}
              />
            ) : state.kind === "failed" ? (
              <LoadError
                lang={lang}
                onRetry={() => draw(format)}
                message={tri(
                  lang,
                  "Não foi possível gerar a imagem.",
                  "Could not create the image.",
                  "No se pudo generar la imagen.",
                )}
              />
            ) : (
              <p className="m-0 flex items-center gap-2 text-12 text-muted">
                <LoaderCircle className="spin" size={15} aria-hidden />
                {tri(
                  lang,
                  "Gerando a imagem…",
                  "Creating the image…",
                  "Generando la imagen…",
                )}
              </p>
            )}
          </div>
          <p className="m-0 min-h-4 text-11 text-muted" role="status">
            {saved &&
              tri(
                lang,
                "Imagem baixada. Confira os downloads do navegador.",
                "Image downloaded. Check your browser's downloads.",
                "Imagen descargada. Revisa las descargas del navegador.",
              )}
          </p>
          <div className={dialogFooterClass}>
            {canSend && (
              <button
                type="button"
                className={dialogActionClass()}
                disabled={!ready}
                onClick={() => ready && void sendPicture(ready.file, name)}
                data-ui
              >
                <Send size={16} aria-hidden />
                {tri(lang, "Enviar", "Send", "Enviar")}
              </button>
            )}
            <button
              type="button"
              className={dialogActionClass({ tone: "primary" })}
              disabled={!ready}
              onClick={() => {
                if (!ready) return;
                savePicture(ready.file);
                setSaved(true);
              }}
              data-ui
            >
              <Download size={16} aria-hidden />
              {label}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
