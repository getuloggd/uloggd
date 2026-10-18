"use client";

import { api, settle } from "@/shared/api/api-client";

import * as Dialog from "@/components/ui/dialog";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import { Check, Images, LoaderCircle, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  originalGameCover,
  resolveGameCover,
} from "@/features/games/game-cover";
import { MediaLightbox } from "@/features/media/components/media-lightbox";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Cover = {
  url: string;
  source: "default" | "localized" | "edition";
};

export function CoverSelector({
  game,
  covers,
  savedCover,
  lang,
  enabled,
}: {
  game: { id: number; slug: string; coverUrl: string; name: string };
  covers: Cover[];
  savedCover: string | null;
  lang: UiLang;
  enabled: boolean;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const fallback = covers[0]?.url ?? game.coverUrl;
  const initial = resolveGameCover(fallback, savedCover);
  const [open, setOpen] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);
  const [selected, setSelected] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Spanish read "Default / Localized / Edition": the labels were Portuguese
  // or English, with no third case.
  const labels = {
    default: tri(lang, "Padrão", "Default", "Predeterminada"),
    localized: tri(lang, "Localizada", "Localized", "Localizada"),
    edition: tri(lang, "Edição", "Edition", "Edición"),
  };

  function close() {
    if (pending) return;
    setSelected(saved);
    setError(null);
    setOpen(false);
  }

  async function save() {
    if (!enabled) {
      setError(
        tri(
          lang,
          "Entre para salvar uma capa.",
          "Sign in to save a cover.",
          "Inicia sesión para guardar una portada.",
        ),
      );
      return;
    }
    if (!selected || pending) return;
    setPending(true);
    setError(null);
    // POST rather than PATCH: this sits on the game page, where the game may
    // not be in the library at all yet, and PATCH edits a row that exists.
    // Saying how a game should look is the same kind of thing as rating it,
    // which has always come through here.
    const { error: saveError } = await settle(
      api.post<{ data: unknown }>("/library", {
        igdb_id: game.id,
        game_slug: game.slug,
        cover_url: selected,
      }),
    );
    if (saveError) {
      setError(
        tri(
          lang,
          "Não foi possível salvar a capa.",
          "Could not save the cover.",
          "No se pudo guardar la portada.",
        ),
      );
    } else {
      setSaved(selected);
      setOpen(false);
      window.dispatchEvent(
        new CustomEvent("uloggd:cover-changed", {
          detail: { gameId: game.id, coverUrl: selected },
        }),
      );
      router.refresh();
    }
    setPending(false);
  }

  return (
    <section className="game-cover-picker">
      <button
        type="button"
        className="game-cover-primary"
        data-feedback="image"
        aria-label={tri(
          lang,
          "Ver capa do jogo",
          "View game cover",
          "Ver portada del juego",
        )}
        onClick={() => setViewing(0)}
      >
        {/* All options are trusted IGDB image URLs returned by the server. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={saved} alt={`${t.coverOf} ${game.name}`} />
      </button>
      <MediaLightbox
        items={[
          {
            id: String(game.id),
            url: originalGameCover(saved),
            alt: `${t.coverOf} ${game.name}`,
          },
        ]}
        active={viewing}
        onActiveChange={setViewing}
        lang={lang}
        title={game.name}
      />
      {/* Over the cover's corner until 961px, under it from there. Under the
          cover it made the cover's column 48px taller, and below 961px that
          column decides how tall the stage is (a visitor's title beside it is
          shorter), so the tabs and everything under them sat 48px lower for
          a game with other covers than for one without, and the route's
          skeleton, which cannot know which it is, was wrong for one of them.
          From 961px the stage is at least 522px whatever the column holds.
          The label stays in the name on a phone, where only the icon and the
          count fit on a 124px cover. On a touch screen the 28px chip
          answers a 44px tall area around it (the 40 to 44px the other
          controls give a finger) through a transparent layer, so neither the
          chip nor the column grows; the layer stays inside the cover's right
          edge and only below 961px, where the chip is the positioned box it
          hangs from. */}
      {covers.length > 1 && (
        <button
          className={cn(
            "absolute right-1.5 bottom-1.5 z-2 flex min-h-7 cursor-pointer items-center gap-1.5 rounded-7 border border-white/22 bg-black/65 px-2 text-11 font-medium text-white backdrop-blur-[6px] hover:bg-black/80",
            "max-[961px]:pointer-coarse:before:absolute max-[961px]:pointer-coarse:before:-inset-x-1.5 max-[961px]:pointer-coarse:before:-inset-y-2 max-[961px]:pointer-coarse:before:content-['']",
            "min-[961px]:static min-[961px]:mt-3 min-[961px]:min-h-9 min-[961px]:w-full min-[961px]:justify-center min-[961px]:border-edge min-[961px]:bg-raised min-[961px]:px-2.5 min-[961px]:text-dim min-[961px]:backdrop-blur-none min-[961px]:hover:border-line-strong min-[961px]:hover:bg-hover min-[961px]:hover:text-fg",
          )}
          type="button"
          data-ui
          // Named as a sentence: from its parts it read "Alterar capa2", the
          // hidden label and the count with nothing between them.
          aria-label={tri(
            lang,
            `Alterar capa, ${covers.length} opções`,
            `Change cover, ${covers.length} options`,
            `Cambiar portada, ${covers.length} opciones`,
          )}
          onClick={() => {
            setSelected(saved);
            setOpen(true);
          }}
        >
          <Images size={14} aria-hidden />
          <span className="sr-only min-[961px]:not-sr-only">
            {tri(lang, "Alterar capa", "Change cover", "Cambiar portada")}
          </span>
          <span className="font-interface text-10 font-[550] text-white/80 min-[961px]:ml-auto min-[961px]:text-muted">
            {covers.length}
          </span>
        </button>
      )}
      <Dialog.Root
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : close())}
      >
        <Dialog.Portal>
          <Dialog.Overlay
            className={cn("cover-modal-backdrop", rootVeilClass("deep"))}
          />
          <Dialog.Content className="cover-modal">
            <header>
              <div>
                <Dialog.Title>
                  {tri(lang, "Escolher capa", "Choose cover", "Elegir portada")}
                </Dialog.Title>
                <Dialog.Description>
                  {tri(
                    lang,
                    "Escolha como este jogo aparece na sua biblioteca.",
                    "Choose how this game appears across your library.",
                    "Elige cómo aparece este juego en tu biblioteca.",
                  )}
                </Dialog.Description>
              </div>
              <button type="button" onClick={close} aria-label={t.close}>
                <X size={19} />
              </button>
            </header>
            <div className="cover-modal-grid">
              {covers.map((cover) => (
                <button
                  key={cover.url}
                  type="button"
                  data-feedback="image"
                  data-active={selected === cover.url || undefined}
                  onClick={() => setSelected(cover.url)}
                >
                  <span className="cover-modal-image">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={cover.url} alt="" />
                    {selected === cover.url && <Check size={16} />}
                  </span>
                  <strong>{labels[cover.source]}</strong>
                  {saved === cover.url && (
                    <small>{tri(lang, "Em uso", "In use", "En uso")}</small>
                  )}
                </button>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
            <footer>
              <button type="button" onClick={close} disabled={pending}>
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={save}
                disabled={pending || selected === saved}
              >
                {pending ? (
                  <LoaderCircle className="spin" size={14} />
                ) : (
                  <Check size={14} />
                )}
                {tri(lang, "Salvar capa", "Save cover", "Guardar portada")}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
