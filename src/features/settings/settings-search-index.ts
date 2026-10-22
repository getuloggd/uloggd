import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { settingsTabLabel, type SettingsTab } from "./settings-tabs";

/**
 * Every settings card, for the search above the tabs.
 *
 * Each entry names the tab the card lives in and the id of the card's
 * heading, which is also its address: `?tab=security#security-sessions-title`
 * opens the tab and scrolls to the card, from a link as much as from the
 * search. A card whose heading does not carry its id yet still works; the
 * search opens its tab and stops at the top.
 *
 * Titles are the headings as the cards print them, so what the search offers
 * is what the reader then sees. Keywords are the other words someone might
 * type for the same thing ("2fa", "bloqueados", "apagar").
 */
type Entry = {
  tab: SettingsTab;
  id: string;
  title: [pt: string, en: string, es: string];
  keywords: string;
};

const ENTRIES: Entry[] = [
  // Geral
  {
    tab: "general",
    id: "general-username-title",
    title: ["Nome de usuário", "Username", "Nombre de usuario"],
    keywords: "@ handle arroba usuario user nome name cambiar alterar mudar",
  },
  {
    tab: "general",
    id: "general-login-methods-title",
    title: ["Como você entra", "How you sign in", "Cómo inicias sesión"],
    keywords:
      "login entrar acesso google discord twitch email metodos methods métodos acceso",
  },
  {
    tab: "general",
    id: "general-birth-date-title",
    title: ["Data de nascimento", "Birth date", "Fecha de nacimiento"],
    keywords: "idade age edad aniversário birthday cumpleaños nascimento",
  },
  {
    tab: "general",
    id: "general-infractions-title",
    title: ["Infrações", "Infractions", "Infracciones"],
    keywords:
      "moderação moderation moderación advertência warning aviso suspensão ban contestar appeal apelar",
  },
  // Perfil
  {
    tab: "profile",
    id: "profile-layout-title",
    title: ["Layout do perfil", "Profile layout", "Diseño del perfil"],
    keywords: "studio estúdio editor blocos blocks bloques template modelo",
  },
  {
    tab: "profile",
    id: "profile-details-title",
    title: [
      "Informações públicas",
      "Public information",
      "Información pública",
    ],
    keywords:
      "nome de exibição display name bio pronomes pronouns redes sociais social youtube instagram twitter pensamento thought",
  },
  {
    tab: "profile",
    id: "profile-avatar-title",
    title: ["Avatar do perfil", "Profile avatar", "Avatar del perfil"],
    keywords: "foto photo imagen imagem picture avatar",
  },
  {
    tab: "profile",
    id: "profile-banner-title",
    title: ["Banner do perfil", "Profile banner", "Banner del perfil"],
    keywords: "capa cover portada fundo background imagem image",
  },
  {
    tab: "profile",
    id: "profile-showcase-title",
    title: ["Vitrine", "Showcase", "Vitrina"],
    keywords: "markdown destaque featured texto text",
  },
  // Preferências
  {
    tab: "preferences",
    id: "covers-title",
    title: ["Capas personalizadas", "Custom covers", "Portadas personalizadas"],
    keywords: "capa cover portada arte art",
  },
  {
    tab: "appearance",
    id: "interface-title",
    title: [
      "Texto e acessibilidade",
      "Text and accessibility",
      "Texto y accesibilidad",
    ],
    keywords:
      "fonte font fuente tamanho size tamaño leitura reading movimento motion animação animation avisos notices minério minerio mineral acessibilidade accessibility",
  },
  {
    tab: "preferences",
    id: "install-title",
    title: ["Instalar o uloggd", "Install uloggd", "Instalar uloggd"],
    keywords: "app aplicativo aplicación pwa tela inicial home screen instalar",
  },
  {
    tab: "preferences",
    id: "push-title",
    title: ["Notificações push", "Push notifications", "Notificaciones push"],
    keywords:
      "notificação notification notificación aviso alerta alert push aparelho device dispositivo",
  },
  // Arcade
  {
    tab: "arcade",
    id: "arcade-grants-title",
    title: ["Jogos do Arcade", "Arcade games", "Juegos de Arcade"],
    keywords:
      "arcade jogos games juegos permissão permission permiso apelido nickname apodo revogar revoke revocar esquecer forget olvidar identificador identifier",
  },
  // Privacidade
  {
    tab: "privacy",
    id: "privacy-account-title",
    title: ["Conta privada", "Private account", "Cuenta privada"],
    keywords:
      "privado private pedidos para seguir follow requests solicitudes seguidores followers aprovar approve",
  },
  {
    tab: "privacy",
    id: "privacy-profile-comments-title",
    title: [
      "Comentários no perfil",
      "Profile comments",
      "Comentarios del perfil",
    ],
    keywords: "comentar comment comentario mural",
  },
  {
    tab: "privacy",
    id: "privacy-post-comments-title",
    title: [
      "Comentários nas suas publicações",
      "Comments on your posts",
      "Comentarios en tus publicaciones",
    ],
    keywords: "comentar comment comentario avaliações reviews listas lists",
  },
  {
    tab: "privacy",
    id: "privacy-visibility-title",
    title: [
      "Quem pode ver seu perfil",
      "Who can see your profile",
      "Quién puede ver tu perfil",
    ],
    keywords: "visibilidade visibility visibilidad seguidores followers",
  },
  {
    tab: "privacy",
    id: "privacy-library-title",
    title: [
      "Quem vê sua biblioteca",
      "Who sees your library",
      "Quién ve tu biblioteca",
    ],
    keywords: "biblioteca library visibilidade visibility jogos games juegos",
  },
  {
    tab: "privacy",
    id: "privacy-twitch-title",
    title: [
      "Live da Twitch no perfil",
      "Twitch stream on your profile",
      "Directo de Twitch en tu perfil",
    ],
    keywords: "twitch live stream ao vivo directo",
  },
  {
    tab: "privacy",
    id: "privacy-steam-title",
    title: [
      "O que você está jogando",
      "What you are playing",
      "A qué estás jugando",
    ],
    keywords: "steam jogando playing jugando agora now",
  },
  {
    tab: "privacy",
    id: "privacy-blocked-title",
    title: ["Contas bloqueadas", "Blocked accounts", "Cuentas bloqueadas"],
    keywords: "bloquear block bloqueados blocked desbloquear unblock",
  },
  // Aparência
  {
    tab: "appearance",
    id: "appearance-title",
    title: ["Tema do uloggd", "uloggd theme", "Tema de uloggd"],
    keywords: "tema theme claro escuro light dark oscuro cores colors colores",
  },
  // Conexões
  {
    tab: "connections",
    id: "connections-title",
    title: ["Conexões", "Connections", "Conexiones"],
    keywords: "twitch steam conectar connect vincular link contas accounts",
  },
  // Importar
  {
    tab: "import",
    id: "backloggd-import-title",
    title: [
      "Trazer jogos do Backloggd",
      "Bring games from Backloggd",
      "Traer juegos de Backloggd",
    ],
    keywords: "backloggd importar import biblioteca library",
  },
  // Segurança
  {
    tab: "security",
    id: "security-overview-title",
    title: ["Resumo da segurança", "Security overview", "Resumen de seguridad"],
    keywords: "segurança security seguridad proteção protection resumo summary",
  },
  {
    tab: "security",
    id: "security-email-title",
    title: ["E-mail da conta", "Account email", "Correo de la cuenta"],
    keywords: "email e-mail correo endereço address trocar change cambiar",
  },
  {
    tab: "security",
    id: "security-password-title",
    title: ["Senha", "Password", "Contraseña"],
    keywords: "senha password contraseña trocar change cambiar criar create",
  },
  {
    tab: "security",
    id: "security-two-factor-title",
    title: [
      "Verificação em duas etapas",
      "Two-factor authentication",
      "Verificación en dos pasos",
    ],
    keywords:
      "2fa mfa totp autenticador authenticator código code recuperação recovery backup",
  },
  {
    tab: "security",
    id: "security-passkeys-title",
    title: ["Chaves de acesso", "Passkeys", "Llaves de acceso"],
    keywords: "passkey webauthn biometria biometrics huella digital chave key",
  },
  {
    tab: "security",
    id: "security-sessions-title",
    title: ["Sessões", "Sessions", "Sesiones"],
    keywords:
      "sessão session sesión aparelhos devices dispositivos desconectar sign out cerrar",
  },
  // Dados
  {
    tab: "data",
    id: "data-export-title",
    title: ["Exportar dados", "Export data", "Exportar datos"],
    keywords: "exportar export baixar download descargar json backup cópia",
  },
  {
    tab: "data",
    id: "data-clear-title",
    title: ["Limpar dados", "Clear data", "Limpiar datos"],
    keywords: "limpar clear limpiar apagar delete borrar remover",
  },
  {
    tab: "data",
    id: "delete-account-title",
    title: ["Apagar conta", "Delete account", "Eliminar cuenta"],
    keywords: "apagar excluir delete eliminar borrar conta account cuenta",
  },
];

export type SettingsSearchItem = {
  tab: SettingsTab;
  id: string;
  title: string;
  section: string;
  /** Title, section and keywords, folded for matching. */
  haystack: string;
};

/** Lowercase without accents, so "seguranca" finds "Segurança". */
export function foldSearchText(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

export function settingsSearchItems(lang: UiLang): SettingsSearchItem[] {
  return ENTRIES.map((entry) => {
    const title = tri(lang, ...entry.title);
    const section = settingsTabLabel(entry.tab, lang);
    return {
      tab: entry.tab,
      id: entry.id,
      title,
      section,
      // Every locale's title, not only the reader's: someone reading Spanish
      // who types "password" should still land on the card.
      haystack: foldSearchText(
        [...entry.title, section, entry.keywords].join(" "),
      ),
    };
  });
}

/** Every word typed has to appear somewhere in the entry, in any order. */
export function matchesSettingsSearch(item: SettingsSearchItem, query: string) {
  const words = foldSearchText(query).split(/\s+/).filter(Boolean);
  return (
    words.length > 0 && words.every((word) => item.haystack.includes(word))
  );
}

/** The card ids every tab is expected to carry, for the tabs' own tests. */
export const SETTINGS_CARD_IDS = ENTRIES.map(({ tab, id }) => ({ tab, id }));
