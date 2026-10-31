"use client";

import { shallowNavigate } from "@/components/shared/shallow-link";
import { api, ApiError, settle } from "@/shared/api/api-client";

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
import { fieldClass, fieldLabelClass } from "@/components/ui/field";
import {
  FilePen,
  Grid3x3,
  Layers3,
  LayoutGrid,
  LoaderCircle,
  Plus,
  Pyramid,
  X,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { requestMineralCheck } from "@/features/wallet/mineral-check";
import { ListRankSwitch } from "./list-rank-switch";
import { primaryActionClass } from "@/components/shared/page-sections";
import { CompactField } from "@/components/shared/rich-text/compact-field";
import { dialectLimit } from "@/shared/text/markdown/dialects";
import { cn } from "@/shared/utils/utils";

/**
 * A format to choose, as a card: its icon in a square, its name and what it
 * is. The chosen one takes the accent, its square filled.
 */
const formatOptionClass =
  "group grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-10 border border-line-strong bg-inset px-3.5 py-3 transition-[background-color,border-color] duration-(--motion-quick) hover:bg-hover data-checked:border-brand data-checked:bg-brand-wash";

/** A list's description, counted as the database counts it. */
const DESCRIPTION_LIMIT =
  dialectLimit("caption", "listDescription") ?? undefined;

const formatIconClass =
  "grid size-8 place-items-center rounded-8 bg-raised text-muted group-data-checked:bg-brand group-data-checked:text-white";

/**
 * What the dialog offers to make. A pyramid is a tier list of another shape
 * (`tier_shape`), not a kind of its own, so it is asked for as kind TIERLIST
 * with the shape; the other three are kinds.
 */
type ListFormat = "COLLECTION" | "TIERLIST" | "PYRAMID" | "BINGO";

function createListErrorMessage(message: string, lang: UiLang) {
  const lower = message.toLowerCase();
  if (lower.includes("authentication required"))
    return tri(
      lang,
      "Entre na sua conta para criar listas.",
      "Sign in to create lists.",
      "Inicia sesión para crear listas.",
    );
  if (lower.includes("invalid name"))
    return tri(
      lang,
      "Nome precisa ter entre 1 e 100 caracteres.",
      "Name must have 1–100 characters.",
      "El nombre debe tener entre 1 y 100 caracteres.",
    );
  if (lower.includes("description too long"))
    return tri(
      lang,
      "Descrição passa de 500 caracteres.",
      "Description exceeds 500 characters.",
      "La descripción supera los 500 caracteres.",
    );
  return tri(
    lang,
    "Não foi possível criar a lista.",
    "Could not create the list.",
    "No se pudo crear la lista.",
  );
}

export function CreateListForm({
  lang,
  defaultOpen = false,
}: {
  lang: UiLang;
  defaultOpen?: boolean;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(defaultOpen);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Format and ranking are independent: a collection can be ranked (numbered
  // best-to-worst) or not, a tierlist and a pyramid rank through their tiers
  // instead, and a bingo card is not ranked at all.
  const [format, setFormat] = useState<ListFormat>("COLLECTION");
  const [ranked, setRanked] = useState(false);
  // The rich text field is controlled: it starts empty each time the dialog
  // opens, as the name's own field does.
  const [description, setDescription] = useState("");
  // The RPC finishing is not the same as the new list being on screen; the
  // button stays busy until router.refresh() has re-rendered the grid.
  const [refreshing, startRefresh] = useTransition();
  const busy = pending || refreshing;

  function setDialogOpen(next: boolean) {
    setOpen(next);
    if (next) setDescription("");
    if (!next) {
      const params = new URLSearchParams(window.location.search);
      if (!params.has("create")) return;
      params.delete("create");
      // Tidying the address, not a new page: asking the router for it drew
      // the whole lists page again on the server as the dialog closed.
      shallowNavigate(`${pathname}${params.size ? `?${params}` : ""}`, {
        replace: true,
      });
    }
  }

  async function submit(formData: FormData) {
    setPending(true);
    setError(null);
    const name = String(formData.get("name") ?? "").trim();
    const description = String(formData.get("description") ?? "").trim();
    // Which of the two buttons was pressed. A draft is the list itself, kept
    // private and marked until it is published from its own page.
    const asDraft = formData.get("intent") === "draft";
    if (!name) {
      setError(
        tri(
          lang,
          "Dê um nome à lista.",
          "Give the list a name.",
          "Dale un nombre a la lista.",
        ),
      );
      setPending(false);
      return;
    }
    const { data: created, error: actionError } = await settle(
      api.post<{ data: { public_id: string } }>("/lists", {
        name,
        description: description || null,
        ranked: format === "COLLECTION" && ranked,
        kind: format === "PYRAMID" ? "TIERLIST" : format,
        ...(format === "PYRAMID" ? { tier_shape: "PYRAMID" } : {}),
        ...(asDraft ? { draft: true } : {}),
      }),
    );
    if (actionError) {
      const said = actionError instanceof ApiError ? actionError.message : "";
      const localized = createListErrorMessage(said, lang);
      const generic =
        localized ===
        tri(
          lang,
          "Não foi possível criar a lista.",
          "Could not create the list.",
          "No se pudo crear la lista.",
        );
      setError(
        generic && said ? `${localized} (${said.slice(0, 120)})` : localized,
      );
    } else {
      // A new board (a tierlist, a pyramid or a bingo card) opens straight
      // into its editor: an empty board is useless until games are put in.
      const boardId =
        format !== "COLLECTION" || asDraft
          ? (created?.public_id ?? null)
          : null;
      requestMineralCheck();
      startRefresh(() => {
        if (boardId) {
          router.push(`/${lang}/lists/${boardId}?edit=1`);
          return;
        }
        router.refresh();
        setDialogOpen(false);
      });
    }
    setPending(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={setDialogOpen}>
      <Dialog.Trigger asChild>
        {/* The hero's call to action, as the gallery's "Publicar na galeria":
            the whole row on a phone. */}
        <button
          className={cn(primaryActionClass, "max-sm:w-full")}
          type="button"
          data-ui
        >
          <Plus size={16} />{" "}
          {tri(lang, "Nova lista", "New list", "Nueva lista")}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content className={dialogPopupClass({ size: "md" })}>
          <header className={dialogHeaderClass}>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>
                {t.createList}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Dê um tema à sua seleção. Você adiciona e organiza os jogos depois.",
                  "Give your selection a theme. You can add and organize games later.",
                  "Dale un tema a tu selección. Añades y organizas los juegos después.",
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
          <form action={submit} className="flex min-w-0 flex-col gap-4">
            <label className={fieldLabelClass}>
              <span>{t.name}</span>
              <input
                className={fieldClass()}
                name="name"
                required
                minLength={1}
                maxLength={100}
                autoFocus
                placeholder={tri(
                  lang,
                  "Ex.: RPGs inesquecíveis",
                  "E.g. Unforgettable RPGs",
                  "Ej.: RPGs inolvidables",
                )}
              />
            </label>
            {/* The editor's checked text reaches `FormData` through its
                hidden input. Mod+Enter in it submits through the form's
                first submit button, "Criar como rascunho", as Enter in the
                name does. */}
            <CompactField
              id="create-list-description"
              name="description"
              label={t.description}
              value={description}
              onChange={setDescription}
              dialect="caption"
              maxLength={DESCRIPTION_LIMIT}
              lang={lang}
              rows={3}
              placeholder={tri(
                lang,
                "O que conecta os jogos desta lista?",
                "What connects the games in this list?",
                "¿Qué conecta los juegos de esta lista?",
              )}
            />
            {/* One card under another on a phone, where two side by side
                would leave each description a few words to a line; two by
                two from 621px, so four formats keep the dialog short. */}
            <RadioGroup
              className="m-0 grid gap-2 border-0 p-0 sm:grid-cols-2"
              name="format"
              value={format}
              onValueChange={(value) => setFormat(value as ListFormat)}
              render={<fieldset />}
            >
              <legend className="mb-2 p-0 text-12 font-semibold text-dim">
                {tri(lang, "Formato", "Format", "Formato")}
              </legend>
              <RadioGroupItem value="COLLECTION" className={formatOptionClass}>
                <span className={formatIconClass}>
                  <Layers3 size={17} aria-hidden />
                </span>
                <span className="grid min-w-0 gap-0.75">
                  <strong className="text-13 font-semibold text-fg">
                    {tri(lang, "Coleção", "Collection", "Colección")}
                  </strong>
                  <small className="text-11 leading-normal text-muted">
                    {tri(
                      lang,
                      "Jogos reunidos por tema.",
                      "Games grouped by theme.",
                      "Juegos reunidos por tema.",
                    )}
                  </small>
                </span>
              </RadioGroupItem>
              <RadioGroupItem value="TIERLIST" className={formatOptionClass}>
                <span className={formatIconClass}>
                  <LayoutGrid size={17} aria-hidden />
                </span>
                <span className="grid min-w-0 gap-0.75">
                  <strong className="text-13 font-semibold text-fg">
                    Tierlist
                  </strong>
                  <small className="text-11 leading-normal text-muted">
                    {/* The range is one word to the line breaker (no-break
                        spaces), so no line is a letter alone: two by two,
                        where a card's words have 147px, the Portuguese
                        ended on a line reading "D.". Without "os" it takes
                        two lines there, as the pyramid's and the bingo
                        card's do. */}
                    {tri(
                      lang,
                      "Arraste jogos da biblioteca para tiers de S\u00a0a\u00a0D.",
                      "Drag your library games into tiers from S\u00a0to\u00a0D.",
                      "Arrastra los juegos de la biblioteca a tiers de S\u00a0a\u00a0D.",
                    )}
                  </small>
                </span>
              </RadioGroupItem>
              <RadioGroupItem value="PYRAMID" className={formatOptionClass}>
                <span className={formatIconClass}>
                  <Pyramid size={17} aria-hidden />
                </span>
                <span className="grid min-w-0 gap-0.75">
                  <strong className="text-13 font-semibold text-fg">
                    {tri(lang, "Pirâmide", "Pyramid", "Pirámide")}
                  </strong>
                  <small className="text-11 leading-normal text-muted">
                    {tri(
                      lang,
                      "Só 15 vagas: 1 no topo, 5 na base. Cada escolha conta.",
                      "Only 15 spots: 1 at the top, 5 at the base. Every pick counts.",
                      "Solo 15 lugares: 1 arriba, 5 en la base. Cada elección cuenta.",
                    )}
                  </small>
                </span>
              </RadioGroupItem>
              <RadioGroupItem value="BINGO" className={formatOptionClass}>
                <span className={formatIconClass}>
                  <Grid3x3 size={17} aria-hidden />
                </span>
                <span className="grid min-w-0 gap-0.75">
                  <strong className="text-13 font-semibold text-fg">
                    Bingo
                  </strong>
                  <small className="text-11 leading-normal text-muted">
                    {tri(
                      lang,
                      "Uma cartela 5x5 de jogos para os amigos marcarem.",
                      "A 5x5 card of games for your friends to mark.",
                      "Un cartón de 5x5 con juegos para que tus amigos marquen.",
                    )}
                  </small>
                </span>
              </RadioGroupItem>
            </RadioGroup>
            {/* Ranking is a switch on top of a collection, not a format of its
                own: a tierlist and a pyramid already rank through their
                tiers, and a bingo card is a grid with no order to number. */}
            {format === "COLLECTION" && (
              <ListRankSwitch
                lang={lang}
                checked={ranked}
                onCheckedChange={setRanked}
              />
            )}
            <p className="m-0 text-11 leading-normal text-muted">
              {tri(
                lang,
                "Visibilidade e comentários ficam nas configurações da lista após criar. Um rascunho fica só com você até você publicar.",
                "Visibility and comments live in the list settings after you create it. A draft stays yours alone until you publish it.",
                "La visibilidad y los comentarios están en la configuración de la lista tras crearla. Un borrador queda solo para ti hasta que lo publiques.",
              )}
            </p>
            {error && (
              <p className="m-0 text-12 text-danger" role="alert">
                {error}
              </p>
            )}
            <footer className={dialogFooterClass}>
              <Dialog.Close
                type="button"
                className={dialogActionClass({ tone: "quiet" })}
                data-ui
              >
                {t.cancel}
              </Dialog.Close>
              <button
                type="submit"
                name="intent"
                value="draft"
                className={dialogActionClass()}
                disabled={busy}
                data-ui
              >
                <FilePen size={14} aria-hidden />
                {tri(
                  lang,
                  "Criar como rascunho",
                  "Create as draft",
                  "Crear como borrador",
                )}
              </button>
              <button
                type="submit"
                name="intent"
                value="publish"
                className={dialogActionClass({ tone: "primary" })}
                disabled={busy}
                data-ui
              >
                {busy && (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                )}
                {busy
                  ? tri(lang, "Criando…", "Creating…", "Creando…")
                  : t.createList}
              </button>
            </footer>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
