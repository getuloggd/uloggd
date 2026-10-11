"use client";

import { api, settle } from "@/shared/api/api-client";

import { AlertTriangle, Images, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/shared/utils/utils";
import {
  ChoiceDot,
  SettingsCard,
  settingsChoiceClass,
  settingsChoiceItemClass,
  settingsErrorClass,
} from "./settings-card";

type CoverScope = "OWN" | "EVERYONE";

/**
 * What the content around you shows. Font, reading size and motion used to
 * sit here too; they moved to Aparência, where people look for them, and this
 * card is about other people's content.
 */
export function ContentPreferences({
  initialScope,
  lang,
}: {
  initialScope: CoverScope;
  lang: UiLang;
}) {
  const [scope, setScope] = useState(initialScope);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  async function select(next: CoverScope) {
    if (pending || next === scope) return;
    const previous = scope;
    setScope(next);
    setPending(true);
    setError(false);
    const { error: actionError } = await settle(
      api.patch<{ data: unknown }>("/profile", { custom_cover_scope: next }),
    );
    if (actionError) {
      setScope(previous);
      setError(true);
    }
    setPending(false);
  }

  const options = [
    {
      id: "OWN" as const,
      title: tri(lang, "Somente as minhas", "Only mine", "Solo las mías"),
      description: tri(
        lang,
        "Use suas capas personalizadas e mantenha a capa oficial no conteúdo de outras pessoas.",
        "Use your custom covers and keep official art on other people's content.",
        "Usa tus portadas personalizadas y mantén la oficial en el contenido de otras personas.",
      ),
    },
    {
      id: "EVERYONE" as const,
      title: tri(lang, "De todo mundo", "Everyone's", "De todo el mundo"),
      description: tri(
        lang,
        "Veja as capas escolhidas pelo autor de cada biblioteca, lista, avaliação e sessão.",
        "See the covers chosen by each library, list, review, and session author.",
        "Mira las portadas elegidas por el autor de cada biblioteca, lista, reseña y sesión.",
      ),
    },
  ];

  return (
    <div className="grid min-w-0 gap-4">
      <SettingsCard
        id="covers-title"
        icon={Images}
        title={tri(
          lang,
          "Capas personalizadas",
          "Custom covers",
          "Portadas personalizadas",
        )}
        description={tri(
          lang,
          "Escolha quais seleções de capa aparecem enquanto você navega.",
          "Choose whose cover selections appear while you browse.",
          "Elige qué selecciones de portada aparecen mientras navegas.",
        )}
      >
        {/* Side by side where there is room, so the mark stays near the
            option it selects instead of drifting to the far edge. */}
        <RadioGroup
          className="grid grid-cols-[repeat(auto-fit,minmax(min(320px,100%),1fr))] gap-2"
          value={scope}
          disabled={pending}
          onValueChange={(next) => void select(next as CoverScope)}
          aria-label={tri(
            lang,
            "Capas exibidas",
            "Displayed covers",
            "Portadas mostradas",
          )}
        >
          {options.map((option) => (
            <RadioGroupItem
              className={settingsChoiceItemClass}
              value={option.id}
              key={option.id}
            >
              <span className={cn(settingsChoiceClass, "min-h-18 py-3.5")}>
                <span className="grid min-w-0 gap-1">
                  <strong className="text-12 font-[620] text-fg">
                    {option.title}
                  </strong>
                  <small className="text-11 leading-normal font-normal text-muted">
                    {option.description}
                  </small>
                </span>
                {pending && scope === option.id ? (
                  <LoaderCircle
                    className="spin flex-none text-brand-bright"
                    size={18}
                    aria-hidden
                  />
                ) : (
                  <ChoiceDot />
                )}
              </span>
            </RadioGroupItem>
          ))}
        </RadioGroup>
        {error && (
          <p className={settingsErrorClass} role="alert">
            <AlertTriangle className="mt-px flex-none" size={14} aria-hidden />
            {tri(
              lang,
              "Não foi possível salvar a preferência.",
              "Could not save the preference.",
              "No se pudo guardar la preferencia.",
            )}
          </p>
        )}
      </SettingsCard>
    </div>
  );
}
