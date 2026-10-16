"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import {
  ChevronDown,
  CopyPlus,
  FlaskConical,
  LoaderCircle,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Undo2,
} from "lucide-react";
import { RelativeTime } from "@/components/shared/relative-time";
import { statusPillClass } from "@/components/ui/status-pill";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import {
  releaseDraftInputSchema,
  type ArcadeOwnerView,
  type CheckResponse,
  type MakeLiveResponse,
  type Release,
  type ReleaseDraftInput,
  type ReleaseResponse,
  type SubmitReleaseResponse,
} from "@/features/arcade/contracts";
import {
  arcadePortalHref,
  arcadeTestHref,
} from "@/features/arcade/arcade-links";
import { ArcadePlayAnchor } from "@/features/arcade/components/common/play-anchor";
import {
  formError,
  portalCard,
  portalDanger,
  portalPrimary,
  portalSecondary,
} from "@/features/developers/components/portal/portal-ui";
import { api } from "@/shared/api/api-client";
import { useStill } from "@/shared/hooks/use-still";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  asciiUrl,
  releaseStatusLabel,
  revisionStatusTone,
  reviewReasonLabel,
} from "../moderation/arcade-labels";
import { arcadeGuideHref } from "@/features/docs/docs-links";
import { CheckDetails } from "../moderation/check-result";
import { ReleaseFacts } from "../moderation/release-facts";
import {
  arcadePath,
  portalFailure,
  useArcadePortal,
  type PortalFailure,
} from "./arcade-portal-data";
import {
  appCanGoLive,
  fieldsRefusedMessage,
  listingSource,
  releaseCheckable,
  releaseFieldShown,
} from "./portal-rules";
import {
  ReleaseForm,
  blankRelease,
  releaseBody,
  releaseFields,
  type ReleaseFieldRefusal,
} from "./release-form";
import { ArcadeSignInAgain } from "./sign-in-again";
import { ArcadeTermsAgain } from "./terms-dialog";

/** The paths the schema refuses, plus the one rule it cannot see alone. */
function refusedPaths(fields: ReleaseDraftInput) {
  const body = releaseBody(fields);
  const parsed = releaseDraftInputSchema.safeParse(body);
  const paths = new Set<string>();
  if (!parsed.success)
    for (const issue of parsed.error.issues) paths.add(issue.path.join("."));
  if (body.scopes.includes("identify") && !body.data_events_url)
    paths.add("data_events_url");
  return paths;
}

function invalidMessage(lang: UiLang): PortalFailure {
  return {
    reason: "fields_invalid",
    need: null,
    message: fieldsRefusedMessage(lang),
  };
}

/**
 * A refusal about one of the form's inputs, as the form shows it: the input
 * marked, and the refusal's own words under it unless they are the general
 * "some fields are not right" (the form words each field itself). Null when
 * the refusal is not about an input here.
 */
function fieldRefusal(failed: PortalFailure): {
  invalid: ReadonlySet<string>;
  refusal: ReleaseFieldRefusal | null;
} | null {
  const field =
    failed.field ??
    (failed.reason === "data_events_url_required" ? "data_events_url" : null);
  if (!field || !releaseFieldShown(field)) return null;
  return {
    invalid: new Set([field]),
    refusal:
      failed.reason === "fields_invalid"
        ? null
        : { field, message: failed.message },
  };
}

/**
 * The releases: what a moderator reviews, each one an entry URL with what
 * it may do and learn. A draft is edited, checked ("Verificar URL"),
 * tested and sent for review; a submitted one never changes and can be
 * withdrawn; an approved one is made live, and the one before it is the only
 * rollback. Anything older, or approved too long ago, goes back through
 * review as a new release with the same fields.
 */
export function ArcadeReleases({
  lang,
  app,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
}) {
  const { appId, storeRelease } = useArcadePortal();
  const releases = useMemo(
    () => [...app.releases].sort((a, b) => b.number - a.number),
    [app.releases],
  );
  const [open, setOpen] = useState<string | null>(
    () =>
      releases.find((one) => one.status === "draft")?.id ??
      app.live_release_id ??
      releases[0]?.id ??
      null,
  );
  const [creating, setCreating] = useState<ReleaseDraftInput | null>(null);
  const [failure, setFailure] = useState<PortalFailure | null>(null);
  const [saving, setSaving] = useState(false);
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<ReleaseFieldRefusal | null>(null);
  const [focusRefused, setFocusRefused] = useState(0);
  // A copied release lands in the form at the top of the list, which on a
  // phone is below the portal's navigation: it is brought into view and its
  // first field focused, so the copy is seen and heard.
  const [copied, setCopied] = useState(0);
  const newForm = useRef<HTMLFormElement>(null);
  const still = useStill();
  const removed = app.status === "removed";

  useEffect(() => {
    if (!copied) return;
    const form = newForm.current;
    form?.scrollIntoView({
      block: "start",
      behavior: still ? "instant" : "smooth",
    });
    form?.querySelector<HTMLElement>("input")?.focus({ preventScroll: true });
    // Only a new copy moves the page, not a change of the motion setting.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copied]);

  async function create(fields: ReleaseDraftInput) {
    const paths = refusedPaths(fields);
    setInvalid(paths);
    setRefusal(null);
    if (paths.size) {
      setFocusRefused((count) => count + 1);
      return setFailure(invalidMessage(lang));
    }
    setSaving(true);
    setFailure(null);
    try {
      const { data } = await api.post<ReleaseResponse>(
        arcadePath(appId, "/releases"),
        releaseBody(fields),
      );
      storeRelease(data.release);
      setCreating(null);
      setInvalid(new Set());
      setOpen(data.release.id);
    } catch (error) {
      const failed = portalFailure(error, lang);
      const marked = fieldRefusal(failed);
      setFailure(marked ? invalidMessage(lang) : failed);
      if (marked) {
        setInvalid(marked.invalid);
        setRefusal(marked.refusal);
        setFocusRefused((count) => count + 1);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {!removed && !creating && (
        <button
          type="button"
          className={cn(portalPrimary, "self-start")}
          data-ui
          onClick={() => {
            setCreating(blankRelease());
            setInvalid(new Set());
            setRefusal(null);
            setFailure(null);
          }}
        >
          <Plus size={16} aria-hidden />
          {tri(lang, "Novo lançamento", "New release", "Nuevo lanzamiento")}
        </button>
      )}

      {creating && (
        <form
          ref={newForm}
          className={cn(
            portalCard,
            "flex scroll-mt-20 flex-col gap-5 p-5 sm:p-6",
          )}
          aria-labelledby="arcade-new-release"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void create(creating);
          }}
        >
          <UnsavedChangesGuard dirty lang={lang} />
          <div className="flex flex-col gap-1.5">
            <h2
              id="arcade-new-release"
              className="text-17 font-semibold text-fg"
            >
              {tri(lang, "Novo lançamento", "New release", "Nuevo lanzamiento")}
            </h2>
            <p className="text-13 leading-relaxed text-dim">
              {tri(
                lang,
                "Começa como rascunho. O lançamento ao vivo continua no ar até outro ser aprovado e tornado ao vivo.",
                "It starts as a draft. The live release stays up until another is approved and made live.",
                "Empieza como borrador. El lanzamiento publicado sigue hasta que otro se apruebe y se publique.",
              )}
            </p>
          </div>
          <ReleaseForm
            lang={lang}
            fields={creating}
            onChange={setCreating}
            invalid={invalid}
            refusal={refusal}
            focusRefused={focusRefused}
          />
          {failure && (
            <p className={formError} role="alert">
              {failure.message}
            </p>
          )}
          {failure?.need && (
            <ArcadeSignInAgain lang={lang} need={failure.need} />
          )}
          <div className="flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={portalSecondary}
              data-ui
              onClick={() => {
                setCreating(null);
                setFailure(null);
              }}
            >
              {uiText(lang).cancel}
            </button>
            <button
              type="submit"
              className={portalPrimary}
              disabled={saving}
              data-ui
            >
              {saving ? (
                <LoaderCircle className="spin" size={16} />
              ) : (
                <Save size={15} aria-hidden />
              )}
              {tri(lang, "Criar rascunho", "Create draft", "Crear borrador")}
            </button>
          </div>
        </form>
      )}

      {releases.length === 0 && !creating ? (
        <p className="rounded-12 border border-dashed border-line-strong px-4 py-8 text-center text-13 text-muted">
          {tri(
            lang,
            "Nenhum lançamento ainda. Comece por um rascunho com a URL do jogo.",
            "No releases yet. Start with a draft holding the game's URL.",
            "Aún no hay lanzamientos. Empieza con un borrador con la URL del juego.",
          )}
        </p>
      ) : (
        <ul
          className={cn(portalCard, "m-0 list-none divide-y divide-line p-0")}
        >
          {releases.map((release) => (
            <ReleaseItem
              key={release.id}
              lang={lang}
              app={app}
              release={release}
              open={open === release.id}
              onToggle={() => setOpen(open === release.id ? null : release.id)}
              onCopy={(fields) => {
                setCreating(fields);
                setInvalid(new Set());
                setRefusal(null);
                setFailure(null);
                setCopied((count) => count + 1);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function ReleaseItem({
  lang,
  app,
  release,
  open,
  onToggle,
  onCopy,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
  release: Release;
  open: boolean;
  onToggle: () => void;
  onCopy: (fields: ReleaseDraftInput) => void;
}) {
  const panel = `release-${release.id}`;
  return (
    <li
      className="min-w-0"
      data-release={release.number}
      data-release-status={release.status}
    >
      <button
        type="button"
        className="grid w-full min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 text-left transition-colors duration-(--motion-quick) hover:bg-quiet-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright sm:px-5"
        aria-expanded={open}
        aria-controls={panel}
        data-ui
        onClick={onToggle}
      >
        <span className="grid min-w-0 gap-1">
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-14 font-semibold text-fg">
              {tri(
                lang,
                `Lançamento ${release.number}`,
                `Release ${release.number}`,
                `Lanzamiento ${release.number}`,
              )}
            </span>
            <span
              className={statusPillClass({
                tone: revisionStatusTone(release.status),
              })}
            >
              {releaseStatusLabel(release.status, lang)}
            </span>
            {release.live && (
              <span className={statusPillClass({ tone: "success" })}>
                {tri(lang, "No ar", "Live", "En vivo")}
              </span>
            )}
            {release.previous_live && (
              <span className={statusPillClass()}>{uiText(lang).previous}</span>
            )}
          </span>
          <span className="truncate font-mono text-12 text-muted">
            {asciiUrl(release.entry_url)}
          </span>
        </span>
        <ChevronDown
          size={16}
          className={cn(
            "flex-none text-muted transition-transform duration-(--motion-quick) motion-reduce:transition-none",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>
      {open && (
        <div
          id={panel}
          className="flex min-w-0 flex-col gap-5 border-t border-line p-4 sm:p-5"
        >
          <ReleaseBody
            lang={lang}
            app={app}
            release={release}
            onCopy={onCopy}
          />
        </div>
      )}
    </li>
  );
}

function Actions({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-wrap gap-2">{children}</div>;
}

function ReleaseBody({
  lang,
  app,
  release,
  onCopy,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
  release: Release;
  onCopy: (fields: ReleaseDraftInput) => void;
}) {
  const { appId, storeRelease, storeApp, storeCheck, refresh } =
    useArcadePortal();
  const draft = release.status === "draft";
  const [fields, setFields] = useState(() => releaseFields(release));
  const [saved, setSaved] = useState(() =>
    JSON.stringify(releaseBody(releaseFields(release))),
  );
  const [invalid, setInvalid] = useState<ReadonlySet<string>>(new Set());
  const [refusal, setRefusal] = useState<ReleaseFieldRefusal | null>(null);
  const [focusRefused, setFocusRefused] = useState(0);
  const [pending, setPending] = useState<string | null>(null);
  const [failure, setFailure] = useState<PortalFailure | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const dirty = draft && JSON.stringify(releaseBody(fields)) !== saved;
  const removed = app.status === "removed";
  const suspended = app.status === "suspended";
  // While moderation holds the game nothing goes live (`arcade_can_make_live`),
  // and nothing can be tested: a test launch of a suspended or blocked game
  // is refused (`arcade_playable`), whatever the release's own check says.
  const goesLive = appCanGoLive(app.status);
  const testable = goesLive && app.notice?.kind !== "flagged";
  const held = !removed && !testable;
  // The player's bar and consent name the game and who answers for it from
  // the newest saved store page, so a test launch without one is refused
  // (`listing_not_found`); Testar waits for it here instead.
  const hasListing = Boolean(listingSource(app));
  const listingHint = useId();
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const path = (rest = "") =>
    arcadePath(appId, `/releases/${release.id}${rest}`);

  /** Saves pending edits first, so a check or a submission is of what is on screen. */
  async function saveFirst() {
    if (!dirty) return true;
    const paths = refusedPaths(fields);
    setInvalid(paths);
    setRefusal(null);
    if (paths.size) {
      setFailure(invalidMessage(lang));
      setFocusRefused((count) => count + 1);
      return false;
    }
    const { data } = await api.put<ReleaseResponse>(
      path(),
      releaseBody(fields),
    );
    storeRelease(data.release);
    setSaved(JSON.stringify(releaseBody(fields)));
    setInvalid(new Set());
    return true;
  }

  async function run(name: string, work: () => Promise<void>) {
    if (pending) return;
    setPending(name);
    setFailure(null);
    setNotice(null);
    try {
      await work();
    } catch (error) {
      const failed = portalFailure(error, lang);
      // Only a draft draws its fields. A release past it (one made live,
      // refused for its address or its domain) shows its facts instead, so
      // the refusal's own words stand rather than "some fields are not
      // right" about inputs that are not on screen.
      const marked = draft && !removed ? fieldRefusal(failed) : null;
      setFailure(marked ? invalidMessage(lang) : failed);
      if (marked) {
        setInvalid(marked.invalid);
        setRefusal(marked.refusal);
        setFocusRefused((count) => count + 1);
      }
      // Only the check is put on screen: `release` is this render's copy,
      // older than what a save just before the refusal stored. The read
      // after it brings whether the release can still be tested.
      if (failed.check) {
        storeCheck(release.id, failed.check);
        void refresh();
      }
    } finally {
      setPending(null);
    }
  }

  const save = () =>
    run("save", async () => {
      if (await saveFirst())
        setNotice(t("Rascunho salvo.", "Draft saved.", "Borrador guardado."));
    });

  const check = () =>
    run("check", async () => {
      if (!(await saveFirst())) return;
      const { data } = await api.post<CheckResponse>(path("/check"));
      // The check answers only itself; whether it made the release
      // testable (Testar) is the release's, so the state is read again.
      storeCheck(release.id, data.check);
      await refresh();
    });

  const submit = () =>
    run("submit", async () => {
      if (!(await saveFirst())) return;
      const { data } = await api.post<SubmitReleaseResponse>(path("/submit"));
      storeRelease({ ...data.release, last_check: data.check });
      setNotice(
        t(
          "Enviado para revisão. Você recebe uma notificação com a decisão.",
          "Submitted for review. You get a notification with the decision.",
          "Enviado a revisión. Recibes una notificación con la decisión.",
        ),
      );
    });

  const withdraw = () =>
    run("withdraw", async () => {
      const { data } = await api.post<ReleaseResponse>(path("/withdraw"));
      storeRelease(data.release);
    });

  const makeLive = () =>
    run("live", async () => {
      const { data } = await api.post<MakeLiveResponse>(path("/live"));
      storeApp(data.app);
      setNotice(t("No ar.", "Live.", "Publicado."));
    });

  const tooFar =
    failure?.reason === "rollback_too_far" ||
    failure?.reason === "approval_too_old" ||
    failure?.reason === "provider_changed";
  const approvedNotLive = release.status === "approved" && !release.live;
  // Too old or too far back to go live directly; while moderation holds the
  // game, nothing goes live, and that is not the release's doing.
  const tooOld = approvedNotLive && goesLive && !release.can_make_live;
  const resubmittable =
    !removed &&
    (release.status === "rejected" ||
      release.status === "withdrawn" ||
      release.status === "revoked" ||
      tooOld ||
      tooFar);
  const checkable = releaseCheckable(release);

  const spin = (name: string, icon: ReactNode) =>
    pending === name ? <LoaderCircle className="spin" size={15} /> : icon;

  return (
    <>
      <UnsavedChangesGuard dirty={dirty && pending === null} lang={lang} />
      <p className="flex flex-wrap gap-x-3 gap-y-1 text-12 text-muted">
        <span>
          {t("Criado ", "Created ", "Creado ")}
          <RelativeTime value={release.created_at} lang={lang} />
        </span>
        {release.submitted_at && (
          <span>
            {t("enviado ", "submitted ", "enviado ")}
            <RelativeTime value={release.submitted_at} lang={lang} />
          </span>
        )}
        {release.approved_at && (
          <span>
            {t("aprovado ", "approved ", "aprobado ")}
            <RelativeTime value={release.approved_at} lang={lang} />
          </span>
        )}
      </p>

      {release.review && release.review.decision === "rejected" && (
        <section className="flex flex-col gap-2 rounded-12 border border-danger/30 bg-danger/6 p-4">
          <h3 className="text-14 font-semibold text-fg">
            {t(
              "Recusado na revisão",
              "Rejected in review",
              "Rechazado en la revisión",
            )}
          </h3>
          {release.review.reasons.length > 0 && (
            <ul className="m-0 list-disc pl-5 text-13 leading-relaxed text-dim">
              {release.review.reasons.map((reason) => (
                <li key={reason}>{reviewReasonLabel(reason, lang)}</li>
              ))}
            </ul>
          )}
          {release.review.note_to_developer && (
            <p className="text-13 leading-relaxed whitespace-pre-line text-fg [overflow-wrap:anywhere]">
              {release.review.note_to_developer}
            </p>
          )}
          <Link
            href={arcadeGuideHref(lang, "refusalReasons")}
            className="self-start text-13 font-semibold text-brand-bright no-underline hover:underline"
            data-ui
            data-arcade-guide="refusalReasons"
          >
            {t(
              "O que cada motivo quer dizer",
              "What each reason means",
              "Qué significa cada motivo",
            )}
          </Link>
        </section>
      )}

      {draft && !removed ? (
        <ReleaseForm
          lang={lang}
          fields={fields}
          onChange={setFields}
          invalid={invalid}
          refusal={refusal}
          focusRefused={focusRefused}
        />
      ) : (
        <ReleaseFacts release={release} lang={lang} />
      )}

      {release.last_check ? (
        <section
          className="flex flex-col gap-3 rounded-12 border border-line bg-inset p-4"
          aria-label={t(
            "Última verificação",
            "Last check",
            "Última verificación",
          )}
        >
          <h3 className="text-14 font-semibold text-fg">
            {t("Última verificação", "Last check", "Última verificación")}
          </h3>
          {/* What "Alterado desde a revisão" means for the developer: what
              may change on the same URL, and what needs a new release. */}
          {release.last_check.changed_since_approval && (
            <p
              className="text-13 leading-relaxed text-dim"
              data-arcade-changed-since-approval
            >
              {t(
                "A página de entrada mudou desde a verificação que aprovou este lançamento. Atualizações dentro do que foi revisado podem continuar na mesma URL; um terceiro novo, coleta de dados nova, login ou monetização pedem um lançamento novo.",
                "The entry page changed since the check that approved this release. Updates within what was reviewed can stay on the same URL; a new third party, new data collection, sign-in or monetization need a new release.",
                "La página de entrada cambió desde la verificación que aprobó este lanzamiento. Las actualizaciones dentro de lo revisado pueden seguir en la misma URL; un tercero nuevo, una nueva recolección de datos, inicio de sesión o monetización requieren un lanzamiento nuevo.",
              )}{" "}
              <Link
                href={arcadeGuideHref(lang, "whatMayChange")}
                className="font-semibold text-brand-bright no-underline hover:underline"
                data-ui
                data-arcade-guide="whatMayChange"
              >
                {t("O que pode mudar", "What can change", "Qué puede cambiar")}
              </Link>
            </p>
          )}
          <CheckDetails
            check={release.last_check}
            lang={lang}
            guides={{
              proof: arcadeGuideHref(lang, "proof"),
              redirect: arcadeGuideHref(lang, "redirect"),
              framing: arcadeGuideHref(lang, "framing"),
            }}
          />
        </section>
      ) : (
        checkable &&
        !removed && (
          <p className="text-13 leading-relaxed text-muted">
            {t(
              "Ainda sem verificação. Verificar URL confere a prova de controle, o redirecionamento e o enquadramento antes do envio.",
              "Not checked yet. Check URL checks the proof of control, redirects and framing before you submit.",
              "Aún sin verificación. Verificar URL comprueba la prueba de control, la redirección y el enmarcado antes del envío.",
            )}
          </p>
        )
      )}

      {failure && (
        <p className={formError} role="alert">
          {failure.message}
        </p>
      )}
      {failure?.need && <ArcadeSignInAgain lang={lang} need={failure.need} />}
      {failure?.reason === "terms_required" && (
        <ArcadeTermsAgain lang={lang} onAccepted={() => setFailure(null)} />
      )}
      {notice && (
        <p className="text-13 text-success" role="status">
          {notice}
        </p>
      )}

      {!removed && (
        <Actions>
          {draft && (
            <button
              type="button"
              className={portalSecondary}
              disabled={!dirty || Boolean(pending)}
              data-ui
              onClick={() => void save()}
            >
              {spin("save", <Save size={15} aria-hidden />)}
              {uiText(lang).save}
            </button>
          )}
          {/* Every release a check can run on, so one in review, approved
              or live can be checked again when its last check is over a day
              old, and tested again. */}
          {checkable && (
            <button
              type="button"
              className={portalSecondary}
              disabled={Boolean(pending)}
              data-ui
              data-arcade-check
              onClick={() => void check()}
            >
              {spin("check", <RefreshCw size={15} aria-hidden />)}
              {t("Verificar URL", "Check URL", "Verificar URL")}
            </button>
          )}
          {release.can_test &&
            testable &&
            (hasListing ? (
              // A full load of the test page: its policy is built for this
              // release's origin, which a client navigation would not carry.
              <ArcadePlayAnchor
                href={arcadeTestHref(lang, appId, release.id)}
                className={portalSecondary}
                data-arcade-test
              >
                <FlaskConical size={15} aria-hidden />
                {t("Testar", "Test", "Probar")}
              </ArcadePlayAnchor>
            ) : (
              <button
                type="button"
                className={portalSecondary}
                disabled
                aria-describedby={listingHint}
                data-ui
                data-arcade-test
              >
                <FlaskConical size={15} aria-hidden />
                {t("Testar", "Test", "Probar")}
              </button>
            ))}
          {draft && (
            <button
              type="button"
              className={portalPrimary}
              disabled={Boolean(pending)}
              data-ui
              data-arcade-submit
              onClick={() => void submit()}
            >
              {spin("submit", <Send size={15} aria-hidden />)}
              {t(
                "Enviar para revisão",
                "Submit for review",
                "Enviar a revisión",
              )}
            </button>
          )}
          {(release.status === "submitted" ||
            release.status === "in_review") && (
            <button
              type="button"
              className={portalDanger}
              disabled={Boolean(pending)}
              data-ui
              onClick={() => void withdraw()}
            >
              {spin("withdraw", <Undo2 size={15} aria-hidden />)}
              {t("Retirar", "Withdraw", "Retirar")}
            </button>
          )}
          {approvedNotLive && release.can_make_live && !tooFar && (
            <button
              type="button"
              className={portalPrimary}
              disabled={Boolean(pending)}
              data-ui
              data-arcade-live
              onClick={() => void makeLive()}
            >
              {release.previous_live
                ? spin("live", <RotateCcw size={15} aria-hidden />)
                : spin("live", <Radio size={15} aria-hidden />)}
              {release.previous_live
                ? t(
                    "Tornar ao vivo de novo",
                    "Make live again",
                    "Poner en vivo de nuevo",
                  )
                : t("Tornar ao vivo", "Make live", "Poner en vivo")}
            </button>
          )}
          {resubmittable && (
            <button
              type="button"
              className={portalSecondary}
              disabled={Boolean(pending)}
              data-ui
              onClick={() => onCopy(releaseFields(release))}
            >
              <CopyPlus size={15} aria-hidden />
              {t(
                "Reenviar como novo lançamento",
                "Resubmit as a new release",
                "Reenviar como nuevo lanzamiento",
              )}
            </button>
          )}
        </Actions>
      )}
      {checkable && testable && !release.can_test && (
        <p className="-mt-2 text-12 leading-relaxed text-muted">
          {t(
            "Testar fica disponível depois de uma verificação que passou nas últimas 24 horas.",
            "Test becomes available after a check that passed in the last 24 hours.",
            "Probar queda disponible después de una verificación aprobada en las últimas 24 horas.",
          )}
        </p>
      )}
      {!hasListing && testable && (release.can_test || checkable) && (
        <p
          id={listingHint}
          className="-mt-2 text-12 leading-relaxed text-muted"
          data-arcade-test-hint
        >
          {t("Salve a ", "Save the ", "Guarda la ")}
          <Link
            href={`${arcadePortalHref(lang, appId)}/listing`}
            className="font-semibold text-brand-bright no-underline hover:underline"
            data-ui
          >
            {t("página da loja", "store page", "página de la tienda")}
          </Link>
          {t(" antes de testar.", " before testing.", " antes de probar.")}
        </p>
      )}
      {tooOld && (
        <p className="-mt-2 text-12 leading-relaxed text-muted">
          {t(
            "Só o lançamento imediatamente anterior volta ao ar direto, com aprovação de até 90 dias. Este volta pela revisão, como novo lançamento.",
            "Only the release right before goes back live directly, with an approval up to 90 days old. This one goes back through review, as a new release.",
            "Solo el lanzamiento inmediatamente anterior vuelve a estar en vivo directamente, con una aprobación de hasta 90 días. Este vuelve por la revisión, como nuevo lanzamiento.",
          )}
        </p>
      )}
      {held && (approvedNotLive || checkable) && (
        <p
          className="-mt-2 text-12 leading-relaxed text-muted"
          data-arcade-held
        >
          {suspended
            ? t(
                "O jogo está suspenso pela moderação: nenhum lançamento vai ao ar nem pode ser testado até ele ser restaurado.",
                "Moderation suspended the game: no release goes live or can be tested until it is restored.",
                "Moderación suspendió el juego: ningún lanzamiento se pone en vivo ni se puede probar hasta que se restablezca.",
              )
            : t(
                "A moderação bloqueou o jogo: nenhum lançamento pode ser testado até o bloqueio ser retirado.",
                "Moderation blocked the game: no release can be tested until the block is cleared.",
                "Moderación bloqueó el juego: ningún lanzamiento se puede probar hasta que se quite el bloqueo.",
              )}
        </p>
      )}
    </>
  );
}
