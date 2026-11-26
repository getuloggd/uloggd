"use client";

import { Download, LoaderCircle, Send, X } from "lucide-react";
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
import type { TierlistResponse } from "@/features/activity/content-types";
import { renderBoardImage } from "@/features/lists/export/board-image";
import {
  boardImageFileName,
  tierlistImageModel,
  type BoardImageAuthor,
  type BoardImageModel,
} from "@/features/lists/export/board-image-model";
import { whenListSaved } from "@/features/lists/list-saves";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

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

type Drawn = { url: string; file: File; width: number; height: number };

/**
 * The inset well the picture is shown on: one height whatever it holds,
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
export const boardPreviewWellClass =
  "grid h-[min(56dvh,34rem)] min-w-0 flex-none grid-cols-1 grid-rows-1 place-items-center rounded-12 border border-line bg-inset p-2.5";

/**
 * The picture in the well, contained and centred: as wide as the well when
 * it is wider than the well is (a tier list of two tiers at about 2.5:1 is
 * 578 by 231px on a desktop, the most the dialog has), as tall when it is
 * taller (a bingo card, 366 by 482px at 1440x900), never cropped and never
 * stretched. Edged in the well's own line: the picture's near-black is
 * the dark well's, and a wide picture with room above and below it read
 * as floating in a dark panel.
 */
export const boardPreviewImageClass =
  "block h-auto max-h-full w-auto max-w-full rounded-8 outline outline-line";

type State =
  | { kind: "idle" }
  | { kind: "drawing" }
  | { kind: "ready"; image: Drawn }
  | { kind: "failed" };

/**
 * "Baixar": a picture of the whole list to send to other people, like
 * TierMaker's "Download Image", in uloggd's own look
 * (`features/lists/export`).
 *
 * The button sits in the list's like and share row, in the share button's
 * own classes so the two stand alike (`.share-action-button
 * .content-share-action`, the precedent being the awards' edit switch). On
 * a phone its word is left to screen readers and the icon stands alone:
 * beside the like, the share and a signed-in reader's report button,
 * "Baixar" took the row to 359px of the 366px a 390px phone has (the
 * Spanish to 365px, and a like count of three figures past it), and onto
 * two lines at 375px, which the route's placeholder (one line, drawn
 * before the kind of list is known) does not draw. (The report has since
 * moved into the row's "...", `ListMoreActions`, with "Duplicar".)
 *
 * Opening it draws the picture, in the browser, from what `load` reads
 * (each kind of list brings its own), and shows it, with "Baixar imagem"
 * and, where the device can share a file, "Enviar". The picture is drawn
 * afresh each time the dialog opens, so it is always the list as it is
 * now.
 */
export function BoardDownload({
  name,
  lang,
  load,
}: {
  /** The list's name: the dialog's title, the picture's text alternative
   *  and its file name. */
  name: string;
  lang: UiLang;
  /** What to draw, read when the dialog opens; aborted when it closes. */
  load: (signal: AbortSignal) => Promise<BoardImageModel>;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [saved, setSaved] = useState(false);
  const run = useRef<AbortController | null>(null);
  const preview = useRef<string | null>(null);
  const canSend = useSyncExternalStore(subscribe, canShareFiles, () => false);
  const label = tri(lang, "Baixar", "Download", "Descargar");
  const fileName = boardImageFileName(name);

  // The picture's address goes with the component.
  useEffect(
    () => () => {
      run.current?.abort();
      if (preview.current) URL.revokeObjectURL(preview.current);
    },
    [],
  );

  function draw() {
    run.current?.abort();
    const controller = new AbortController();
    run.current = controller;
    setSaved(false);
    setState({ kind: "drawing" });
    void (async () => {
      try {
        const model = await load(controller.signal);
        const image = await renderBoardImage(model, {
          lang,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (preview.current) URL.revokeObjectURL(preview.current);
        const url = URL.createObjectURL(image.blob);
        preview.current = url;
        setState({
          kind: "ready",
          image: {
            url,
            file: new File([image.blob], fileName, { type: "image/png" }),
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
    if (next) draw();
    // Closed while drawing: the covers still on their way are let go.
    else run.current?.abort();
  }

  function save(image: Drawn) {
    // An address of its own, revoked a while after the click: revoked in
    // the same tick, some browsers dropped the download.
    const url = URL.createObjectURL(image.file);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setSaved(true);
  }

  async function send(image: Drawn) {
    if (!navigator.canShare?.({ files: [image.file] })) return;
    try {
      await navigator.share({ files: [image.file], title: name });
    } catch {
      // Dismissed, or the device refused: the picture is still here.
    }
  }

  const ready = state.kind === "ready" ? state.image : null;
  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger asChild>
        <button
          className="share-action-button content-share-action"
          type="button"
          data-board-download
        >
          <Download size={15} aria-hidden />
          <span className="max-sm:sr-only">{label}</span>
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
                {tri(
                  lang,
                  "A lista inteira em uma imagem, para guardar ou mandar para alguém.",
                  "The whole list in one image, to keep or send to someone.",
                  "La lista entera en una imagen, para guardar o enviar a alguien.",
                )}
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
          {/* The picture, the spinner or the error, centred in one well of
              one height, so nothing under it moves when the picture comes. */}
          <div
            className={boardPreviewWellClass}
            aria-busy={state.kind === "drawing" || undefined}
          >
            {ready ? (
              <Image
                src={ready.url}
                alt={name}
                width={ready.width}
                height={ready.height}
                unoptimized
                className={boardPreviewImageClass}
              />
            ) : state.kind === "failed" ? (
              <LoadError
                lang={lang}
                onRetry={draw}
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
                onClick={() => ready && void send(ready)}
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
              onClick={() => ready && save(ready)}
              data-ui
            >
              <Download size={16} aria-hidden />
              {tri(lang, "Baixar imagem", "Download image", "Descargar imagen")}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * A tier list's "Baixar": the board as its readers see it, read after the
 * editor's last save has landed (`whenListSaved`), in a request of its own
 * (a read with a signal is never shared), so it never joins a read sent
 * before that save. A pyramid draws its rows with their places.
 */
export function TierlistDownload({
  listId,
  name,
  author,
  shape,
  lang,
}: {
  listId: string;
  name: string;
  author: BoardImageAuthor;
  shape: "rows" | "pyramid";
  lang: UiLang;
}) {
  async function load(signal: AbortSignal) {
    await whenListSaved(listId);
    const { data } = await api.get<TierlistResponse>(
      `/lists/${listId}/tiers?pool=0`,
      signal,
    );
    return tierlistImageModel(data, { title: name, author, shape });
  }
  return <BoardDownload name={name} lang={lang} load={load} />;
}
