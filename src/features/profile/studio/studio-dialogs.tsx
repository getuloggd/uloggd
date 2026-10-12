"use client";

import {
  LoaderCircle,
  PanelsTopLeft,
  RotateCcw,
  Trash2,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import { secondaryActionClass } from "@/components/shared/page-sections";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { shortcutGroups } from "./studio-chrome-text";
import { ConfirmDialog, usePlatformMod } from "./studio-controls";
import {
  dialogClass,
  iconButtonClass,
  overlayClass,
  publishButtonClass,
} from "./studio-ui";

/**
 * The studio's questions: before removing what the owner wrote, before
 * replacing the draft, and when another editor saved first. Each is asked
 * in the site's own dialog, with its own focus trap and Escape.
 */

type Open = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: () => HTMLElement | boolean;
};

export function RemoveBlockDialog({
  lang,
  name,
  onConfirm,
  ...open
}: Open & { lang: UiLang; name: string; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      {...open}
      lang={lang}
      icon={<Trash2 size={19} />}
      title={tri(
        lang,
        `Remover ${name}?`,
        `Remove ${name}?`,
        `¿Quitar ${name}?`,
      )}
      description={tri(
        lang,
        "O que você escreveu ou escolheu nele sai junto. Dá para desfazer logo em seguida.",
        "What you wrote or picked in it goes with it. You can undo right after.",
        "Lo que escribiste o elegiste en él se va con él. Puedes deshacerlo justo después.",
      )}
      confirm={uiText(lang).remove}
      onConfirm={onConfirm}
    />
  );
}

/**
 * Removing a section that holds something: a flow section's blocks, or a
 * canvas's elements. `count` is how many of them go with it.
 */
export function RemoveSectionDialog({
  lang,
  kind,
  count,
  onConfirm,
  ...open
}: Open & {
  lang: UiLang;
  kind: "flow" | "canvas";
  count: number;
  onConfirm: () => void;
}) {
  if (kind === "canvas")
    return (
      <ConfirmDialog
        {...open}
        lang={lang}
        icon={<Trash2 size={19} />}
        title={tri(
          lang,
          "Remover o canvas e os elementos dele?",
          "Remove the canvas and its elements?",
          "¿Quitar el lienzo y sus elementos?",
        )}
        description={
          count === 1
            ? tri(
                lang,
                "O elemento deste canvas sai junto. Dá para desfazer logo em seguida.",
                "The element on this canvas goes with it. You can undo right after.",
                "El elemento de este lienzo se va con él. Puedes deshacerlo justo después.",
              )
            : tri(
                lang,
                `Os ${count} elementos deste canvas saem junto. Dá para desfazer logo em seguida.`,
                `The ${count} elements on this canvas go with it. You can undo right after.`,
                `Los ${count} elementos de este lienzo se van con él. Puedes deshacerlo justo después.`,
              )
        }
        confirm={tri(lang, "Remover canvas", "Remove canvas", "Quitar lienzo")}
        onConfirm={onConfirm}
      />
    );
  return (
    <ConfirmDialog
      {...open}
      lang={lang}
      icon={<Trash2 size={19} />}
      title={tri(
        lang,
        "Remover a seção e os blocos dela?",
        "Remove the section and its blocks?",
        "¿Quitar la sección y sus bloques?",
      )}
      description={
        count === 1
          ? tri(
              lang,
              "O bloco desta seção sai junto. Dá para desfazer logo em seguida.",
              "The block in this section goes with it. You can undo right after.",
              "El bloque de esta sección se va con ella. Puedes deshacerlo justo después.",
            )
          : tri(
              lang,
              `Os ${count} blocos desta seção saem junto. Dá para desfazer logo em seguida.`,
              `The ${count} blocks in this section go with it. You can undo right after.`,
              `Los ${count} bloques de esta sección se van con ella. Puedes deshacerlo justo después.`,
            )
      }
      confirm={tri(lang, "Remover seção", "Remove section", "Quitar sección")}
      onConfirm={onConfirm}
    />
  );
}

export function DiscardDialog({
  lang,
  published,
  onConfirm,
  ...open
}: Open & { lang: UiLang; published: boolean; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      {...open}
      lang={lang}
      icon={<RotateCcw size={19} />}
      title={tri(
        lang,
        "Descartar o rascunho?",
        "Discard the draft?",
        "¿Descartar el borrador?",
      )}
      description={
        published
          ? tri(
              lang,
              "O editor volta ao layout publicado, o que os visitantes veem agora. Dá para desfazer logo em seguida.",
              "The editor goes back to the published layout, what visitors see now. You can undo right after.",
              "El editor vuelve al diseño publicado, lo que ven los visitantes ahora. Puedes deshacerlo justo después.",
            )
          : tri(
              lang,
              "Nada foi publicado ainda, então o editor volta ao layout padrão. Dá para desfazer logo em seguida.",
              "Nothing has been published yet, so the editor goes back to the default layout. You can undo right after.",
              "Aún no se publicó nada, así que el editor vuelve al diseño predeterminado. Puedes deshacerlo justo después.",
            )
      }
      confirm={tri(lang, "Descartar", "Discard", "Descartar")}
      onConfirm={onConfirm}
    />
  );
}

export function ResetDialog({
  lang,
  onConfirm,
  ...open
}: Open & { lang: UiLang; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      {...open}
      lang={lang}
      icon={<PanelsTopLeft size={19} />}
      title={tri(
        lang,
        "Restaurar o layout padrão?",
        "Reset to the default layout?",
        "¿Restablecer el diseño predeterminado?",
      )}
      description={tri(
        lang,
        "O rascunho e a versão publicada são apagados, e o perfil volta a ser o de sempre para todo mundo. Isso não dá para desfazer.",
        "The draft and the published version are deleted, and the profile goes back to the usual one for everyone. This cannot be undone.",
        "El borrador y la versión publicada se borran, y el perfil vuelve a ser el de siempre para todos. Esto no se puede deshacer.",
      )}
      confirm={tri(lang, "Restaurar padrão", "Reset", "Restablecer")}
      onConfirm={onConfirm}
    />
  );
}

/**
 * Publishing a draft this build could not fully read: what goes live is what
 * the editor shows, so the part it cannot show is dropped first.
 */
export function PublishIncompleteDialog({
  lang,
  onConfirm,
  ...open
}: Open & { lang: UiLang; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      {...open}
      lang={lang}
      icon={<TriangleAlert size={19} />}
      title={tri(
        lang,
        "Publicar sem a parte que não aparece aqui?",
        "Publish without the part not shown here?",
        "¿Publicar sin la parte que no aparece aquí?",
      )}
      description={tri(
        lang,
        "Parte do rascunho foi criada por uma versão mais nova do uloggd e não pode ser mostrada neste editor. Ao publicar, ela é removida e os visitantes passam a ver exatamente o que está na tela.",
        "Part of the draft was made by a newer version of uloggd and cannot be shown in this editor. Publishing removes it, and visitors see exactly what is on screen.",
        "Parte del borrador se creó con una versión más nueva de uloggd y no se puede mostrar en este editor. Al publicar se quita, y los visitantes ven exactamente lo que está en pantalla.",
      )}
      confirm={tri(lang, "Publicar assim", "Publish as shown", "Publicar así")}
      onConfirm={onConfirm}
    />
  );
}

/**
 * Leaving the editor when the save it tried first did not go through: the
 * reason, and a choice between staying to fix it and leaving without it.
 */
export function LeaveDialog({
  lang,
  reason,
  onConfirm,
  ...open
}: Open & { lang: UiLang; reason: string; onConfirm: () => void }) {
  return (
    <ConfirmDialog
      {...open}
      lang={lang}
      icon={<TriangleAlert size={19} />}
      title={tri(
        lang,
        "Sair sem salvar?",
        "Leave without saving?",
        "¿Salir sin guardar?",
      )}
      description={reason}
      cancel={tri(
        lang,
        "Continuar editando",
        "Keep editing",
        "Seguir editando",
      )}
      confirm={tri(
        lang,
        "Sair mesmo assim",
        "Leave anyway",
        "Salir de todos modos",
      )}
      onConfirm={onConfirm}
    />
  );
}

export function ConflictDialog({
  lang,
  open,
  onClose,
  onReload,
  onKeep,
}: {
  lang: UiLang;
  open: boolean;
  onClose: () => void;
  onReload: () => void;
  onKeep: () => void;
}) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={dialogClass} data-studio-conflict>
          <span
            aria-hidden
            className="grid size-11 place-items-center rounded-10 bg-warning/12 text-warning"
          >
            <TriangleAlert size={19} />
          </span>
          <div className="flex flex-col gap-1.5">
            <Dialog.Title className="text-17 font-semibold text-balance">
              {tri(
                lang,
                "O rascunho mudou em outro lugar",
                "The draft changed somewhere else",
                "El borrador cambió en otro lugar",
              )}
            </Dialog.Title>
            <Dialog.Description className="text-13 leading-relaxed text-pretty text-dim">
              {tri(
                lang,
                "Outra aba ou outro aparelho salvou este layout depois que você abriu o editor. Recarregue para continuar daquela versão, ou mantenha a sua e substitua a outra.",
                "Another tab or device saved this layout after you opened the editor. Reload to continue from that version, or keep yours and replace the other.",
                "Otra pestaña u otro dispositivo guardó este diseño después de que abriste el editor. Recarga para seguir desde esa versión, o mantén la tuya y reemplaza la otra.",
              )}
            </Dialog.Description>
          </div>
          <footer className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              data-ui
              className={cn(secondaryActionClass, "min-h-10 cursor-pointer")}
              onClick={() => {
                onClose();
                onKeep();
              }}
            >
              {tri(lang, "Manter o meu", "Keep mine", "Mantener el mío")}
            </button>
            <button
              type="button"
              data-ui
              className={cn(
                publishButtonClass,
                "min-h-10 rounded-10 px-4 text-13",
              )}
              onClick={() => {
                onClose();
                onReload();
              }}
            >
              {tri(lang, "Recarregar", "Reload", "Recargar")}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Leaving with a draft that is saved but not published: the profile the
 * editor leaves for shows the published copy, so leaving as it is would land
 * on a page without the edits. Three ways out of the question, the safe one
 * (keep editing) first.
 */
export function ExitDraftDialog({
  lang,
  open,
  onOpenChange,
  publishing,
  onPublish,
  onLeave,
}: {
  lang: UiLang;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Publishing before leaving: the button waits and says so. */
  publishing: boolean;
  onPublish: () => void;
  onLeave: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content
          className={cn(dialogClass, "w-[min(520px,calc(100vw-24px))]")}
          data-studio-exit-draft
        >
          <span
            aria-hidden
            className="grid size-11 place-items-center rounded-10 bg-brand-wash text-brand-bright"
          >
            <Upload size={19} />
          </span>
          <div className="flex flex-col gap-1.5">
            <Dialog.Title className="text-17 font-semibold text-balance">
              {tri(
                lang,
                "Publicar antes de sair?",
                "Publish before leaving?",
                "¿Publicar antes de salir?",
              )}
            </Dialog.Title>
            <Dialog.Description className="text-13 leading-relaxed text-pretty text-dim">
              {tri(
                lang,
                "Suas alterações estão salvas como rascunho, mas ainda não foram publicadas: o seu perfil continua mostrando a versão anterior até você publicar.",
                "Your changes are saved as a draft but not published yet: your profile keeps showing the earlier version until you publish.",
                "Tus cambios están guardados como borrador, pero aún no se publicaron: tu perfil sigue mostrando la versión anterior hasta que publiques.",
              )}
            </Dialog.Description>
          </div>
          <footer className="flex flex-wrap justify-end gap-2 max-sm:*:flex-1">
            <Dialog.Close
              data-ui
              className={cn(secondaryActionClass, "min-h-10 cursor-pointer")}
            >
              {tri(
                lang,
                "Continuar editando",
                "Keep editing",
                "Seguir editando",
              )}
            </Dialog.Close>
            <button
              type="button"
              data-ui
              className={cn(secondaryActionClass, "min-h-10 cursor-pointer")}
              onClick={onLeave}
            >
              {tri(
                lang,
                "Sair com rascunho",
                "Leave with draft",
                "Salir con borrador",
              )}
            </button>
            <button
              type="button"
              data-ui
              aria-busy={publishing || undefined}
              className={cn(
                publishButtonClass,
                "min-h-10 rounded-10 px-4 text-13",
              )}
              onClick={() => {
                if (!publishing) onPublish();
              }}
            >
              {publishing && (
                <LoaderCircle size={14} aria-hidden className="animate-spin" />
              )}
              {publishing
                ? tri(lang, "Publicando…", "Publishing…", "Publicando…")
                : tri(
                    lang,
                    "Publicar e sair",
                    "Publish and leave",
                    "Publicar y salir",
                  )}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ShortcutsDialog({
  lang,
  open,
  onOpenChange,
}: {
  lang: UiLang;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const mod = usePlatformMod();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content
          className={cn(
            dialogClass,
            "max-h-[calc(100dvh-24px)] w-[min(520px,calc(100vw-24px))] gap-3",
          )}
          data-studio-shortcuts
        >
          <header className="flex items-center justify-between gap-3">
            <Dialog.Title className="text-17 font-semibold">
              {tri(
                lang,
                "Atalhos do teclado",
                "Keyboard shortcuts",
                "Atajos de teclado",
              )}
            </Dialog.Title>
            <Dialog.Close
              aria-label={uiText(lang).close}
              data-ui
              className={iconButtonClass}
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <div className="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1">
            {shortcutGroups(lang, mod).map((group) => (
              <section key={group.title} className="flex flex-col gap-1">
                <h3 className="text-10 font-[650] tracking-[0.06em] text-muted uppercase">
                  {group.title}
                </h3>
                <dl className="flex flex-col">
                  {group.rows.map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center justify-between gap-4 border-b border-line py-2.5 last:border-b-0"
                    >
                      <dt className="min-w-0 text-13 text-dim">{row.label}</dt>
                      <dd className="flex flex-none flex-wrap items-center justify-end gap-1">
                        {row.keys.map((one) => (
                          <kbd
                            key={one}
                            className="inline-flex h-6 min-w-6 items-center justify-center rounded-6 border border-line-strong bg-inset px-1.5 font-[inherit] text-11 font-semibold whitespace-nowrap text-fg"
                          >
                            {one}
                          </kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
          <Dialog.Description className="text-11 leading-normal text-muted">
            {tri(
              lang,
              "Enquanto você digita num campo, as teclas são do campo.",
              "While you type in a field, the keys are the field's.",
              "Mientras escribes en un campo, las teclas son del campo.",
            )}
          </Dialog.Description>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
