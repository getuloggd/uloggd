"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterBarClass,
  dialogHeaderBarClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  FilePlus2,
  LoaderCircle,
  Plus,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import { api } from "@/shared/api/api-client";
import {
  awardPreset,
  parseAward,
  type AwardDocument,
} from "@/features/awards/awards";
import { AwardSettings } from "./award-settings";
import { AwardSelect } from "./award-select";
import { primaryActionClass } from "@/components/shared/page-sections";
import type { SaveRef } from "@/components/shared/rich-text/notices";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

export function AwardCreate({ lang, year }: { lang: UiLang; year: number }) {
  const t = uiText(lang);
  const [open, setOpen] = useState(false);
  const [doc, setDoc] = useState<AwardDocument | null>(null);
  const [preset, setPreset] = useState("personal");
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rulesSave: SaveRef = useRef<SaveRef["current"]>(null);
  const router = useRouter();
  const title = tri(lang, "Nova premiação", "New awards", "Nueva premiación");
  function start() {
    setDoc({
      name: "",
      year,
      mode: "PERSONAL",
      rules: "",
      source: "CATALOG",
      source_list_id: null,
      visibility: "PUBLIC",
      status: "DRAFT",
      categories: awardPreset("personal", lang, () => crypto.randomUUID()),
    });
    setPreset("personal");
    setSourceName(null);
    setError(null);
    setOpen(true);
  }
  async function create() {
    if (!doc || pending) return;
    // The rules as their editor checked them; a text it refuses is not
    // sent, and the field says why.
    const rules = rulesSave.current
      ? rulesSave.current()
      : { ok: true, text: doc.rules };
    if (!rules.ok) return;
    setError(null);
    setPending(true);
    try {
      const value = parseAward({
        ...doc,
        rules: rules.text,
        categories: awardPreset(
          preset as "personal" | "tga" | "blank",
          lang,
          () => crypto.randomUUID(),
        ),
      });
      const answer = await api.post<{ data: { public_id: string } }>(
        "/awards",
        value,
      );
      setOpen(false);
      router.push(`/${lang}/awards/${answer.data.public_id}?edit=1`);
    } catch {
      setError(
        tri(
          lang,
          "Confira o nome, o ano e a lista base. Não foi possível criar a premiação.",
          "Check the name, year and source list. The award could not be created.",
          "Revisa el nombre, el año y la lista base. No se pudo crear la premiación.",
        ),
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!pending) setOpen(next);
      }}
    >
      {/* The hero's call to action, as the lists' "Nova lista" and the
          gallery's "Publicar na galeria": the page's large primary button, the
          whole row on a phone. */}
      <button
        className={cn(primaryActionClass, "max-sm:w-full")}
        type="button"
        data-ui
        onClick={start}
      >
        <Plus size={16} />
        {title}
      </button>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        {/* Flush: the settings inside carry their own 20px inset. */}
        <Dialog.Content
          className={dialogPopupClass({ size: "lg", inset: "flush" })}
        >
          <header className={dialogHeaderBarClass}>
            <div className="min-w-0">
              <Dialog.Title
                className={cn(dialogTitleClass, "flex items-center gap-2.5")}
              >
                <Trophy size={20} className="flex-none" aria-hidden />
                {title}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Comece por um modelo e personalize categorias, indicados e vencedores.",
                  "Start with a template and customize categories, nominees and winners.",
                  "Empieza con una plantilla y personaliza categorías, nominados y ganadores.",
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              disabled={pending}
              aria-label={t.close}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          {doc && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <fieldset disabled={pending} className="awards-form-fields">
                <AwardSettings
                  doc={doc}
                  onChange={setDoc}
                  sourceName={sourceName}
                  onSourceName={setSourceName}
                  lang={lang}
                  rulesSave={rulesSave}
                  disabled={pending}
                />
                <div className="awards-field">
                  <span>
                    {tri(
                      lang,
                      "Modelo inicial",
                      "Starting template",
                      "Plantilla inicial",
                    )}
                  </span>
                  <AwardSelect
                    label={tri(
                      lang,
                      "Modelo inicial",
                      "Starting template",
                      "Plantilla inicial",
                    )}
                    value={preset}
                    onChange={setPreset}
                    options={[
                      {
                        value: "personal",
                        icon: UserRound,
                        label: tri(
                          lang,
                          "Pessoal: 6 categorias",
                          "Personal: 6 categories",
                          "Personal: 6 categorías",
                        ),
                      },
                      {
                        value: "tga",
                        icon: Trophy,
                        label: tri(
                          lang,
                          "Inspirado no TGA: 12 categorias",
                          "Inspired by TGA: 12 categories",
                          "Inspirado en TGA: 12 categorías",
                        ),
                      },
                      {
                        value: "blank",
                        icon: FilePlus2,
                        label: tri(
                          lang,
                          "Começar do zero",
                          "Start from scratch",
                          "Empezar desde cero",
                        ),
                      },
                    ]}
                  />
                  <p className="awards-help">
                    {tri(
                      lang,
                      "Todos os nomes e limites podem ser alterados depois.",
                      "All names and limits can be changed later.",
                      "Todos los nombres y límites se pueden cambiar después.",
                    )}
                  </p>
                </div>
              </fieldset>
              {error && (
                <p className="mx-5 mt-0 mb-4 text-12 text-danger" role="alert">
                  {error}
                </p>
              )}
              <footer className={dialogFooterBarClass}>
                <button
                  className={dialogActionClass({ tone: "primary" })}
                  disabled={pending}
                  type="submit"
                  data-ui
                >
                  {pending ? (
                    <LoaderCircle size={16} className="spin" aria-hidden />
                  ) : (
                    <Plus size={16} aria-hidden />
                  )}
                  {tri(
                    lang,
                    "Criar rascunho",
                    "Create draft",
                    "Crear borrador",
                  )}
                </button>
              </footer>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
