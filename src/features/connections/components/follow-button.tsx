"use client";

import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  Clock3,
  LoaderCircle,
  TriangleAlert,
  UserCheck,
  UserPlus,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

type FollowState = { following: boolean; requested: boolean };

export function FollowButton({
  viewerId,
  profileId,
  username,
  initial,
  initialRequested = false,
  mutualRecent = false,
  profileName,
  lang,
}: {
  viewerId: string | null;
  profileId: string;
  username: string;
  initial: boolean;
  /** A pending request on a private account. */
  initialRequested?: boolean;
  mutualRecent?: boolean;
  profileName?: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const [following, setFollowing] = useState(initial);
  const [requested, setRequested] = useState(initialRequested);
  const [pending, setPending] = useState<"follow" | "unfollow" | null>(null);
  const [error, setError] = useState(false);
  const [warningOpen, setWarningOpen] = useState(false);
  const signature = `${profileId}:${initial}:${initialRequested}`;
  const [previousSignature, setPreviousSignature] = useState(signature);

  // This component survives client-side navigation between profiles. Keep the
  // local optimistic state, but reset it when the server hands us a different
  // person or a refreshed relationship for the current one.
  if (signature !== previousSignature) {
    setPreviousSignature(signature);
    setFollowing(initial);
    setRequested(initialRequested);
    setPending(null);
    setError(false);
    setWarningOpen(false);
  }

  if (!viewerId || viewerId === profileId) return null;
  // Optimistic: the button flips immediately and reverts if the write fails.
  // The database decides between following outright and queueing a request,
  // because only it knows whether the account is private.
  async function follow() {
    if (pending) return;
    setPending("follow");
    setError(false);
    try {
      const { data } = await api.put<{ data: FollowState }>(
        `/social/following/${username}`,
      );
      if (data.requested) setRequested(true);
      else {
        setFollowing(true);
        router.refresh();
      }
    } catch {
      setError(true);
    }
    setPending(null);
  }

  async function cancelRequest() {
    if (pending) return;
    setPending("follow");
    setError(false);
    try {
      await api.delete(`/social/following/${username}`);
      setRequested(false);
    } catch {
      setError(true);
    }
    setPending(null);
  }

  async function unfollow() {
    if (pending) return;
    setPending("unfollow");
    setError(false);
    setFollowing(false);
    try {
      await api.delete(`/social/following/${username}`);
      setWarningOpen(false);
      router.refresh();
    } catch {
      setFollowing(true);
      setError(true);
    }
    setPending(null);
  }

  function toggle() {
    if (!following) {
      void follow();
      return;
    }
    if (mutualRecent) setWarningOpen(true);
    else void unfollow();
  }
  return (
    <div className="profile-follow-control">
      <button
        type="button"
        data-following={following || undefined}
        data-context-action="follow"
        data-requested={(!following && requested) || undefined}
        onClick={requested && !following ? cancelRequest : toggle}
        disabled={Boolean(pending)}
      >
        {pending ? (
          <LoaderCircle className="spin" size={15} aria-hidden />
        ) : following ? (
          <UserCheck size={15} />
        ) : requested ? (
          <Clock3 size={15} />
        ) : (
          <UserPlus size={15} />
        )}
        {following ? t.following : requested ? t.requested : t.follow}
      </button>
      {error && <span role="alert">{t.tryAgain}</span>}
      {/* On the site's dialog skin, the way the other "this will be lost"
          questions are (UnsavedChangesGuard, the library's ConfirmDialog),
          with the safe answer first. */}
      <Dialog.Root open={warningOpen} onOpenChange={setWarningOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "sm", tone: "danger" })}
          >
            <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
              <TriangleAlert size={20} />
            </span>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Desfazer conexão recente?",
                  "Undo recent connection?",
                  "¿Deshacer conexión reciente?",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  `Você e ${profileName ?? "esta pessoa"} começaram a se seguir recentemente. Ao deixar de seguir, ela também deixará de seguir você.`,
                  `You and ${profileName ?? "this person"} followed each other recently. If you unfollow, they will also stop following you.`,
                  `Tú y ${profileName ?? "esta persona"} empezaron a seguirse hace poco. Si dejas de seguir, también dejará de seguirte.`,
                )}
              </Dialog.Description>
            </div>
            <footer className={dialogFooterClass}>
              <Dialog.Close
                className={dialogActionClass()}
                disabled={Boolean(pending)}
                data-ui
              >
                {tri(
                  lang,
                  "Manter conexão",
                  "Keep connection",
                  "Mantener conexión",
                )}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({ tone: "danger" })}
                disabled={Boolean(pending)}
                aria-busy={pending === "unfollow" || undefined}
                onClick={() => void unfollow()}
                data-ui
              >
                {pending === "unfollow" && (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                )}
                {pending === "unfollow"
                  ? tri(
                      lang,
                      "Deixando de seguir…",
                      "Unfollowing…",
                      "Dejando de seguir…",
                    )
                  : tri(
                      lang,
                      "Deixar de seguir",
                      "Unfollow",
                      "Dejar de seguir",
                    )}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
