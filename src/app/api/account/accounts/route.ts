import {
  deviceAccountsAnswer,
  deviceAccountsRoute,
  readDeviceAccounts,
} from "@/server/auth/device-accounts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The accounts signed in to this browser, for "Mudar de conta": avatar, name
 * and handle, which one is active, which are suspended and which ask for
 * their code on the way in. Answers with no active account too (a code still
 * owed, "Continuar como @a"). Reading it also writes the active account's
 * device cookie again and expires the dead ones.
 */
export async function GET(request: Request) {
  return deviceAccountsRoute(request, async () => {
    const { answer, cookies } = await readDeviceAccounts(request.headers);
    return deviceAccountsAnswer(answer, cookies);
  });
}
