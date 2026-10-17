"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { Checkbox } from "@/components/ui/checkbox";
import { ApiError, api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { DeveloperApp } from "@/features/developers/app-types";
import { APP_LIMIT } from "@/features/developers/app-scopes";
import { usePortalData } from "./portal-data";
import { formError, portalInput, portalLabel } from "./portal-ui";

/**
 * "Novo aplicativo": a name and agreeing to the terms, then straight into
 * the app. The trigger is passed in, so the same dialog opens from the home
 * page, the grid and the empty state.
 */
export function NewAppDialog({
  lang,
  appCount,
  children,
}: {
  lang: UiLang;
  appCount: number;
  children: ReactNode;
}) {
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const router = useRouter();
  const { storeApp } = usePortalData();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = appCount >= APP_LIMIT;

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim() || !agreed || pending) return;
    setPending(true);
    setError(null);
    try {
      const { data } = await api.post<{ data: DeveloperApp }>("/account/apps", {
        name: name.trim(),
      });
      setOpen(false);
      storeApp(data);
      router.push(`/${lang}/developers/applications/${data.id}`);
    } catch (reason) {
      setError(
        reason instanceof ApiError && reason.message.includes("too many apps")
          ? t(
              `Cada conta pode ter até ${APP_LIMIT} aplicativos.`,
              `Each account can have up to ${APP_LIMIT} apps.`,
              `Cada cuenta puede tener hasta ${APP_LIMIT} aplicaciones.`,
            )
          : t(
              "Não deu para criar o aplicativo. Tente de novo.",
              "The app could not be created. Try again.",
              "No se pudo crear la aplicación. Inténtalo de nuevo.",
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
        setOpen(next);
        if (next) {
          setName("");
          setAgreed(false);
          setError(null);
        }
      }}
    >
      <Dialog.Trigger asChild>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
          <div className="min-w-0">
            <Dialog.Title className={dialogTitleClass}>
              {t("Novo aplicativo", "New application", "Nueva aplicación")}
            </Dialog.Title>
            <Dialog.Description className={dialogDescriptionClass}>
              {full
                ? t(
                    `Você já tem ${APP_LIMIT} aplicativos, o máximo por conta. Exclua um para criar outro.`,
                    `You already have ${APP_LIMIT} apps, the most an account can have. Delete one to make another.`,
                    `Ya tienes ${APP_LIMIT} aplicaciones, el máximo por cuenta. Elimina una para crear otra.`,
                  )
                : t(
                    "Dê um nome. Ícone, descrição e permissões vêm depois.",
                    "Give it a name. Icon, description and permissions come after.",
                    "Ponle un nombre. Ícono, descripción y permisos vienen después.",
                  )}
            </Dialog.Description>
          </div>
          {!full && (
            <form className="flex flex-col gap-4" onSubmit={create}>
              <label className={portalLabel}>
                {t("Nome", "Name", "Nombre")}
                <input
                  className={`${portalInput} h-11`}
                  value={name}
                  maxLength={60}
                  autoFocus
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t("Meu bot", "My bot", "Mi bot")}
                />
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-13 leading-relaxed text-dim">
                <Checkbox
                  className="mt-0.5"
                  checked={agreed}
                  onCheckedChange={(value) => setAgreed(Boolean(value))}
                />
                <span>
                  {t("Concordo com os ", "I agree to the ", "Acepto los ")}
                  <Link
                    className="text-brand-bright underline underline-offset-3"
                    href={`/${lang}/legal/terms`}
                    target="_blank"
                    data-ui
                  >
                    {t("Termos de Uso", "Terms of Use", "Términos de Uso")}
                  </Link>
                  {t(
                    " e a usar a API como a documentação descreve.",
                    " and to use the API as the documentation describes.",
                    " y a usar la API como la documentación describe.",
                  )}
                </span>
              </label>
              {error && (
                <p className={formError} role="alert">
                  {error}
                </p>
              )}
              <div className={dialogFooterClass}>
                <Dialog.Close asChild>
                  <button type="button" className={dialogActionClass()} data-ui>
                    {t("Cancelar", "Cancel", "Cancelar")}
                  </button>
                </Dialog.Close>
                <button
                  type="submit"
                  className={dialogActionClass({ tone: "primary" })}
                  disabled={!name.trim() || !agreed || pending}
                  data-ui
                >
                  {pending && <LoaderCircle className="spin" size={16} />}
                  {t("Criar", "Create", "Crear")}
                </button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
