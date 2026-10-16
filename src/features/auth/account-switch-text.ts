import { MAX_DEVICE_ACCOUNTS } from "@/integrations/better-auth/cookies";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The words of "Mudar de conta", in one place: the sidebar menu, the phone
 * drawer, the developer portal's menu, the login page and the code page say
 * the same thing the same way.
 */
export function accountSwitchText(lang: UiLang) {
  return {
    switchAccount: tri(
      lang,
      "Mudar de conta",
      "Switch account",
      "Cambiar de cuenta",
    ),
    addAccount: tri(lang, "Adicionar conta", "Add account", "Añadir cuenta"),
    addAccountTitle: tri(
      lang,
      "Adicionar uma conta",
      "Add an account",
      "Añadir una cuenta",
    ),
    addAccountDescription: tri(
      lang,
      "Entre com outra conta. As que já estão neste navegador continuam conectadas.",
      "Sign in with another account. The ones already in this browser stay signed in.",
      "Entra con otra cuenta. Las que ya están en este navegador siguen conectadas.",
    ),
    manageAccounts: tri(
      lang,
      "Gerenciar contas",
      "Manage accounts",
      "Administrar cuentas",
    ),
    manageDescription: tri(
      lang,
      "As contas conectadas neste navegador. Sair de uma não tira as outras.",
      "The accounts signed in on this browser. Signing out of one leaves the others.",
      "Las cuentas conectadas en este navegador. Cerrar sesión en una no cierra las demás.",
    ),
    switchDescription: tri(
      lang,
      "Escolha a conta que quer usar neste navegador.",
      "Choose the account to use in this browser.",
      "Elige la cuenta que quieres usar en este navegador.",
    ),
    signOutAll: tri(
      lang,
      "Sair de todas as contas",
      "Sign out of all accounts",
      "Cerrar sesión en todas las cuentas",
    ),
    signOut: tri(lang, "Sair", "Sign out", "Cerrar sesión"),
    signOutOf: (name: string) =>
      tri(
        lang,
        `Sair de ${name}`,
        `Sign out of ${name}`,
        `Cerrar sesión de ${name}`,
      ),
    signingOut: tri(lang, "Saindo…", "Signing out…", "Cerrando sesión…"),
    continueAs: (name: string) =>
      tri(
        lang,
        `Continuar como ${name}`,
        `Continue as ${name}`,
        `Continuar como ${name}`,
      ),
    orAnotherAccount: tri(
      lang,
      "ou entre com outra conta",
      "or sign in with another account",
      "o entra con otra cuenta",
    ),
    current: tri(lang, "conta atual", "current", "cuenta actual"),
    suspended: tri(lang, "Suspensa", "Suspended", "Suspendida"),
    limit: tri(
      lang,
      `Limite de ${MAX_DEVICE_ACCOUNTS} contas neste navegador`,
      `Limit of ${MAX_DEVICE_ACCOUNTS} accounts in this browser`,
      `Límite de ${MAX_DEVICE_ACCOUNTS} cuentas en este navegador`,
    ),
    full: tri(
      lang,
      `Este navegador já tem ${MAX_DEVICE_ACCOUNTS} contas conectadas. Saia de uma delas para adicionar outra.`,
      `This browser already holds ${MAX_DEVICE_ACCOUNTS} signed-in accounts. Sign out of one of them to add another.`,
      `Este navegador ya tiene ${MAX_DEVICE_ACCOUNTS} cuentas conectadas. Cierra sesión en una de ellas para añadir otra.`,
    ),
    loadFailed: tri(
      lang,
      "Não foi possível carregar as contas.",
      "Could not load the accounts.",
      "No se pudieron cargar las cuentas.",
    ),
    tryAgain: tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo"),
    switchFailed: tri(
      lang,
      "Não foi possível mudar de conta. Tente de novo.",
      "Could not switch accounts. Try again.",
      "No se pudo cambiar de cuenta. Inténtalo de nuevo.",
    ),
    switchLimited: tri(
      lang,
      "Você trocou para esta conta muitas vezes seguidas. Espere alguns minutos e tente de novo.",
      "You switched to this account too many times in a row. Wait a few minutes and try again.",
      "Cambiaste a esta cuenta demasiadas veces seguidas. Espera unos minutos e inténtalo de nuevo.",
    ),
    accountGone: tri(
      lang,
      "Essa conta não está mais conectada neste navegador.",
      "That account is no longer signed in on this browser.",
      "Esa cuenta ya no está conectada en este navegador.",
    ),
    signOutFailed: tri(
      lang,
      "Não foi possível sair. Tente de novo.",
      "Could not sign out. Try again.",
      "No se pudo cerrar la sesión. Inténtalo de nuevo.",
    ),
    staleTitle: tri(
      lang,
      "Outra conta está ativa agora",
      "Another account is active now",
      "Ahora hay otra cuenta activa",
    ),
    staleDescription: tri(
      lang,
      "Esta aba ainda mostra a conta anterior, então nada foi salvo. Recarregue para continuar com a conta ativa neste navegador.",
      "This tab still shows the previous account, so nothing was saved. Reload to carry on with the account active in this browser.",
      "Esta pestaña todavía muestra la cuenta anterior, así que no se guardó nada. Recarga para seguir con la cuenta activa en este navegador.",
    ),
    // Asked instead of a second reload in a row, when nothing was sent.
    staleMovedDescription: tri(
      lang,
      "Esta aba ainda mostra a conta anterior. Recarregue para continuar com a conta ativa neste navegador.",
      "This tab still shows the previous account. Reload to carry on with the account active in this browser.",
      "Esta pestaña todavía muestra la cuenta anterior. Recarga para seguir con la cuenta activa en este navegador.",
    ),
    reload: tri(lang, "Recarregar", "Reload", "Recargar"),
    notNow: tri(lang, "Agora não", "Not now", "Ahora no"),
  };
}
