"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { defaultLayout } from "@/features/profile/layout/default-layout";
import type {
  BlockType,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import type { Outcome } from "@/features/profile/layout/layout-operations";
import {
  readStoredLayout,
  readStoredLayoutReport,
  validateLayout,
} from "@/features/profile/layout/layout-validation";
import { api, ApiError } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  NO_CORRECTIONS,
  afterCorrection,
  afterPublish,
  amend as amendHistory,
  record,
  redo as redoHistory,
  resetHistory,
  startHistory,
  undo as undoHistory,
  type LayoutHistory,
} from "./layout-history";
import {
  LayoutSaver,
  publishPresent,
  type SaveResult,
  type SaveStatus,
} from "./layout-saver";
import { shareUnchanged } from "./layout-sharing";
import { refusalMessage, refusedType } from "./studio-text";

/**
 * The editor's state: the document with its undo history, what is selected,
 * the autosave's status and what visitors currently see.
 *
 * The document only changes through `run`, which applies one of the pure
 * operations and records the result as one step, or through undo and redo.
 * Every change goes to the saver, which decides when to send it. Refusals are
 * said out loud (`notice`), never swallowed.
 */

/** What `GET /api/v1/profile/layout` answers. */
export type StudioInitial = {
  draft: ProfileLayout;
  published: ProfileLayout | null;
  version: number;
  published_version: number | null;
  published_at: string | null;
  updated_at: string | null;
  customized: boolean;
  /**
   * The stored draft held something this build cannot read (a block from a
   * newer release during a rolling deploy), so `draft` comes without it and
   * the next save drops it for good.
   */
  draft_incomplete: boolean;
  /**
   * Every layout media the owner holds, by public id, resolved to a URL and
   * its size: the draft may name any of them. The editor's media library
   * keeps this up to date as uploads land and removals go.
   */
  media?: Record<
    string,
    { url: string; width: number; height: number; animated?: boolean }
  >;
};

/**
 * An answer from `GET /api/v1/profile/layout`, read by this build. During a
 * rolling deploy the request can reach a replica still on the previous
 * build, which answers documents this one no longer draws (canvas sections
 * with no columns, a page background): the editor would throw drawing them,
 * and Discard would later apply such a published copy. Both documents go
 * through the read the server makes (`readStoredLayout`, with the default
 * for one it cannot read), so the editor only holds documents it can draw
 * and save. What the read takes out on purpose raises no warning; anything
 * else it leaves behind does, as on the server.
 */
export function readStudioAnswer(answer: StudioInitial): StudioInitial {
  const draft = readStoredLayoutReport(answer.draft);
  return {
    ...answer,
    draft: draft.layout ?? defaultLayout(),
    published: answer.published
      ? (readStoredLayout(answer.published) ?? defaultLayout())
      : null,
    draft_incomplete: answer.draft_incomplete || draft.incomplete,
  };
}

/**
 * What is selected: a block in a column, a section, or nothing, which is the
 * page.
 */
export type Selection =
  { kind: "block"; id: string } | { kind: "section"; id: string } | null;

export type Notice = { text: string; tone: "info" | "error"; n: number };

export type PublishedState = {
  layout: ProfileLayout | null;
  version: number | null;
  at: string | null;
};

export type RunOptions = {
  /** Same-key edits close together are one undo step (typing, a divider). */
  key?: string;
  /** The block type involved, for a refusal that names it. */
  type?: BlockType;
  /** What to announce when it worked. */
  message?: (layout: ProfileLayout, focus: string | undefined) => string;
};

async function saveLayout(
  layout: ProfileLayout,
  version: number,
): Promise<SaveResult> {
  // The server's check is the one that counts; this one spares a request the
  // server would refuse and says why at once.
  const checked = validateLayout(layout);
  if (!checked.ok)
    throw new ApiError("invalid_request", "The layout is not valid.", 400, {
      issues: checked.issues,
    });
  const { data } = await api.put<{ data: SaveResult }>("/profile/layout", {
    layout,
    version,
  });
  return data;
}

/**
 * A stable string for comparing two documents by value, whatever order each
 * object's keys came in. The stored read (`readStudioAnswer`, and the
 * server's) rebuilds sections with their keys in another order than
 * `defaultLayout` writes them, so a key that followed the order took the
 * untouched default for an edited layout: the palette lost its templates
 * card and a new profile had something to publish.
 */
export function layoutKey(layout: ProfileLayout) {
  return JSON.stringify(layout, (_key, value: unknown) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : value,
  );
}

export function useStudio(
  initial: StudioInitial,
  lang: UiLang,
  /** The profile being edited, to check who a resumed save would go to. */
  ownerId: string,
) {
  // The page asks the API from its own process, which runs this build, but
  // the last address it tries is the request's host, which can lead to the
  // other replica: the answer is read as a reload's is.
  const [start] = useState(() => readStudioAnswer(initial));
  const [history, setHistory] = useState<LayoutHistory>(() =>
    startHistory(start.draft),
  );
  const historyRef = useRef(history);
  const [selection, setSelection] = useState<Selection>(null);
  const [status, setStatus] = useState<SaveStatus>({
    state: "saved",
    at: initial.updated_at,
  });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [published, setPublished] = useState<PublishedState>({
    layout: start.published,
    version: start.published_version,
    at: start.published_at,
  });
  const [publishing, setPublishing] = useState(false);
  /**
   * Another editor saved between this one's last save and its Publish: the
   * server refused the publish with the version it holds. The saver is not
   * stopped (its save went through), so the studio asks the same question a
   * save conflict asks.
   */
  const [publishConflict, setPublishConflict] = useState<number | null>(null);
  // Nothing is saved on load or on a reload, not even the editor's own
  // corrections (`amend`), so an incomplete draft stays as it is on the
  // server until the owner makes an edit; once that edit has been saved,
  // the part this build could not read is gone and so is the warning.
  const [incomplete, setIncomplete] = useState(start.draft_incomplete);
  const [{ saver, inFlight }] = useState(() => {
    let previous: SaveStatus["state"] = "saved";
    // The save on the wire, if any: a reset waits for it rather than race it.
    const inFlight: { current: Promise<unknown> | null } = { current: null };
    const saver = new LayoutSaver({
      version: initial.version,
      savedAt: initial.updated_at,
      save: (layout, version) => {
        const request = saveLayout(layout, version);
        inFlight.current = request;
        return request;
      },
      onStatus: (next) => {
        if (previous === "saving" && next.state === "saved")
          setIncomplete(false);
        previous = next.state;
        setStatus(next);
      },
    });
    return { saver, inFlight };
  });

  useEffect(() => () => saver.dispose(), [saver]);

  // Back online: send what is waiting now rather than at the next backoff.
  useEffect(() => {
    const online = () => saver.retry();
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [saver]);

  const say = useCallback((text: string, tone: Notice["tone"] = "info") => {
    if (!text) return;
    setNotice((current) => ({ text, tone, n: (current?.n ?? 0) + 1 }));
  }, []);

  const replace = useCallback((next: LayoutHistory) => {
    historyRef.current = next;
    setHistory(next);
  }, []);

  /**
   * The editor's own corrections in this session (`afterCorrection`): kept
   * in a ref for the callbacks, and the published-as-corrected key in state
   * for the render.
   */
  const corrections = useRef(NO_CORRECTIONS);
  const [corrected, setCorrected] = useState<string | null>(null);
  const correct = useCallback((next: typeof NO_CORRECTIONS) => {
    corrections.current = next;
    setCorrected(next.corrected);
  }, []);

  /** A document from somewhere other than an operation, as one step. */
  const apply = useCallback(
    (next: ProfileLayout, key?: string) => {
      const current = historyRef.current;
      const shared = shareUnchanged(current.present, next);
      if (shared === current.present) return false;
      replace(record(current, shared, { key, at: Date.now() }));
      saver.change(shared);
      corrections.current = { ...corrections.current, edited: true };
      return true;
    },
    [replace, saver],
  );

  const publishedRef = useRef(published.layout);
  useEffect(() => {
    publishedRef.current = published.layout;
  }, [published.layout]);

  /**
   * A correction that follows from what is on screen rather than being an
   * edit (a box brought to its content's height, a frame to its picture's
   * proportions): the present changes without an undo step of its own, and
   * a refusal says nothing. Until the owner edits it is not saved: opening
   * the editor saves nothing, and two editors open on different devices do
   * not overwrite each other with measurements; once the owner has edited,
   * it is saved like an edit, so a height measured after the last change
   * (a block resized, a picture arriving) is not left behind. Publishing
   * always sends what is on screen, corrections included (`publishPresent`).
   */
  const amend = useCallback(
    (operate: (layout: ProfileLayout) => Outcome) => {
      const current = historyRef.current;
      const outcome = operate(current.present);
      if (!outcome.ok) return;
      const shared = shareUnchanged(current.present, outcome.layout);
      if (shared === current.present) return;
      const before = layoutKey(current.present);
      replace(amendHistory(current, shared));
      const next = afterCorrection(corrections.current, {
        before,
        after: layoutKey(shared),
        published: layoutKey(publishedRef.current ?? defaultLayout()),
      });
      correct(next.corrections);
      if (next.save) saver.change(shared);
    },
    [correct, replace, saver],
  );

  const run = useCallback(
    (operate: (layout: ProfileLayout) => Outcome, options: RunOptions = {}) => {
      const outcome = operate(historyRef.current.present);
      if (!outcome.ok) {
        say(
          refusalMessage(lang, outcome.reason, {
            type: refusedType(outcome, options.type),
          }),
          "error",
        );
        return null;
      }
      // A move to where the block already was changes nothing, and says
      // nothing either.
      const changed = apply(outcome.layout, options.key);
      if (changed && options.message)
        say(options.message(historyRef.current.present, outcome.focus));
      return outcome;
    },
    [apply, lang, say],
  );

  const step = useCallback(
    (direction: "undo" | "redo") => {
      const current = historyRef.current;
      const next =
        direction === "undo" ? undoHistory(current) : redoHistory(current);
      if (next === current) {
        say(
          direction === "undo"
            ? tri(
                lang,
                "Nada para desfazer.",
                "Nothing to undo.",
                "Nada que deshacer.",
              )
            : tri(
                lang,
                "Nada para refazer.",
                "Nothing to redo.",
                "Nada que rehacer.",
              ),
        );
        return;
      }
      replace(next);
      saver.change(next.present);
      corrections.current = { ...corrections.current, edited: true };
      say(
        direction === "undo"
          ? tri(lang, "Desfeito.", "Undone.", "Deshecho.")
          : tri(lang, "Refeito.", "Redone.", "Rehecho."),
      );
    },
    [lang, replace, saver, say],
  );

  const undo = useCallback(() => step("undo"), [step]);
  const redo = useCallback(() => step("redo"), [step]);

  /** The server's copy becomes the editor's: after a conflict or a reset. */
  const adopt = useCallback(
    (state: StudioInitial) => {
      replace(resetHistory(state.draft));
      saver.rebase(state.version, state.updated_at);
      setPublished({
        layout: state.published,
        version: state.published_version,
        at: state.published_at,
      });
      setIncomplete(state.draft_incomplete);
      correct(NO_CORRECTIONS);
      setPublishConflict(null);
      setSelection(null);
    },
    [correct, replace, saver],
  );

  const reload = useCallback(async () => {
    try {
      const { data } = await api.get<{ data: StudioInitial }>(
        "/profile/layout",
      );
      adopt(readStudioAnswer(data));
      say(
        tri(
          lang,
          "Layout recarregado do servidor.",
          "Layout reloaded from the server.",
          "Diseño recargado del servidor.",
        ),
      );
      return true;
    } catch {
      say(
        tri(
          lang,
          "Não foi possível recarregar. Tente de novo.",
          "Could not reload. Try again.",
          "No se pudo recargar. Inténtalo de nuevo.",
        ),
        "error",
      );
      return false;
    }
  }, [adopt, lang, say]);

  /** After a conflict: this editor's document wins, on the server's version. */
  const keepMine = useCallback(
    async (serverVersion: number) => {
      let version = serverVersion;
      if (version < 0) {
        // The conflict did not say which version won; ask.
        try {
          version = (await api.get<{ data: StudioInitial }>("/profile/layout"))
            .data.version;
        } catch {
          say(
            tri(
              lang,
              "Não foi possível falar com o servidor. Tente de novo.",
              "Could not reach the server. Try again.",
              "No se pudo contactar con el servidor. Inténtalo de nuevo.",
            ),
            "error",
          );
          return;
        }
      }
      if (saver.status.state === "conflict") saver.overwrite(version);
      else {
        // A refused publish: the saver's own state is fine, only its version
        // is behind. This document is saved on the server's version, and
        // Publish can go again.
        saver.rebase(version);
        saver.change(historyRef.current.present);
      }
      setPublishConflict(null);
    },
    [lang, saver, say],
  );

  const resetToDefault = useCallback(async () => {
    try {
      // Edits waiting to be sent are about to be thrown away, so they are not
      // sent; a save already on the wire is waited for, or its answer could
      // land after the reset and bring the old document back.
      saver.rebase(saver.baseVersion);
      await inFlight.current?.catch(() => undefined);
      await api.delete("/profile/layout");
      adopt({
        draft: defaultLayout(),
        published: null,
        version: 0,
        published_version: null,
        published_at: null,
        updated_at: null,
        customized: false,
        draft_incomplete: false,
      });
      say(
        tri(
          lang,
          "Perfil de volta ao layout padrão.",
          "Profile back to the default layout.",
          "Perfil de vuelta al diseño predeterminado.",
        ),
      );
      return true;
    } catch {
      say(
        tri(
          lang,
          "Não foi possível restaurar o padrão. Tente de novo.",
          "Could not restore the default. Try again.",
          "No se pudo restaurar el predeterminado. Inténtalo de nuevo.",
        ),
        "error",
      );
      return false;
    }
  }, [adopt, inFlight, lang, saver, say]);

  /** Back to what visitors see, as an edit that can be undone. */
  const discardDraft = useCallback(() => {
    const target = published.layout ?? defaultLayout();
    setSelection(null);
    if (apply(structuredClone(target)))
      say(
        tri(
          lang,
          "Rascunho descartado: o editor voltou ao que os visitantes veem.",
          "Draft discarded: the editor is back to what visitors see.",
          "Borrador descartado: el editor volvió a lo que ven los visitantes.",
        ),
      );
  }, [apply, lang, published.layout, say]);

  /**
   * Sends what is waiting now instead of after the pause, and resolves true
   * once the server holds what is on screen; false when a save is stopped on
   * a problem or will only be retried later. Leaving the editor waits on it.
   */
  const flush = useCallback(async () => {
    // Edits made while a save is in flight are sent after it.
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!(await saver.flush())) return false;
      if (!saver.unsaved) return true;
    }
    return !saver.unsaved;
  }, [saver]);

  /**
   * Tries the save again after the session ended and the owner signed in.
   * A save goes to whoever is signed in now, so it waits until that is known
   * to be the owner: signed in as another account in the other tab, this
   * document would otherwise land in that account's draft. `quiet` is for
   * the tab coming back into focus, which says nothing while still signed out.
   */
  const checkingSession = useRef(false);
  const resume = useCallback(
    async (quiet = false) => {
      if (saver.status.state !== "denied" || checkingSession.current) return;
      checkingSession.current = true;
      try {
        const { data } = await api.get<{ data: { id: string } }>("/profile");
        if (data.id === ownerId) saver.resume();
        else
          say(
            tri(
              lang,
              "Você entrou com outra conta. Entre com a conta deste perfil para salvar.",
              "You signed in with another account. Sign in with this profile's account to save.",
              "Iniciaste sesión con otra cuenta. Entra con la cuenta de este perfil para guardar.",
            ),
            "error",
          );
      } catch (error) {
        if (quiet) return;
        say(
          error instanceof ApiError &&
            (error.status === 401 || error.status === 403)
            ? tri(
                lang,
                "A sessão ainda não voltou. Entre de novo e tente outra vez.",
                "You are still signed out. Sign in again, then try again.",
                "La sesión aún no volvió. Entra de nuevo e inténtalo otra vez.",
              )
            : tri(
                lang,
                "Não foi possível verificar a sessão. Tente de novo.",
                "Could not check the session. Try again.",
                "No se pudo verificar la sesión. Inténtalo de nuevo.",
              ),
          "error",
        );
      } finally {
        checkingSession.current = false;
      }
    },
    [saver, ownerId, lang, say],
  );

  // Back in this tab after the session ended: the owner may have signed in
  // again in the tab the editor opened for it, so the save is tried again.
  useEffect(() => {
    const focus = () => void resume(true);
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [resume]);

  /**
   * Saves what is on screen, then publishes it, and resolves whether it went
   * live (leaving with "Publish and exit" waits on that). What is on screen
   * is always saved first (`publishPresent`), even without an edit: the
   * editor's corrections may not be stored yet, and an incomplete draft
   * holds a part this build cannot show, which publishing the stored copy
   * would put live while the editor shows it without (the callers ask
   * about that first).
   */
  const publish = useCallback(async (): Promise<boolean> => {
    if (publishing) return false;
    setPublishing(true);
    const failed = () => {
      say(
        tri(
          lang,
          "Não foi possível publicar: o rascunho ainda não está salvo.",
          "Could not publish: the draft is not saved yet.",
          "No se pudo publicar: el borrador aún no está guardado.",
        ),
        "error",
      );
      return false;
    };
    try {
      const done = await publishPresent(
        saver,
        () => historyRef.current.present,
        async (version) =>
          (
            await api.post<{
              data: { version: number; published_at: string };
            }>("/profile/layout/publish", { version })
          ).data,
      );
      if (!done) return failed();
      setPublished({
        layout: done.layout,
        version: done.answer.version,
        at: done.answer.published_at,
      });
      // What was corrected went live with the rest.
      correct(afterPublish(corrections.current));
      say(
        tri(
          lang,
          "Publicado. Os visitantes já veem este layout.",
          "Published. Visitors now see this layout.",
          "Publicado. Los visitantes ya ven este diseño.",
        ),
      );
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        const version = Number(error.extra.version);
        setPublishConflict(Number.isInteger(version) ? version : -1);
        return false;
      }
      say(
        tri(
          lang,
          "Não foi possível publicar. Tente de novo.",
          "Could not publish. Try again.",
          "No se pudo publicar. Inténtalo de nuevo.",
        ),
        "error",
      );
      return false;
    } finally {
      setPublishing(false);
    }
  }, [correct, lang, publishing, saver, say]);

  return {
    layout: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    selection,
    setSelection,
    status,
    notice,
    say,
    published,
    publishing,
    incomplete,
    publishConflict,
    dismissPublishConflict: () => setPublishConflict(null),
    run,
    amend,
    /** `corrected` above: the published copy with the editor's corrections. */
    corrected,
    apply,
    undo,
    redo,
    reload,
    keepMine,
    resetToDefault,
    discardDraft,
    publish,
    flush,
    resume,
    /** The saver's state now, for code that has just awaited a flush. */
    saveStatus: () => saver.status,
  };
}

export type Studio = ReturnType<typeof useStudio>;
