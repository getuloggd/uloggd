"use client";

import { api, ApiError, settle } from "@/shared/api/api-client";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  Eraser,
  Eye,
  Images,
  LibraryBig,
  ListTree,
  LoaderCircle,
  MessageSquare,
  Route,
  ShieldCheck,
  Star,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  SettingsCard,
  settingsButtonClass,
  settingsDangerButtonClass,
  settingsErrorClass,
  settingsQuietButtonClass,
  settingsResultClass,
  settingsRowClass,
} from "./settings-card";
import {
  PresenceFields,
  presenceAskFrom,
  presenceBody,
  presenceReady,
  type PresenceAsk,
} from "./presence-proof";
import { cancelsRow } from "./settings-parts";

/**
 * What can be cleared, one at a time.
 *
 * Deleting the account is deliberately not here: it already lives in the
 * General tab, and two paths to the most destructive action on the site means
 * two places to keep correct forever. This tab is about the data inside a
 * living account.
 */
const CATEGORIES: {
  id: string;
  Icon: LucideIcon;
  label: (lang: UiLang) => string;
  note: (lang: UiLang) => string;
}[] = [
  {
    id: "library",
    Icon: LibraryBig,
    label: (lang) => tri(lang, "Biblioteca", "Library", "Biblioteca"),
    note: (lang) =>
      tri(
        lang,
        "Todos os jogos salvos, com status, notas e cópias.",
        "Every saved game, with its status, notes and copies.",
        "Todos los juegos guardados, con estado, notas y copias.",
      ),
  },
  {
    id: "reviews",
    Icon: Star,
    label: (lang) => uiText(lang).reviews,
    note: (lang) =>
      tri(
        lang,
        "Tudo que você escreveu.",
        "Everything you wrote.",
        "Todo lo que escribiste.",
      ),
  },
  {
    id: "sessions",
    Icon: BookOpen,
    label: (lang) => uiText(lang).sessions,
    note: (lang) =>
      tri(
        lang,
        "Registros do diário, com imagens.",
        "Journal entries, with their images.",
        "Registros del diario, con sus imágenes.",
      ),
  },
  {
    id: "journeys",
    Icon: Route,
    label: (lang) => uiText(lang).journeys,
    note: (lang) =>
      tri(
        lang,
        "As sessões ficam, apenas soltas da jornada.",
        "The sessions stay, just detached from the journey.",
        "Las sesiones quedan, solo separadas del recorrido.",
      ),
  },
  {
    id: "lists",
    Icon: ListTree,
    label: (lang) => uiText(lang).lists,
    note: (lang) =>
      tri(
        lang,
        "Coleções, rankings e tier lists.",
        "Collections, rankings and tier lists.",
        "Colecciones, rankings y tier lists.",
      ),
  },
  {
    id: "screenshots",
    Icon: Images,
    label: (lang) => uiText(lang).gallery,
    note: (lang) =>
      tri(
        lang,
        "Shots e clips, com os arquivos guardados no armazenamento de mídia do site.",
        "Shots and clips, with their files in the site's media storage.",
        "Shots y clips, con sus archivos en el almacenamiento de medios del sitio.",
      ),
  },
  {
    id: "comments",
    Icon: MessageSquare,
    label: (lang) => uiText(lang).comments,
    note: (lang) =>
      tri(
        lang,
        "Os seus, em qualquer lugar do site.",
        "Yours, anywhere on the site.",
        "Los tuyos, en cualquier parte del sitio.",
      ),
  },
  {
    id: "views",
    Icon: Eye,
    label: (lang) =>
      tri(
        lang,
        "Vistos recentemente",
        "Recently viewed",
        "Vistos recientemente",
      ),
    note: (lang) =>
      tri(
        lang,
        "O que a busca lembra que você abriu.",
        "What search remembers you opened.",
        "Lo que la búsqueda recuerda que abriste.",
      ),
  },
];

/** "everything" is the one category that is not in the list above. */
const EVERYTHING = "everything";

/**
 * The clear itself. A plain fetch rather than `api.delete`, which sends no
 * body: the proof that it is the owner asking (a password, or a code) goes
 * in the body, never in the address, where it would be written into every
 * log the request passes through. The error is the client's own ApiError,
 * so `settle` and the reason reader treat it like any other answer.
 */
async function eraseRequest(
  category: string,
  proof: { password?: string; code?: string },
): Promise<{ data: { removed: number } }> {
  const response = await viewerFetch(
    `/api/v1/account/data?category=${encodeURIComponent(category)}`,
    {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(proof),
    },
  );
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || !("data" in payload)) {
    const { code, message, ...extra } = (payload?.error ?? {}) as {
      code?: string;
      message?: string;
    } & Record<string, unknown>;
    throw new ApiError(
      code ?? "internal",
      message ?? "The request could not be completed.",
      response.ok ? 502 : response.status,
      extra,
    );
  }
  return payload as { data: { removed: number } };
}

/**
 * Export first, then clearing, category by category or all at once.
 *
 * Export sits above the erasure on purpose: clearing is only a reasonable
 * thing to offer when the person could have kept a copy first, and the order
 * on the page is the cheapest way to say so.
 *
 * Every clear, one category or all of them, goes through `erase`. A step that
 * has to come before any removal (proving it is really the owner, say) goes
 * there once and covers both.
 */
export function DataSettings({
  lang,
  username,
  hasPassword,
}: {
  lang: UiLang;
  username: string;
  /**
   * Whether the account signs in with a password, when the page knows. With
   * one, every clear asks for it before the request goes out; without one, or
   * unknown, the server says on the first try what it needs (the password, a
   * fresh sign-in or a code) and the clear asks for that.
   */
  hasPassword?: boolean | null;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [armed, setArmed] = useState<string | null>(null);
  // Two failures, each beside its own button. A failed export used to be
  // reported under "Limpar tudo", where it read as the clearing failing.
  const [exportError, setExportError] = useState(false);
  const [exported, setExported] = useState(false);
  const [eraseError, setEraseError] = useState<string | null>(null);
  const [everythingOpen, setEverythingOpen] = useState(false);
  const [typed, setTyped] = useState("");
  // Proof that it is the owner asking, for whichever clear is waiting on it:
  // one category, in the dialog below, or everything, in its own dialog.
  const [proofFor, setProofFor] = useState<string | null>(null);
  const [ask, setAsk] = useState<PresenceAsk | null>(null);
  const [asked, setAsked] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const passwordAsk: PresenceAsk | null = hasPassword
    ? { need: "password", wrong: false }
    : null;
  const proven = presenceReady(ask, password, code);
  const expected = `@${username}`;
  const clearButtons = useRef<Record<string, HTMLButtonElement | null>>({});
  const cancelButtons = useRef<Record<string, HTMLButtonElement | null>>({});
  // Where focus goes once the row has redrawn. Arming swaps the focused
  // Limpar for the Confirmar/Cancelar pair, and without this the keyboard and
  // the screen reader fell back to the top of the page.
  const focusNext = useRef<{ id: string; on: "clear" | "cancel" } | null>(null);

  useEffect(() => {
    const next = focusNext.current;
    if (!next || pending) return;
    focusNext.current = null;
    (next.on === "cancel" ? cancelButtons : clearButtons).current[
      next.id
    ]?.focus();
  }, [armed, pending]);

  function arm(id: string) {
    focusNext.current = { id, on: "cancel" };
    setArmed(id);
    setResult(null);
    setEraseError(null);
  }

  function disarm() {
    if (armed) focusNext.current = { id: armed, on: "clear" };
    setArmed(null);
  }

  async function download() {
    setPending("export");
    setExportError(false);
    setExported(false);
    const { data, error: failed } = await settle(
      api.get<{ data: unknown }>("/account/export"),
    );
    setPending(null);
    if (failed || !data) {
      setExportError(true);
      return;
    }
    // Built here rather than pointing at an endpoint: the document is already
    // in memory and a round trip would only add a place for it to be cached.
    // The link is attached while it is clicked and the address kept a while:
    // revoked in the same tick, some browsers dropped the download.
    const blob = new Blob([JSON.stringify(data, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `uloggd-${username}-${new Date().toISOString().slice(0, 10)}.json`;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setExported(true);
  }

  function forgetProof() {
    setAsk(null);
    setAsked(false);
    setPassword("");
    setCode("");
  }

  function closeProof() {
    setProofFor(null);
    setEraseError(null);
    forgetProof();
  }

  async function erase(category: string) {
    if (pending) return;
    // An account with a password is asked for it before anything is sent, so
    // the first click is not spent on a refusal.
    if (category !== EVERYTHING && passwordAsk && proofFor !== category) {
      setEraseError(null);
      setAsk(passwordAsk);
      setAsked(false);
      setProofFor(category);
      return;
    }
    setPending(category);
    setEraseError(null);
    const { data, error: failed } = await settle(
      eraseRequest(category, presenceBody(ask, password, code)),
    );
    const needed = failed ? presenceAskFrom(failed) : null;
    if (needed) {
      // Not a failure: the server wants to know it is the owner asking.
      setPending(null);
      setPassword("");
      setCode("");
      setAsk(needed);
      setAsked(true);
      if (category !== EVERYTHING) setProofFor(category);
      return;
    }
    setPending(null);
    if (failed) {
      // Inside a dialog the failure is drawn there and the dialog stays, with
      // what was typed; on a row the row goes back to its Limpar button.
      if (category !== EVERYTHING && proofFor !== category) {
        focusNext.current = { id: category, on: "clear" };
        setArmed(null);
      }
      setEraseError(
        tri(
          lang,
          "Não foi possível limpar. Nada foi removido, tente de novo.",
          "Could not clear. Nothing was removed, try again.",
          "No se pudo limpiar. No se eliminó nada, inténtalo de nuevo.",
        ),
      );
      return;
    }
    if (category !== EVERYTHING)
      focusNext.current = { id: category, on: "clear" };
    setArmed(null);
    setProofFor(null);
    forgetProof();
    setEverythingOpen(false);
    setTyped("");
    const name =
      category === EVERYTHING
        ? tri(lang, "Tudo", "Everything", "Todo")
        : (CATEGORIES.find((item) => item.id === category)?.label(lang) ??
          category);
    // The row count, not a flat "done": telling someone their data is gone
    // when there was none to remove is a claim, not a confirmation.
    const removed = data?.removed ?? 0;
    setResult(
      tri(
        lang,
        `${name}: ${removed} ${removed === 1 ? "registro removido" : "registros removidos"}.`,
        `${name}: ${removed} ${removed === 1 ? "record removed" : "records removed"}.`,
        `${name}: ${removed} ${removed === 1 ? "registro eliminado" : "registros eliminados"}.`,
      ),
    );
    router.refresh();
  }

  const armedLabel = CATEGORIES.find((item) => item.id === armed)?.label(lang);
  const proofLabel =
    CATEGORIES.find((item) => item.id === proofFor)?.label(lang) ?? "";

  return (
    <div className="grid min-w-0 gap-3">
      <SettingsCard
        id="data-export-title"
        icon={Download}
        title={tri(lang, "Exportar dados", "Export data", "Exportar datos")}
        description={tri(
          lang,
          "Um arquivo JSON com tudo que você escreveu aqui: biblioteca e cópias, avaliações, sessões, jornadas, listas com seus jogos, tier lists, premiações, curtidas, shots e clips, comentários e minérios.",
          "A JSON file with everything you wrote here: library and copies, reviews, sessions, journeys, lists with their games, tier lists, awards, likes, shots and clips, comments and minerals.",
          "Un archivo JSON con todo lo que escribiste aquí: biblioteca y copias, reseñas, sesiones, recorridos, listas con sus juegos, tier lists, premios, me gusta, shots y clips, comentarios y minerales.",
        )}
      >
        <ExportButton
          lang={lang}
          busy={pending === "export"}
          disabled={pending !== null}
          onClick={() => void download()}
        />
        <ExportStatus lang={lang} failed={exportError} done={exported} />
      </SettingsCard>

      <SettingsCard
        id="data-clear-title"
        icon={Database}
        title={tri(lang, "Limpar dados", "Clear data", "Limpiar datos")}
        description={tri(
          lang,
          "Removido para sempre, uma categoria por vez. Não dá para desfazer.",
          "Removed for good, one category at a time. There is no undo.",
          "Eliminado para siempre, una categoría a la vez. No hay deshacer.",
        )}
      >
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(340px,100%),1fr))] gap-2 p-0">
          {CATEGORIES.map(({ id, Icon, label, note }) => (
            <li
              key={id}
              className={cn(settingsRowClass, "max-[480px]:flex-wrap")}
            >
              <Icon
                className="flex-none text-dim max-[480px]:hidden"
                size={16}
                aria-hidden
              />
              <span className="grid min-w-0 flex-1 gap-0.5 max-[480px]:basis-full">
                <strong className="text-12 font-semibold text-fg">
                  {label(lang)}
                </strong>
                <small className="text-11 leading-[1.4] text-dim">
                  {note(lang)}
                </small>
              </span>
              {armed === id ? (
                <span
                  className="flex flex-none gap-1.5 max-[480px]:w-full max-[480px]:*:flex-1"
                  onKeyDown={(event) => {
                    if (pending === null && cancelsRow(event)) disarm();
                  }}
                >
                  {/* Only the armed state is red: a row of red buttons stops
                      meaning anything, and the first click is not the one
                      that destroys. */}
                  <button
                    type="button"
                    className={settingsDangerButtonClass}
                    data-ui
                    aria-label={tri(
                      lang,
                      `Confirmar limpeza de ${label(lang)}`,
                      `Confirm clearing ${label(lang)}`,
                      `Confirmar limpieza de ${label(lang)}`,
                    )}
                    onClick={() => void erase(id)}
                    disabled={pending !== null}
                  >
                    {pending === id ? (
                      <LoaderCircle className="spin" size={13} aria-hidden />
                    ) : null}
                    {t.confirm}
                  </button>
                  <button
                    type="button"
                    className={settingsQuietButtonClass}
                    data-ui
                    ref={(node) => {
                      cancelButtons.current[id] = node;
                    }}
                    onClick={disarm}
                    disabled={pending !== null}
                  >
                    {t.cancel}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className={cn(
                    settingsButtonClass,
                    "hover:not-disabled:border-danger hover:not-disabled:text-danger max-[480px]:w-full",
                  )}
                  data-ui
                  ref={(node) => {
                    clearButtons.current[id] = node;
                  }}
                  aria-label={tri(
                    lang,
                    `Limpar ${label(lang)}`,
                    `Clear ${label(lang)}`,
                    `Limpiar ${label(lang)}`,
                  )}
                  onClick={() => arm(id)}
                  disabled={pending !== null}
                >
                  <Trash2 size={13} aria-hidden />
                  {t.clear}
                </button>
              )}
            </li>
          ))}
        </ul>
        <span className="sr-only" aria-live="polite">
          {armedLabel
            ? tri(
                lang,
                `Confirme para limpar ${armedLabel}. Não dá para desfazer.`,
                `Confirm to clear ${armedLabel}. There is no undo.`,
                `Confirma para limpiar ${armedLabel}. No hay deshacer.`,
              )
            : ""}
        </span>

        {/* All eight at once, in one transaction. Kept inside the same card
            rather than a card of its own: it is the same action at a larger
            radius, not a different kind of action. It asks in a dialog with
            the account's handle typed out, the way deleting the account does,
            because two clicks on the same spot is too little for it. */}
        <div
          className={cn(
            settingsRowClass,
            "border-danger/30 bg-transparent max-[480px]:flex-wrap",
          )}
        >
          <span className="grid min-w-0 flex-1 gap-0.5 max-[480px]:basis-full">
            <strong className="text-12 font-semibold text-fg">
              {tri(lang, "Limpar tudo", "Clear everything", "Limpiar todo")}
            </strong>
            <small className="text-11 leading-[1.4] text-dim">
              {tri(
                lang,
                "Todas as categorias acima de uma vez. A conta e o perfil ficam.",
                "Every category above at once. The account and profile stay.",
                "Todas las categorías de arriba a la vez. La cuenta y el perfil quedan.",
              )}
            </small>
          </span>
          <button
            type="button"
            className={cn(
              settingsButtonClass,
              "hover:not-disabled:border-danger hover:not-disabled:text-danger max-[480px]:w-full",
            )}
            data-ui
            onClick={() => {
              setArmed(null);
              setResult(null);
              setEraseError(null);
              setTyped("");
              forgetProof();
              setAsk(passwordAsk);
              setEverythingOpen(true);
            }}
            disabled={pending !== null}
          >
            <Eraser size={13} aria-hidden />
            {tri(lang, "Limpar tudo", "Clear everything", "Limpiar todo")}
          </button>
        </div>

        {result && (
          <p className={settingsResultClass} role="status">
            <CheckCircle2 className="mt-px flex-none" size={14} aria-hidden />
            {result}
          </p>
        )}
        {eraseError && !everythingOpen && !proofFor && (
          <p className={settingsErrorClass} role="alert">
            <AlertTriangle className="mt-px flex-none" size={14} aria-hidden />
            {eraseError}
          </p>
        )}
      </SettingsCard>

      <Dialog.Root
        open={everythingOpen}
        onOpenChange={(open) => {
          if (!open && pending !== EVERYTHING) {
            setEverythingOpen(false);
            setTyped("");
            setEraseError(null);
            forgetProof();
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "md", tone: "danger" })}
          >
            <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
              <Eraser size={20} />
            </span>
            <div>
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Limpar tudo?",
                  "Clear everything?",
                  "¿Limpiar todo?",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Isto apaga para sempre, de uma vez, tudo o que está abaixo. A conta e o perfil ficam.",
                  "This removes everything below for good, all at once. The account and profile stay.",
                  "Esto borra para siempre, de una vez, todo lo de abajo. La cuenta y el perfil quedan.",
                )}
              </Dialog.Description>
            </div>
            <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
              {CATEGORIES.map(({ id, label }) => (
                <li
                  key={id}
                  className="rounded-6 border border-edge bg-inset px-2 py-1 text-11 font-semibold text-dim"
                >
                  {label(lang)}
                </li>
              ))}
            </ul>
            <div className="grid gap-2 rounded-10 border border-edge bg-inset p-3">
              <p className="m-0 text-12 leading-relaxed text-dim">
                {tri(
                  lang,
                  "Quer guardar uma cópia? Baixe o arquivo antes de confirmar.",
                  "Want to keep a copy? Download the file before you confirm.",
                  "¿Quieres guardar una copia? Descarga el archivo antes de confirmar.",
                )}
              </p>
              <ExportButton
                lang={lang}
                busy={pending === "export"}
                disabled={pending !== null}
                onClick={() => void download()}
                before
              />
              <ExportStatus lang={lang} failed={exportError} done={exported} />
            </div>
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (typed.trim() === expected && proven) void erase(EVERYTHING);
              }}
            >
              <div className="grid gap-2">
                <label
                  htmlFor="data-clear-everything-confirm"
                  className="text-12 font-medium text-dim"
                >
                  {tri(
                    lang,
                    `Para confirmar, digite ${expected}`,
                    `To confirm, type ${expected}`,
                    `Para confirmar, escribe ${expected}`,
                  )}
                </label>
                <input
                  id="data-clear-everything-confirm"
                  className="h-11 w-full rounded-10 border border-field bg-(--field-fill) px-3 text-13 text-fg outline-0 focus:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60"
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={expected}
                  disabled={pending === EVERYTHING}
                />
                {ask && (
                  <PresenceFields
                    lang={lang}
                    ask={ask}
                    password={password}
                    onPassword={setPassword}
                    code={code}
                    onCode={setCode}
                    disabled={pending === EVERYTHING}
                    id="data-clear-everything"
                    focus={asked}
                  />
                )}
                {eraseError && (
                  <p className={settingsErrorClass} role="alert">
                    <AlertTriangle
                      className="mt-px flex-none"
                      size={14}
                      aria-hidden
                    />
                    {eraseError}
                  </p>
                )}
              </div>
              <footer className={dialogFooterClass}>
                <Dialog.Close
                  className={dialogActionClass()}
                  data-ui
                  disabled={pending === EVERYTHING}
                >
                  {t.cancel}
                </Dialog.Close>
                <button
                  type="submit"
                  className={dialogActionClass({ tone: "danger" })}
                  data-ui
                  disabled={
                    typed.trim() !== expected || !proven || pending !== null
                  }
                >
                  {pending === EVERYTHING ? (
                    <LoaderCircle className="spin" size={15} aria-hidden />
                  ) : (
                    <Eraser size={15} aria-hidden />
                  )}
                  {tri(lang, "Apagar tudo", "Clear everything", "Borrar todo")}
                </button>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* One category, once the server wants to know it is the owner asking
          (or before the first request, for an account with a password). */}
      <Dialog.Root
        open={proofFor !== null}
        onOpenChange={(open) => {
          if (!open && pending === null) closeProof();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
              <ShieldCheck size={20} />
            </span>
            <div>
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Confirme que é você",
                  "Confirm it is you",
                  "Confirma que eres tú",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  `Limpar ${proofLabel} apaga para sempre. Não dá para desfazer.`,
                  `Clearing ${proofLabel} removes it for good. There is no undo.`,
                  `Limpiar ${proofLabel} lo borra para siempre. No hay deshacer.`,
                )}
              </Dialog.Description>
            </div>
            <form
              className="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (proofFor && proven) void erase(proofFor);
              }}
            >
              {ask && (
                <PresenceFields
                  lang={lang}
                  ask={ask}
                  password={password}
                  onPassword={setPassword}
                  code={code}
                  onCode={setCode}
                  disabled={pending !== null}
                  id="data-clear-proof"
                  focus={asked}
                />
              )}
              {eraseError && (
                <p className={settingsErrorClass} role="alert">
                  <AlertTriangle
                    className="mt-px flex-none"
                    size={14}
                    aria-hidden
                  />
                  {eraseError}
                </p>
              )}
              <footer className={dialogFooterClass}>
                <Dialog.Close
                  className={dialogActionClass()}
                  data-ui
                  disabled={pending !== null}
                >
                  {t.cancel}
                </Dialog.Close>
                <button
                  type="submit"
                  className={dialogActionClass({ tone: "danger" })}
                  data-ui
                  disabled={!proven || pending !== null}
                >
                  {pending !== null && pending === proofFor ? (
                    <LoaderCircle className="spin" size={15} aria-hidden />
                  ) : (
                    <Trash2 size={15} aria-hidden />
                  )}
                  {t.clear}
                </button>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function ExportButton({
  lang,
  busy,
  disabled,
  onClick,
  before = false,
}: {
  lang: UiLang;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
  /** Worded as a step before clearing, inside the "Limpar tudo" dialog. */
  before?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(settingsButtonClass, "justify-self-start")}
      data-ui
      onClick={onClick}
      disabled={disabled}
    >
      {busy ? (
        <LoaderCircle className="spin" size={15} aria-hidden />
      ) : (
        <Download size={15} aria-hidden />
      )}
      {before
        ? tri(
            lang,
            "Baixar meus dados antes",
            "Download my data first",
            "Descargar mis datos antes",
          )
        : tri(
            lang,
            "Baixar meus dados",
            "Download my data",
            "Descargar mis datos",
          )}
    </button>
  );
}

function ExportStatus({
  lang,
  failed,
  done,
}: {
  lang: UiLang;
  failed: boolean;
  done: boolean;
}) {
  if (failed)
    return (
      <div className={settingsErrorClass} role="alert">
        <AlertTriangle className="mt-px flex-none" size={14} aria-hidden />
        {tri(
          lang,
          "Não foi possível gerar o arquivo. Tente de novo em instantes.",
          "Could not build the file. Try again in a moment.",
          "No se pudo generar el archivo. Inténtalo de nuevo en un momento.",
        )}
      </div>
    );
  if (done)
    return (
      <div className={settingsResultClass} role="status">
        <CheckCircle2 className="mt-px flex-none" size={14} aria-hidden />
        {tri(
          lang,
          "Arquivo gerado. Confira os downloads do navegador.",
          "File ready. Check your browser's downloads.",
          "Archivo generado. Revisa las descargas del navegador.",
        )}
      </div>
    );
  return null;
}
