"use client";

import { useState } from "react";
import { Info, LoaderCircle } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { SCOPE_RESOURCES } from "@/features/developers/app-scopes";
import type { DeveloperApp } from "@/features/developers/app-types";
import { usePortalData } from "./portal-data";
import { formError, portalCard, portalPrimary } from "./portal-ui";

/**
 * What the app's keys may do, by resource: read, write, or neither. Saved,
 * it applies to every live key of the app from the next request on.
 */
export function AppPermissionsForm({
  lang,
  appId,
  initial,
  activeKeys,
}: {
  lang: UiLang;
  appId: string;
  initial: string[];
  activeKeys: number;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const { storeApp } = usePortalData();
  const [scopes, setScopes] = useState<string[]>(initial);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = [...scopes].sort().join() !== [...initial].sort().join();

  function toggle(scope: string) {
    setScopes((current) =>
      current.includes(scope)
        ? current.filter((one) => one !== scope)
        : [...current, scope],
    );
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.patch<{ data: DeveloperApp }>(
        `/account/apps/${appId}`,
        { scopes },
      );
      storeApp(data);
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2000);
    } catch {
      setError(
        t(
          "Não deu para salvar. Tente de novo.",
          "It could not be saved. Try again.",
          "No se pudo guardar. Inténtalo de nuevo.",
        ),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={cn(portalCard, "flex flex-col gap-5 p-5 sm:p-6")}>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-17 font-semibold text-fg">
          {t(
            "O que as chaves podem fazer",
            "What the keys may do",
            "Lo que pueden hacer las llaves",
          )}
        </h2>
        <p className="text-13 leading-relaxed text-dim">
          {t(
            "Peça só o que o aplicativo precisa. Uma chave nunca pode mais do que você.",
            "Ask only for what the app needs. A key can never do more than you can.",
            "Pide solo lo que la aplicación necesita. Una llave nunca puede más que tú.",
          )}
        </p>
      </div>

      <div className="overflow-hidden rounded-12 border border-line">
        <div className="grid grid-cols-[minmax(0,1fr)_88px_88px] border-b border-line bg-inset px-4 py-2.5 text-11 font-semibold tracking-[0.04em] text-muted uppercase">
          <span>{t("Recurso", "Resource", "Recurso")}</span>
          <span className="text-center">{t("Ler", "Read", "Leer")}</span>
          <span className="text-center">
            {t("Escrever", "Write", "Escribir")}
          </span>
        </div>
        <ul>
          {SCOPE_RESOURCES.map((resource) => (
            <li
              key={resource.id}
              className="grid grid-cols-[minmax(0,1fr)_88px_88px] items-center border-b border-line px-4 py-3 last:border-b-0"
            >
              <span className="flex flex-col">
                <span className="text-14 font-semibold text-fg">
                  {tri(lang, ...resource.label)}
                </span>
                <code className="text-11 text-muted">{resource.id}</code>
              </span>
              {(["read", "write"] as const).map((kind) => {
                const scope = `${resource.id}.${kind}`;
                return (
                  <span key={kind} className="grid place-items-center">
                    {resource[kind] ? (
                      <Checkbox
                        checked={scopes.includes(scope)}
                        onCheckedChange={() => toggle(scope)}
                        aria-label={`${tri(lang, ...resource.label)}: ${kind === "read" ? t("ler", "read", "leer") : t("escrever", "write", "escribir")}`}
                      />
                    ) : (
                      <span className="text-muted" aria-hidden>
                        –
                      </span>
                    )}
                  </span>
                );
              })}
            </li>
          ))}
        </ul>
      </div>

      {activeKeys > 0 && (
        <p className="flex gap-2.5 rounded-10 border border-line bg-inset px-3.5 py-3 text-13 leading-relaxed text-dim">
          <Info
            size={16}
            className="mt-0.5 flex-none text-brand-bright"
            aria-hidden
          />
          {activeKeys === 1
            ? t(
                "Vale também para a chave que o aplicativo já tem, já na próxima requisição.",
                "This applies to the app's existing key too, from its next request.",
                "Vale también para la llave que ya tiene la aplicación, desde la próxima petición.",
              )
            : t(
                `Vale também para as ${activeKeys} chaves que o aplicativo já tem, já na próxima requisição.`,
                `This applies to the app's ${activeKeys} existing keys too, from their next request.`,
                `Vale también para las ${activeKeys} llaves que ya tiene la aplicación, desde la próxima petición.`,
              )}
        </p>
      )}
      {error && (
        <p className={formError} role="alert">
          {error}
        </p>
      )}
      <div className="flex items-center justify-end gap-3 border-t border-line pt-5">
        {saved && (
          <span className="text-13 text-success" role="status">
            {t("Salvo", "Saved", "Guardado")}
          </span>
        )}
        <button
          type="button"
          className={portalPrimary}
          disabled={!dirty || saving}
          onClick={save}
          data-ui
        >
          {saving && <LoaderCircle className="spin" size={16} />}
          {t("Salvar permissões", "Save permissions", "Guardar permisos")}
        </button>
      </div>
    </div>
  );
}
