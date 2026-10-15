"use client";

import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { AppGeneralForm } from "./app-general-form";
import { AppKeysPanel } from "./app-keys-panel";
import { AppPermissionsForm } from "./app-permissions-form";
import { AppScreen } from "./app-screen";

/** An app's three pages, each a section of the app's sidebar. */
export function AppGeneralPage({
  lang,
  appId,
}: {
  lang: UiLang;
  appId: string;
}) {
  return (
    <AppScreen
      lang={lang}
      appId={appId}
      title={tri(
        lang,
        "Informações gerais",
        "General information",
        "Información general",
      )}
      lead={tri(
        lang,
        "Como o aplicativo se chama, o que ele faz e o ícone que o representa.",
        "What the app is called, what it does and the icon that stands for it.",
        "Cómo se llama la aplicación, qué hace y el ícono que la representa.",
      )}
    >
      {(app) => <AppGeneralForm key={app.id} lang={lang} app={app} />}
    </AppScreen>
  );
}

export function AppPermissionsPage({
  lang,
  appId,
}: {
  lang: UiLang;
  appId: string;
}) {
  return (
    <AppScreen
      lang={lang}
      appId={appId}
      title={tri(lang, "Permissões", "Permissions", "Permisos")}
      shape="permissions"
      lead={tri(
        lang,
        "O que as chaves deste aplicativo podem ler e escrever em nome da sua conta.",
        "What this app's keys may read and write on your account's behalf.",
        "Lo que las llaves de esta aplicación pueden leer y escribir en nombre de tu cuenta.",
      )}
    >
      {(app) => (
        <AppPermissionsForm
          key={app.id}
          lang={lang}
          appId={app.id}
          initial={app.scopes}
          activeKeys={app.active_keys}
        />
      )}
    </AppScreen>
  );
}

export function AppKeysPage({ lang, appId }: { lang: UiLang; appId: string }) {
  return (
    <AppScreen
      lang={lang}
      appId={appId}
      title={tri(lang, "Chaves", "Keys", "Llaves")}
      shape="keys"
      lead={tri(
        lang,
        "As chaves que seu código usa para falar com a API, com as permissões do aplicativo.",
        "The keys your code uses to talk to the API, with the app's permissions.",
        "Las llaves que tu código usa para hablar con la API, con los permisos de la aplicación.",
      )}
    >
      {(app) => (
        <AppKeysPanel
          lang={lang}
          appId={app.id}
          keys={app.keys}
          hasScopes={app.scopes.length > 0}
        />
      )}
    </AppScreen>
  );
}
