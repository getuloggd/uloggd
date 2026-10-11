"use client";

import { Check, Download, Share, SquarePlus, Smartphone } from "lucide-react";
import { useInstallState } from "@/shared/hooks/use-install-state";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { SettingsCard, settingsButtonClass } from "./settings-card";

/**
 * Installing uloggd, from settings.
 *
 * The banner is dismissible and remembered, which is right for a banner and
 * wrong as the only way in: someone who said no in March should still be able
 * to change their mind in June without clearing site data. This is that way in,
 * and it also answers the question the banner cannot, which is whether the app
 * is already installed.
 *
 * Shares `useInstallState` with the banner so the two can never disagree about
 * that, which would read as the site not knowing what it is.
 */
export function InstallSettings({ lang }: { lang: UiLang }) {
  const t = uiText(lang);
  const { state, install } = useInstallState();

  return (
    <SettingsCard
      id="install-title"
      icon={state === "installed" ? Check : Smartphone}
      title={
        state === "installed"
          ? tri(
              lang,
              "uloggd instalado",
              "uloggd installed",
              "uloggd instalado",
            )
          : tri(lang, "Instalar o uloggd", "Install uloggd", "Instalar uloggd")
      }
      description={
        state === "installed"
          ? tri(
              lang,
              "Você está usando o uloggd instalado, aberto direto da tela inicial. Para remover, use a opção de desinstalar do próprio sistema.",
              "You are using the installed uloggd, opened straight from your home screen. To remove it, use your system's uninstall option.",
              "Estás usando uloggd instalado, abierto desde tu pantalla de inicio. Para quitarlo, usa la opción de desinstalar del sistema.",
            )
          : state === "ready"
            ? tri(
                lang,
                "Abre sem barra de navegador e recebe avisos com o app fechado. Ocupa poucos megabytes.",
                "Opens without browser chrome and receives alerts while closed. It takes only a few megabytes.",
                "Se abre sin barra del navegador y recibe avisos con la app cerrada. Ocupa pocos megabytes.",
              )
            : state === "manual"
              ? tri(
                  lang,
                  "No iPhone a instalação é manual, e é o que libera as notificações push por lá.",
                  "On iPhone the install is manual, and it is what enables push notifications there.",
                  "En iPhone la instalación es manual, y es lo que habilita las notificaciones push allí.",
                )
              : // One situation, said once. It used to say that this browser
                // could not install and then point at the install icon in the
                // address bar of the same browser.
                tri(
                  lang,
                  "A opção de instalar não está disponível neste navegador agora. Se o uloggd já está instalado, abra pelo ícone dele; para instalar, use o Chrome ou o Edge, no computador ou no Android.",
                  "Installing is not available in this browser right now. If uloggd is already installed, open it from its icon; to install it, use Chrome or Edge on a computer or on Android.",
                  "La opción de instalar no está disponible en este navegador ahora. Si uloggd ya está instalado, ábrelo desde su icono; para instalarlo, usa Chrome o Edge en el ordenador o en Android.",
                )
      }
    >
      {state === "ready" && (
        <div>
          <button
            type="button"
            className={settingsButtonClass}
            onClick={() => void install()}
            data-ui
          >
            <Download size={15} aria-hidden />
            {tri(lang, "Instalar agora", "Install now", "Instalar ahora")}
          </button>
        </div>
      )}

      {state === "manual" && (
        // The two icons sit in the sentence, so the line centres them on the
        // words instead of letting them hang on the baseline.
        <p className="m-0 flex flex-wrap items-center gap-1 text-11 leading-normal text-muted">
          {tri(lang, "Toque em", "Tap", "Toca")}
          <Share size={13} aria-hidden />
          <b className="font-semibold text-fg">{t.share}</b>
          {tri(lang, "e depois", "then", "y luego")}
          <SquarePlus size={13} aria-hidden />
          <b className="font-semibold text-fg">
            {tri(
              lang,
              "Adicionar à Tela de Início",
              "Add to Home Screen",
              "Añadir a pantalla de inicio",
            )}
          </b>
        </p>
      )}
    </SettingsCard>
  );
}
