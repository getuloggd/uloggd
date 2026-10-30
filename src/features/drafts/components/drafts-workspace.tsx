"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  Camera,
  FilePen,
  Grid3x3,
  LayoutGrid,
  Layers3,
  LoaderCircle,
  NotebookPen,
  Pyramid,
  Star,
  Trash2,
  Trophy,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { api, settle } from "@/shared/api/api-client";
import { getMediaUrl } from "@/features/media/media-url";
import { RelativeTime } from "@/components/shared/relative-time";
import { SafeImage } from "@/features/media/components/safe-image";
import { DraftsListSkeleton } from "./drafts-skeleton";
import { LoadError } from "@/components/ui/load-error";
import {
  DRAFT_KINDS,
  draftHref,
  draftKindLabel,
  type DraftKind,
  type DraftSummary,
} from "@/features/drafts/drafts";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

type Page = {
  data: DraftSummary[];
  counts: Partial<Record<DraftKind, number>>;
  matching: number;
  has_more: boolean;
};

const ICONS: Record<DraftKind, typeof Star> = {
  review: Star,
  list: Layers3,
  screenshot: Camera,
  session: NotebookPen,
  award: Trophy,
};

/**
 * What a list draft will be, when it is a board: its mark and its word, the
 * ones its page's meta row wears. A collection keeps the list's own.
 */
function boardKind(draft: DraftSummary, lang: UiLang) {
  if (draft.kind !== "list") return null;
  if (draft.list_kind === "BINGO") return { icon: Grid3x3, label: "Bingo" };
  if (draft.list_kind !== "TIERLIST") return null;
  return draft.list_tier_shape === "PYRAMID"
    ? { icon: Pyramid, label: tri(lang, "Pirâmide", "Pyramid", "Pirámide") }
    : { icon: LayoutGrid, label: "Tierlist" };
}

/**
 * Everything somebody started and has not published, in one place.
 *
 * Filtered by kind, newest first, each with a way back into the composer it
 * came from and a way to throw it away. Throwing away a list or an award
 * draft deletes the list or the edition itself, because that is what the
 * draft is; the dialog says so before it happens.
 */
export function DraftsWorkspace({
  lang,
  initial,
}: {
  lang: UiLang;
  initial: Page;
}) {
  const t = uiText(lang);
  const [kind, setKind] = useState<DraftKind | null>(null);
  const [page, setPage] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  async function load(next: DraftKind | null) {
    setKind(next);
    setLoading(true);
    setError(false);
    const { data, error: failure } = await settle(
      api
        .get<Page>(`/drafts${next ? `?kind=${next}` : ""}`)
        .then((answer) => ({ data: answer })),
    );
    if (failure || !data) setError(true);
    else {
      setPage(data);
      setPageNumber(1);
    }
    setLoading(false);
  }

  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    const query = new URLSearchParams({ page: String(pageNumber + 1) });
    if (kind) query.set("kind", kind);
    const { data } = await settle(
      api.get<Page>(`/drafts?${query}`).then((answer) => ({ data: answer })),
    );
    if (data) {
      setPage((current) => ({
        ...data,
        data: [...current.data, ...data.data],
      }));
      setPageNumber((current) => current + 1);
    } else setError(true);
    setLoadingMore(false);
  }

  async function remove(draft: DraftSummary) {
    setRemoving(draft.id);
    const path =
      draft.kind === "list"
        ? `/lists/${draft.public_id}`
        : draft.kind === "award"
          ? `/awards/${draft.public_id}`
          : `/drafts/${draft.public_id}`;
    const { error: failure } = await settle(
      api.delete(path).then(() => ({ data: true })),
    );
    setRemoving(null);
    setConfirming(null);
    if (failure) {
      setError(true);
      return;
    }
    setPage((current) => ({
      ...current,
      data: current.data.filter((row) => row.id !== draft.id),
      counts: {
        ...current.counts,
        [draft.kind]: Math.max(0, (current.counts[draft.kind] ?? 1) - 1),
      },
    }));
  }

  const total = DRAFT_KINDS.reduce(
    (sum, one) => sum + (page.counts[one] ?? 0),
    0,
  );

  return (
    <section className="drafts-workspace">
      <nav
        className={tabBarClass({ className: "mt-3.5 mb-5" })}
        aria-label={tri(
          lang,
          "Tipos de rascunho",
          "Kinds of draft",
          "Tipos de borrador",
        )}
      >
        <button
          type="button"
          aria-current={kind === null ? "page" : undefined}
          onClick={() => void load(null)}
          className={tabClass()}
          data-ui
        >
          <FilePen size={14} />
          {t.all}{" "}
          <span className={tabCountClass({ count: total })}>{total}</span>
        </button>
        {DRAFT_KINDS.map((one) => {
          const Icon = ICONS[one];
          return (
            <button
              key={one}
              type="button"
              aria-current={kind === one ? "page" : undefined}
              onClick={() => void load(one)}
              className={tabClass()}
              data-ui
            >
              <Icon size={14} />
              {draftKindLabel(one, lang, true)}{" "}
              <span className={tabCountClass({ count: page.counts[one] ?? 0 })}>
                {page.counts[one] ?? 0}
              </span>
            </button>
          );
        })}
      </nav>

      {error && <LoadError lang={lang} onRetry={() => void load(kind)} />}

      {!page.data.length && loading && <DraftsListSkeleton count={3} />}

      {page.data.length ? (
        <ul className="drafts-list" aria-busy={loading || undefined}>
          {page.data.map((draft) => {
            const board = boardKind(draft, lang);
            const Icon = board?.icon ?? ICONS[draft.kind];
            const picture = draft.image_url
              ? getMediaUrl(draft.image_url)
              : (draft.game?.coverUrl ?? null);
            const owns = draft.kind === "list" || draft.kind === "award";
            return (
              <li key={`${draft.kind}-${draft.id}`} data-kind={draft.kind}>
                <Link className="drafts-row" href={draftHref(draft, lang)}>
                  <span
                    className="drafts-thumb"
                    data-wide={draft.kind === "screenshot" || undefined}
                    aria-hidden
                  >
                    {picture ? (
                      <SafeImage src={picture} alt="" fill sizes="96px" />
                    ) : (
                      <Icon size={20} />
                    )}
                  </span>
                  <span className="drafts-copy">
                    <small>
                      <Icon size={12} aria-hidden />
                      {board?.label ?? draftKindLabel(draft.kind, lang)}
                      {draft.game?.name ? ` · ${draft.game.name}` : ""}
                    </small>
                    <strong>
                      {draft.title ||
                        tri(lang, "Sem título", "Untitled", "Sin título")}
                    </strong>
                    <span>
                      {tri(lang, "Editado ", "Edited ", "Editado ")}
                      <RelativeTime value={draft.updated_at} lang={lang} />
                    </span>
                  </span>
                  <span className="drafts-continue">
                    {tri(lang, "Continuar", "Continue", "Continuar")}
                    <ArrowRight size={13} aria-hidden />
                  </span>
                </Link>
                {confirming === draft.id ? (
                  <span className="drafts-confirm" role="group">
                    <small>
                      {owns
                        ? tri(
                            lang,
                            "Excluir de vez, com tudo o que tem nele?",
                            "Delete it for good, with everything in it?",
                            "¿Eliminarlo para siempre, con todo lo que tiene?",
                          )
                        : tri(
                            lang,
                            "Excluir este rascunho?",
                            "Delete this draft?",
                            "¿Eliminar este borrador?",
                          )}
                    </small>
                    <button
                      type="button"
                      onClick={() => setConfirming(null)}
                      disabled={removing === draft.id}
                    >
                      {t.cancel}
                    </button>
                    <button
                      type="button"
                      data-danger
                      onClick={() => void remove(draft)}
                      disabled={removing === draft.id}
                    >
                      {removing === draft.id ? (
                        <LoaderCircle className="spin" size={14} aria-hidden />
                      ) : (
                        <Trash2 size={14} aria-hidden />
                      )}
                      {t.delete}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="drafts-remove"
                    aria-label={`${t.delete}: ${draft.title}`}
                    onClick={() => setConfirming(draft.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      {page.data.length > 0 && page.has_more && (
        <div className="load-more-row">
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore && (
              <LoaderCircle className="spin" size={15} aria-hidden />
            )}
            {loadingMore ? t.loading : t.loadMore}
          </button>
        </div>
      )}
      {page.data.length
        ? null
        : !loading && (
            <EmptyState
              icon={FilePen}
              title={
                kind
                  ? tri(
                      lang,
                      "Nenhum rascunho deste tipo",
                      "No drafts of this kind",
                      "Ningún borrador de este tipo",
                    )
                  : tri(lang, "Nenhum rascunho", "No drafts", "Ningún borrador")
              }
              lead={tri(
                lang,
                "Ao escrever uma avaliação, uma sessão ou um shot, ou ao criar uma lista ou uma premiação, use “Salvar rascunho” para continuar depois. Eles ficam aqui.",
                "While writing a review, a session or a shot, or making a list or an awards edition, use “Save draft” to come back to it later. They wait here.",
                "Al escribir una reseña, una sesión o un shot, o al crear una lista o unos premios, usa “Guardar borrador” para seguir después. Quedan aquí.",
              )}
              role="status"
            />
          )}
    </section>
  );
}
