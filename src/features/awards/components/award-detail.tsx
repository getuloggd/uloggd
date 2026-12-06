"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  ArrowUp,
  ArrowDown,
  CalendarDays,
  Eye,
  FilePen,
  Layers3,
  Library,
  ListChecks,
  Pencil,
  Plus,
  Save,
  Settings2,
  Telescope,
  Trash2,
  Trophy,
  X,
  LoaderCircle,
} from "lucide-react";
import { getMediaUrl } from "@/features/media/media-url";
import { avatarInitial } from "@/features/profile/avatar";
import { LikeButton } from "@/components/shared/like-button";
import {
  pageHeadingClass,
  sectionTitleClass,
} from "@/components/shared/page-sections";
import { emptyStateClass } from "@/components/shared/empty-state";
import { ContentComments } from "@/features/comments/components/content-comments";
import { ShareButton } from "@/components/shared/share-button";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import type { SaveRef } from "@/components/shared/rich-text/notices";
import { VerifiedBadge } from "@/features/profile/components/verified-badge";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterBarClass,
  dialogFooterClass,
  dialogHeaderBarClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { Tooltip } from "@/components/ui/tooltip";
import { statusPillClass } from "@/components/ui/status-pill";
import { tabCountClass } from "@/components/ui/tabs";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import { SafeImage } from "@/features/media/components/safe-image";
import { api, ApiError } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { listDetailPageClass } from "@/features/lists/list-detail-classes";
import {
  AWARD_LIMITS,
  awardModeLabel,
  newAwardCategory,
  parseAward,
  type AwardAnswer,
  type AwardCategory,
  type AwardDocument,
  type AwardGame,
  type AwardRecord,
} from "@/features/awards/awards";
import {
  awardCategoriesClass,
  awardCategoryClass,
  awardCategoryHeaderClass,
  awardCategoryNameClass,
  awardCoverClass,
  awardNomineeClass,
  awardNomineesClass,
} from "@/features/awards/award-detail-classes";
import { AwardSettings } from "./award-settings";
import { AwardNomineePicker } from "./award-nominee-picker";
import { AwardImageDownload } from "./award-image-download";
import { awardImageModel } from "@/features/awards/export/award-image-layout";

export function AwardDetail({
  initial,
  viewerId,
  lang,
}: {
  initial: AwardAnswer;
  viewerId: string | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const params = useSearchParams();
  const [saved, setSaved] = useState(initial.data);
  const [doc, setDoc] = useState<AwardDocument>(initial.data);
  const [games, setGames] = useState(initial.games);
  const [edit, setEdit] = useState(initial.owned && params.get("edit") === "1");
  const [sourceName, setSourceName] = useState(
    initial.source_list?.name ?? null,
  );
  const [pending, setPending] = useState(false);
  const [action, setAction] = useState<"DRAFT" | "PUBLISHED" | "DELETE" | null>(
    null,
  );
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const [settingsDoc, setSettingsDoc] = useState<AwardDocument>(initial.data);
  const [settingsName, setSettingsName] = useState(sourceName);
  const settingsRulesSave: SaveRef = useRef<SaveRef["current"]>(null);
  // Each category's description field puts its checked save here, under
  // the category's id, while it is on the page.
  const descriptionSaves = useRef(new Map<string, SaveRef>());
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [invalid, setInvalid] = useState(initial.invalid_ids.length > 0);
  useEffect(() => {
    if (error && !deleteOpen)
      errorRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
  }, [error, deleteOpen]);
  const dirty =
    JSON.stringify(parseComparable(doc)) !==
    JSON.stringify(parseComparable(saved));
  const gameMap = new Map(games.map((g) => [g.id, g]));
  const sourceChanged =
    doc.source !== saved.source ||
    doc.source_list_id !== saved.source_list_id ||
    (doc.source === "PLAYED_YEAR" && doc.year !== saved.year);
  function updateCategory(id: string, change: Partial<AwardCategory>) {
    setDoc((current) => ({
      ...current,
      categories: current.categories.map((c) =>
        c.id === id ? { ...c, ...change } : c,
      ),
    }));
    setMessage(null);
  }
  function reorder(index: number, direction: number) {
    const categories = [...doc.categories];
    [categories[index], categories[index + direction]] = [
      categories[index + direction],
      categories[index],
    ];
    setDoc({ ...doc, categories });
  }
  function add(category: AwardCategory, game: AwardGame) {
    if (
      category.nominees.includes(game.id) ||
      category.nominees.length >= category.max_nominees
    )
      return;
    setGames((current) =>
      current.some((g) => g.id === game.id) ? current : [...current, game],
    );
    updateCategory(category.id, { nominees: [...category.nominees, game.id] });
  }
  async function save(status: AwardDocument["status"]) {
    setAction(status);
    if (pending) return;
    setError(null);
    setMessage(null);
    // Each description as its editor checked it; one it refuses keeps the
    // edition from being sent, and that field says why.
    const descriptions = new Map<string, string>();
    for (const [id, field] of descriptionSaves.current) {
      const result = field.current?.();
      if (!result) continue;
      if (!result.ok) return;
      descriptions.set(id, result.text);
    }
    setPending(true);
    try {
      const value = parseAward({
        ...doc,
        status,
        categories: doc.categories.map((category) => ({
          ...category,
          description: descriptions.get(category.id) ?? category.description,
        })),
      });
      const answer = await api.patch<{ data: AwardRecord }>(
        `/awards/${saved.public_id}`,
        { ...value, version: saved.version },
      );
      setSaved(answer.data);
      setDoc(answer.data);
      setInvalid(false);
      setMessage(
        tri(lang, "Premiação salva.", "Awards saved.", "Premios guardados."),
      );
      if (status === "PUBLISHED") setEdit(false);
    } catch (reason) {
      setError(
        reason instanceof ApiError && reason.code === "conflict"
          ? tri(
              lang,
              "Esta edição foi alterada em outra aba. Recarregue para ver a versão atual antes de salvar.",
              "This edition changed in another tab. Reload to see the current version before saving.",
              "Esta edición cambió en otra pestaña. Recarga para ver la versión actual antes de guardar.",
            )
          : tri(
              lang,
              "Confira os nomes, limites e jogos elegíveis. Para publicar, todas as categorias precisam de ao menos um indicado.",
              "Check names, limits and eligible games. Publishing requires at least one nominee in every category.",
              "Revisa nombres, límites y juegos elegibles. Para publicar, todas las categorías necesitan al menos un nominado.",
            ),
      );
    } finally {
      setPending(false);
    }
  }
  async function remove() {
    setAction("DELETE");
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await api.delete(`/awards/${saved.public_id}`);
      // A draft came from the drafts page and the shelf shows none, so a
      // deleted draft goes back to the drafts.
      router.replace(
        saved.status === "DRAFT"
          ? `/${lang}/drafts`
          : `/${lang}/awards/${initial.author.username}`,
      );
    } catch {
      setError(
        tri(
          lang,
          "Não foi possível excluir esta edição.",
          "Could not delete this edition.",
          "No se pudo eliminar esta edición.",
        ),
      );
      setPending(false);
    }
  }
  const winnerLabel =
    doc.mode === "PREDICTIONS"
      ? tri(lang, "Meu palpite", "My prediction", "Mi predicción")
      : tri(lang, "Vencedor", "Winner", "Ganador");
  const eligibilityChanged =
    settingsDoc.source !== doc.source ||
    settingsDoc.source_list_id !== doc.source_list_id ||
    (settingsDoc.source === "PLAYED_YEAR" && settingsDoc.year !== doc.year);
  return (
    <main className={cn(listDetailPageClass, "awards-page awards-detail")}>
      <UnsavedChangesGuard dirty={dirty && !pending} lang={lang} />
      {/* A list's page's header (`list-detail-header`): the title first,
          the author, the words, the facts, then the like and share row.
          It opened on an eyebrow, a trophy and "2026 · Meus vencedores" in
          small accent capitals, which the owner (2026-10-20) found too
          small to be worth having: the year is a fact on the facts' line
          now, and what kind of edition it is shows only when it is the one
          that changes what the page means, a prediction, as a pill there,
          the way a draft says it is one. */}
      <header className="list-detail-header">
        <h1 className={pageHeadingClass}>{doc.name}</h1>
        <span className="list-detail-author">
          <Link href={`/${lang}/u/${initial.author.username}`}>
            <span>
              {initial.author.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="size-full object-cover"
                  src={getMediaUrl(initial.author.avatar_url)}
                  alt=""
                />
              ) : (
                avatarInitial(initial.author)
              )}
            </span>
            <small>
              {t.by}{" "}
              {initial.author.display_name || `@${initial.author.username}`}
            </small>
          </Link>
          {/* A sibling of the link, as on a list's page: the verified mark
              is a button. */}
          {initial.author.verified && (
            <VerifiedBadge lang={lang} profileId={initial.author.id} />
          )}
        </span>
        {/* Rich text (the caption dialect), in the look the header's
            paragraph rule (`.list-detail-header p`) gives a list's
            description, which skips a rich text. */}
        {doc.rules && (
          <RichText
            text={doc.rules}
            dialect="caption"
            lang={lang}
            className="mt-2 max-w-155 text-13 leading-[1.65] text-dim"
          />
        )}
        {/* Each fact with its mark, wrapping onto a second line on a phone
            rather than squeezing the list's name beside the count. */}
        <div className="list-detail-meta flex-wrap">
          {saved.status === "DRAFT" && (
            <span className={statusPillClass()}>
              <FilePen size={11} aria-hidden />
              {tri(lang, "Rascunho", "Draft", "Borrador")}
            </span>
          )}
          {doc.mode === "PREDICTIONS" && (
            <span className={statusPillClass()}>
              <Telescope size={11} aria-hidden />
              {awardModeLabel(doc.mode, lang)}
            </span>
          )}
          {/* The games of a year say which year already. */}
          {doc.source !== "PLAYED_YEAR" && (
            <small>
              <CalendarDays size={13} aria-hidden />
              {doc.year}
            </small>
          )}
          <small>
            <Layers3 size={13} aria-hidden />
            {doc.categories.length}{" "}
            {doc.categories.length === 1
              ? tri(lang, "categoria", "category", "categoría")
              : tri(lang, "categorias", "categories", "categorías")}
          </small>
          <small className="min-w-0">
            {doc.source === "LIST" ? (
              <>
                <ListChecks size={13} aria-hidden />
                <span className="min-w-0">
                  {tri(
                    lang,
                    "Jogos da lista ",
                    "Games from ",
                    "Juegos de la lista ",
                  )}
                  {initial.source_list &&
                  doc.source_list_id === initial.data.source_list_id ? (
                    <Link
                      className="text-link"
                      href={`/${lang}/lists/${initial.source_list.public_id}`}
                    >
                      {sourceName}
                    </Link>
                  ) : (
                    sourceName ||
                    tri(lang, "Lista base", "Source list", "Lista base")
                  )}
                </span>
              </>
            ) : doc.source === "PLAYED_YEAR" ? (
              <>
                <CalendarDays size={13} aria-hidden />
                {tri(
                  lang,
                  `Jogos registrados em ${doc.year}`,
                  `Games logged in ${doc.year}`,
                  `Juegos registrados en ${doc.year}`,
                )}
              </>
            ) : (
              <>
                <Library size={13} aria-hidden />
                {tri(
                  lang,
                  "Todo o catálogo é elegível",
                  "The whole catalogue is eligible",
                  "Todo el catálogo es elegible",
                )}
              </>
            )}
          </small>
        </div>
        <div className="list-detail-social">
          {/* A draft is its owner's alone, so there is nobody to like it
              and nobody to share it with yet. */}
          {saved.status === "PUBLISHED" && (
            <>
              <LikeButton
                contentType="award"
                contentId={saved.id}
                count={initial.social.like_count}
                liked={initial.social.liked_by_viewer}
                canLike={Boolean(viewerId)}
                lang={lang}
              />
              <ShareButton
                className="content-share-action"
                title={doc.name}
                text={tri(
                  lang,
                  `Premiação por @${initial.author.username} no uloggd`,
                  `Awards by @${initial.author.username} on uloggd`,
                  `Premios de @${initial.author.username} en uloggd`,
                )}
                label={t.share}
                copiedLabel={t.linkCopied}
                lang={lang}
              />
              <AwardImageDownload
                model={awardImageModel(
                  doc,
                  games,
                  initial.author,
                  saved.public_id,
                )}
                lang={lang}
              />
            </>
          )}
          {initial.owned && (
            <button
              type="button"
              className="content-share-action awards-edit-toggle"
              data-active={edit || undefined}
              onClick={() => setEdit((current) => !current)}
              disabled={pending || (edit && dirty)}
            >
              {edit ? <Eye size={15} /> : <Pencil size={15} />}
              {edit ? tri(lang, "Visualizar", "View", "Ver") : t.edit}
            </button>
          )}
        </div>
      </header>
      {invalid && initial.owned && (
        <p className="awards-notice" role="status">
          {tri(
            lang,
            "Alguns jogos não pertencem mais à base elegível. As indicações e vitórias deles foram ocultadas. Revise as categorias e salve a edição.",
            "Some games no longer belong to the eligible pool. Their nominations and wins were hidden. Review the categories and save this edition.",
            "Algunos juegos ya no pertenecen a la base elegible. Sus nominaciones y victorias se ocultaron. Revisa las categorías y guarda la edición.",
          )}
        </p>
      )}
      {message && (
        <p role="status" className="awards-notice">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" ref={errorRef} className="awards-error">
          {error}
        </p>
      )}
      {edit && (
        <div className="awards-editor-bar">
          <button
            className="awards-button"
            disabled={pending}
            type="button"
            onClick={() => {
              setSettingsDoc(doc);
              setSettingsName(sourceName);
              setSettings(true);
            }}
          >
            <Settings2 size={15} />
            {tri(lang, "Nome e regras", "Name and rules", "Nombre y reglas")}
          </button>
          <span>
            {doc.categories.length}/30{" "}
            {tri(lang, "categorias", "categories", "categorías")}
          </span>
          <button
            className="awards-button"
            disabled={pending || doc.categories.length >= 30}
            type="button"
            onClick={() =>
              setDoc({
                ...doc,
                categories: [
                  ...doc.categories,
                  newAwardCategory(
                    tri(
                      lang,
                      "Nova categoria",
                      "New category",
                      "Nueva categoría",
                    ),
                    crypto.randomUUID(),
                  ),
                ],
              })
            }
          >
            <Plus size={15} />
            {tri(lang, "Nova categoria", "New category", "Nueva categoría")}
          </button>
        </div>
      )}
      {sourceChanged && edit && (
        <p className="awards-notice">
          {tri(
            lang,
            "Salve as novas regras antes de escolher indicados.",
            "Save the new rules before choosing nominees.",
            "Guarda las nuevas reglas antes de elegir nominados.",
          )}
        </p>
      )}
      <div className={awardCategoriesClass}>
        {doc.categories.map((category, index) => (
          <section className={awardCategoryClass} key={category.id}>
            <header className={awardCategoryHeaderClass}>
              {/* Its place in the edition, in the site's count badge (lilac,
                  white, as a tab's count): it was "01" in thin accent text.
                  Centred on the name's first line, or on the name's field
                  in the editor. */}
              <span
                className={tabCountClass({
                  className: edit ? "mt-2.75" : "mt-0.75",
                })}
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                {edit ? (
                  <>
                    <input
                      aria-label={tri(
                        lang,
                        "Nome da categoria",
                        "Category name",
                        "Nombre de la categoría",
                      )}
                      maxLength={100}
                      value={category.name}
                      disabled={pending}
                      onChange={(e) =>
                        updateCategory(category.id, { name: e.target.value })
                      }
                    />
                    <AwardCategoryDescription
                      category={category}
                      saves={descriptionSaves}
                      disabled={pending}
                      lang={lang}
                      onChange={(description) =>
                        updateCategory(category.id, { description })
                      }
                    />
                  </>
                ) : (
                  <>
                    <h2
                      className={cn(sectionTitleClass, awardCategoryNameClass)}
                    >
                      {category.name}
                    </h2>
                    {category.description && (
                      <RichText
                        text={category.description}
                        dialect="caption"
                        lang={lang}
                        className="mt-1 max-w-160 text-13 leading-normal text-muted"
                      />
                    )}
                  </>
                )}
              </div>
              {edit && (
                <div className="flex flex-none gap-1 max-sm:basis-full max-sm:justify-end">
                  <Tooltip
                    label={tri(lang, "Mover para cima", "Move up", "Subir")}
                  >
                    <button
                      type="button"
                      className="awards-icon-button"
                      disabled={pending || index === 0}
                      onClick={() => reorder(index, -1)}
                      aria-label={tri(
                        lang,
                        "Mover para cima",
                        "Move up",
                        "Subir",
                      )}
                    >
                      <ArrowUp size={16} />
                    </button>
                  </Tooltip>
                  <Tooltip
                    label={tri(lang, "Mover para baixo", "Move down", "Bajar")}
                  >
                    <button
                      type="button"
                      className="awards-icon-button"
                      disabled={pending || index === doc.categories.length - 1}
                      onClick={() => reorder(index, 1)}
                      aria-label={tri(
                        lang,
                        "Mover para baixo",
                        "Move down",
                        "Bajar",
                      )}
                    >
                      <ArrowDown size={16} />
                    </button>
                  </Tooltip>
                  <Tooltip
                    label={tri(
                      lang,
                      "Remover categoria",
                      "Remove category",
                      "Eliminar categoría",
                    )}
                  >
                    <button
                      type="button"
                      className="awards-icon-button"
                      data-danger
                      disabled={pending || doc.categories.length === 1}
                      onClick={() =>
                        setDoc({
                          ...doc,
                          categories: doc.categories.filter(
                            (c) => c.id !== category.id,
                          ),
                        })
                      }
                      aria-label={tri(
                        lang,
                        "Remover categoria",
                        "Remove category",
                        "Eliminar categoría",
                      )}
                    >
                      <Trash2 size={16} />
                    </button>
                  </Tooltip>
                </div>
              )}
            </header>
            {edit && (
              <div className="awards-category-limit">
                <label>
                  {tri(
                    lang,
                    "Limite de indicados",
                    "Nominee limit",
                    "Límite de nominados",
                  )}
                  <input
                    type="number"
                    min={Math.max(1, category.nominees.length)}
                    max={20}
                    value={category.max_nominees || ""}
                    disabled={pending}
                    onChange={(e) =>
                      updateCategory(category.id, {
                        max_nominees: Number(e.target.value),
                      })
                    }
                  />
                </label>
                <span>
                  {category.nominees.length}/{category.max_nominees}
                </span>
              </div>
            )}
            {category.nominees.length > 0 && (
              <div className={awardNomineesClass}>
                {/* Alphabetical, like the picker they were chosen from, rather
                  than in the order somebody happened to add them; to a reader
                  the winner comes first, so every category's winner is at the
                  start of its row, as on the edition's card. Not while
                  editing, where choosing one would move the covers under the
                  pointer. */}
                {category.nominees
                  .map((id) => gameMap.get(id))
                  .filter((game): game is NonNullable<typeof game> =>
                    Boolean(game),
                  )
                  .sort(
                    (a, b) =>
                      (edit
                        ? 0
                        : Number(b.id === category.winner) -
                          Number(a.id === category.winner)) ||
                      a.name.localeCompare(b.name, lang, {
                        sensitivity: "base",
                        numeric: true,
                      }),
                  )
                  .map((game) => {
                    const id = game.id;
                    const winner = category.winner === id;
                    return (
                      <article
                        className={awardNomineeClass}
                        data-winner={winner || undefined}
                        key={id}
                      >
                        <Link
                          href={`/${lang}/game/${game.slug}`}
                          className={awardCoverClass({ winner })}
                        >
                          <SafeImage
                            src={game.coverUrl}
                            alt={game.name}
                            fill
                            sizes="(max-width: 620px) 33vw, 160px"
                            className="object-cover"
                          />
                          {winner && (
                            <span className="awards-winner absolute inset-x-0 bottom-0 flex items-center justify-center gap-1.5 bg-brand px-1 py-2 text-12 font-semibold text-white max-sm:gap-1 max-sm:py-1.25 max-sm:text-11">
                              <Trophy
                                className="size-3.75 flex-none max-sm:size-3.25"
                                aria-hidden
                              />
                              {winnerLabel}
                            </span>
                          )}
                        </Link>
                        <Link
                          className="awards-game-name mt-2.5 block text-13 leading-[1.4] font-semibold wrap-anywhere text-fg no-underline max-sm:mt-2 max-sm:text-12"
                          href={`/${lang}/game/${game.slug}`}
                        >
                          {game.name}
                        </Link>
                        {edit && (
                          <div className="awards-nominee-actions">
                            <button
                              type="button"
                              disabled={pending}
                              className="awards-button"
                              data-selected={winner || undefined}
                              aria-pressed={winner}
                              aria-label={`${winnerLabel}: ${game.name}`}
                              onClick={() =>
                                updateCategory(category.id, {
                                  winner: winner ? null : id,
                                })
                              }
                            >
                              <Trophy size={14} />
                              {winnerLabel}
                            </button>
                            <Tooltip
                              label={tri(
                                lang,
                                "Remover indicado",
                                "Remove nominee",
                                "Eliminar nominado",
                              )}
                            >
                              <button
                                type="button"
                                disabled={pending}
                                className="awards-icon-button"
                                aria-label={`${tri(lang, "Remover", "Remove", "Eliminar")} ${game.name}`}
                                onClick={() =>
                                  updateCategory(category.id, {
                                    nominees: category.nominees.filter(
                                      (n) => n !== id,
                                    ),
                                    winner: winner ? null : category.winner,
                                  })
                                }
                              >
                                <X size={16} />
                              </button>
                            </Tooltip>
                          </div>
                        )}
                      </article>
                    );
                  })}
              </div>
            )}
            {!category.nominees.length && (
              <p className={emptyStateClass({ variant: "inline" })}>
                {tri(
                  lang,
                  "Nenhum indicado nesta categoria ainda.",
                  "No nominees in this category yet.",
                  "Todavía no hay nominados en esta categoría.",
                )}
              </p>
            )}
            {edit && (
              <div className="mt-4">
                <AwardNomineePicker
                  awardId={saved.public_id}
                  category={category}
                  unrestricted={doc.source === "CATALOG"}
                  disabled={pending || sourceChanged}
                  onAdd={(g) => add(category, g)}
                  lang={lang}
                />
              </div>
            )}
          </section>
        ))}
      </div>
      {!edit && saved.status === "PUBLISHED" && (
        <ContentComments
          contentType="award"
          contentId={saved.id}
          ownerId={saved.profile_id}
          viewerId={viewerId}
          canComment={
            Boolean(viewerId) &&
            (initial.owned ||
              initial.author.content_comment_scope === "EVERYONE" ||
              (initial.author.content_comment_scope === "FOLLOWERS" &&
                initial.social.viewer_follows))
          }
          commentsScope={initial.author.content_comment_scope}
          // 28px under the categories rather than the thread's 36px.
          className="mt-7"
          lang={lang}
        />
      )}
      {edit && (
        <footer className="awards-save-bar">
          <button
            type="button"
            className="awards-button"
            data-danger
            disabled={pending}
            onClick={() => setDeleteOpen(true)}
          >
            <Trash2 size={15} />
            {tri(lang, "Excluir edição", "Delete edition", "Eliminar edición")}
          </button>
          <span>
            {dirty
              ? t.unsavedChanges
              : tri(lang, "Tudo salvo", "All saved", "Todo guardado")}
          </span>
          <button
            type="button"
            className="awards-button"
            disabled={pending}
            onClick={() => void save("DRAFT")}
          >
            {pending && action === "DRAFT" ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <Save size={15} />
            )}
            {tri(lang, "Salvar rascunho", "Save draft", "Guardar borrador")}
          </button>
          <button
            type="button"
            className="awards-button"
            data-primary
            disabled={pending}
            onClick={() => void save("PUBLISHED")}
          >
            {pending && action === "PUBLISHED" ? (
              <LoaderCircle size={15} className="spin" />
            ) : (
              <Trophy size={15} />
            )}{" "}
            {tri(
              lang,
              "Publicar edição",
              "Publish edition",
              "Publicar edición",
            )}
          </button>
        </footer>
      )}
      <Dialog.Root open={settings} onOpenChange={setSettings}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          {/* Flush: the settings inside carry their own 20px inset. */}
          <Dialog.Content
            className={dialogPopupClass({ size: "lg", inset: "flush" })}
          >
            <header className={dialogHeaderBarClass}>
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {tri(
                    lang,
                    "Configurar edição",
                    "Edition settings",
                    "Configurar edición",
                  )}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {tri(
                    lang,
                    "Personalize sua premiação.",
                    "Customize your awards.",
                    "Personaliza tus premios.",
                  )}
                </Dialog.Description>
              </div>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                data-ui
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </header>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                // The rules as their editor checked them; a text it refuses
                // is not applied, and the field says why.
                const rules = settingsRulesSave.current
                  ? settingsRulesSave.current()
                  : { ok: true, text: settingsDoc.rules };
                if (!rules.ok) return;
                setDoc({
                  ...settingsDoc,
                  rules: rules.text,
                  categories: eligibilityChanged
                    ? settingsDoc.categories.map((c) => ({
                        ...c,
                        nominees: [],
                        winner: null,
                      }))
                    : settingsDoc.categories,
                });
                setSourceName(settingsName);
                setSettings(false);
              }}
            >
              <AwardSettings
                doc={settingsDoc}
                onChange={setSettingsDoc}
                sourceName={settingsName}
                onSourceName={setSettingsName}
                lang={lang}
                rulesSave={settingsRulesSave}
              />
              {eligibilityChanged &&
                doc.categories.some((c) => c.nominees.length > 0) && (
                  <p className="awards-notice mx-5">
                    {tri(
                      lang,
                      "Ao aplicar uma nova base de jogos, as indicações e vencedores desta edição serão limpos para você escolher novamente.",
                      "Applying a new game pool clears this edition's nominees and winners so you can choose again.",
                      "Aplicar una nueva base de juegos borra los nominados y ganadores de esta edición para elegir de nuevo.",
                    )}
                  </p>
                )}
              <footer className={dialogFooterBarClass}>
                <Dialog.Close className={dialogActionClass()} data-ui>
                  {t.cancel}
                </Dialog.Close>
                <button
                  type="submit"
                  className={dialogActionClass({ tone: "primary" })}
                  data-ui
                  disabled={
                    settingsDoc.source === "LIST" && !settingsDoc.source_list_id
                  }
                >
                  {tri(lang, "Aplicar regras", "Apply rules", "Aplicar reglas")}
                </button>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root
        open={deleteOpen}
        onOpenChange={(next) => {
          if (!pending) setDeleteOpen(next);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
              <Trash2 size={20} />
            </span>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Excluir esta edição?",
                  "Delete this edition?",
                  "¿Eliminar esta edición?",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Categorias, indicações e vencedores serão removidos permanentemente.",
                  "Categories, nominees and winners will be permanently removed.",
                  "Las categorías, nominaciones y ganadores se eliminarán permanentemente.",
                )}
              </Dialog.Description>
            </div>
            {error && (
              <p role="alert" className="m-0 text-12 text-danger">
                {error}
              </p>
            )}
            <footer className={dialogFooterClass}>
              <Dialog.Close
                className={dialogActionClass()}
                disabled={pending}
                data-ui
              >
                {t.cancel}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({ tone: "danger" })}
                disabled={pending}
                data-ui
                onClick={() => void remove()}
              >
                {pending && (
                  <LoaderCircle size={15} className="spin" aria-hidden />
                )}
                {tri(
                  lang,
                  "Excluir edição",
                  "Delete edition",
                  "Eliminar edición",
                )}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}

/**
 * A category's description in the editor: rich text (the caption dialect),
 * under the category's name. Its words were only an `aria-label`, which the
 * editor that takes the textarea's place would not carry, so it is named by
 * a label of its own that only a screen reader reads, as an edited
 * comment's field is (`CommentInlineForm`). Its checked save goes in
 * `saves` under the category's id, for the edition's save to read.
 */
function AwardCategoryDescription({
  category,
  saves,
  disabled,
  lang,
  onChange,
}: {
  category: AwardCategory;
  saves: RefObject<Map<string, SaveRef>>;
  disabled: boolean;
  lang: UiLang;
  onChange: (description: string) => void;
}) {
  const save: SaveRef = useRef<SaveRef["current"]>(null);
  useEffect(() => {
    const fields = saves.current;
    fields.set(category.id, save);
    return () => {
      fields.delete(category.id);
    };
  }, [saves, category.id]);
  const id = `award-category-${category.id}-description`;
  return (
    <>
      <span id={`${id}-label`} hidden>
        {tri(
          lang,
          "Descrição da categoria",
          "Category description",
          "Descripción de la categoría",
        )}
      </span>
      <CompactField
        id={id}
        labelledBy={`${id}-label`}
        dialect="caption"
        maxLength={AWARD_LIMITS.categoryDescription}
        lang={lang}
        rows={1}
        value={category.description}
        onChange={onChange}
        placeholder={tri(
          lang,
          "Descrição ou regra específica (opcional)",
          "Description or specific rule (optional)",
          "Descripción o regla específica (opcional)",
        )}
        saveRef={save}
        disabled={disabled}
        className="mt-2"
      />
    </>
  );
}

function parseComparable(doc: AwardDocument): AwardDocument {
  const {
    name,
    year,
    mode,
    rules,
    source,
    source_list_id,
    visibility,
    status,
    categories,
  } = doc;
  return {
    name,
    year,
    mode,
    rules,
    source,
    source_list_id,
    visibility,
    status,
    categories,
  };
}
