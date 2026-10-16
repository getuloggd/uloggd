import { Children, type ComponentType, type ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/shared/utils/utils";

/**
 * One settings card, the same in every tab.
 *
 * Settings had two card styles side by side. Privacy, Conexões and Segurança
 * drew a regular-weight title over a grey icon square, with the switch tucked
 * under the icon; Preferências and Importar drew a bold title over a tinted
 * square, a divider under the header, and the controls in rows below it with
 * their switch on the right. The second is the one that reads as a settings
 * screen, so it is the one here: the header says what the card is about, the
 * body holds the controls, and a switch always sits at the end of the row it
 * changes.
 *
 * The icon square repeats IconTile's classes (components/shared/page-sections)
 * rather than using it, because the Twitch and Steam marks come from
 * react-icons and IconTile only takes a Lucide icon.
 */
export function SettingsCard({
  id,
  icon: Icon,
  title,
  description,
  children,
  className,
  bodyClassName,
}: {
  /** The heading's id, which names the section and any group inside it. */
  id: string;
  icon: ComponentType<{ size?: number }>;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  // Whether anything in the body would draw. A card whose controls are all
  // conditional passes `[false, false]` when none apply (the install card in
  // a browser that cannot install), and that array is truthy: the card drew
  // a divider over an empty padded strip. `Children.toArray` drops the empty
  // nodes (null, undefined, booleans), so only something real opens a body.
  const hasBody = Children.toArray(children).length > 0;
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "min-w-0 overflow-hidden rounded-12 border border-edge bg-panel",
        className,
      )}
    >
      <header
        className={cn(
          "grid grid-cols-[40px_minmax(0,1fr)] items-start gap-3 p-4 sm:p-5",
          hasBody && "border-b border-line",
        )}
      >
        <span
          className="grid size-10 flex-none place-items-center rounded-10 border border-brand/25 bg-brand-wash text-brand-bright"
          aria-hidden
        >
          <Icon size={18} />
        </span>
        <div className="min-w-0">
          <h2
            id={id}
            className="m-0 text-18 font-[630] tracking-[-0.03em] text-pretty text-fg"
          >
            {title}
          </h2>
          {description && (
            <p className="mt-1.5 mb-0 max-w-[640px] text-11 leading-[1.55] text-pretty text-muted">
              {description}
            </p>
          )}
        </div>
      </header>
      {hasBody && (
        <div className={cn("grid min-w-0 gap-3 p-4 sm:p-5", bodyClassName)}>
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * A row inside a card that ends in a switch: what it is on the left, the
 * switch on the right, at the height of a touch target.
 */
export function SettingsSwitchRow({
  title,
  detail,
  control,
  busy,
  icon: Icon,
}: {
  title: ReactNode;
  detail?: ReactNode;
  control: ReactNode;
  busy?: ReactNode;
  icon?: ComponentType<{ size?: number }>;
}) {
  return (
    <div className={settingsRowClass}>
      {Icon && (
        <span
          className="grid size-9 flex-none place-items-center rounded-8 bg-quiet-hover text-dim"
          aria-hidden
        >
          <Icon size={17} />
        </span>
      )}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <strong className="text-12 font-[620] text-fg">{title}</strong>
        {detail && (
          <small className="text-11 leading-[1.45] text-muted">{detail}</small>
        )}
      </span>
      <span className="flex flex-none items-center gap-2">
        {busy}
        {control}
      </span>
    </div>
  );
}

/** A row on the card's inset surface: a choice, a person, a category. */
export const settingsRowClass =
  "flex min-h-14 min-w-0 items-center justify-between gap-3 rounded-9 border border-edge bg-raised px-3.5 py-2.5";

const buttonBase =
  "inline-flex min-h-10 flex-none items-center justify-center gap-1.5 rounded-8 border px-3.5 text-11 font-semibold whitespace-nowrap no-underline transition-[background-color,border-color,color] duration-(--motion-quick) disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/**
 * An administrative action: the same neutral button as "Salvar perfil".
 * Solid accent is kept for the few actions that are the point of a row.
 */
export const settingsButtonClass = cn(
  buttonBase,
  "border-control bg-raised text-fg hover:not-disabled:border-brand hover:not-disabled:bg-hover hover:text-fg",
);

/** The quieter partner of a pair: Cancelar beside Confirmar. */
export const settingsQuietButtonClass = cn(
  buttonBase,
  "border-control bg-transparent text-dim hover:not-disabled:bg-hover hover:not-disabled:text-fg",
);

/** The one action in a row that takes something away for good. */
export const settingsDangerButtonClass = cn(
  buttonBase,
  "border-danger/40 bg-danger/10 text-danger hover:not-disabled:border-danger hover:not-disabled:bg-danger/15 hover:text-danger",
);

/** The action a row exists for, when there is one: Aceitar a request. */
export const settingsPrimaryButtonClass = cn(
  buttonBase,
  "border-brand bg-brand text-white hover:not-disabled:bg-brand-bright hover:text-white",
);

/** A failure, drawn inside the card whose control produced it. */
export const settingsErrorClass =
  "m-0 flex items-start gap-2 text-11 leading-normal text-danger";

/** A quiet result line: what just happened, in the card that did it. */
export const settingsResultClass =
  "m-0 flex items-start gap-2 text-11 leading-normal text-success";

/**
 * The result line of a card, announced once.
 *
 * One element, always in the page: a screen reader hears the sentence when it
 * arrives (a live region that appears together with its text is often
 * missed), and while there is nothing to say it is out of the flow and takes
 * no room in the card's grid. The cards used to pair a hidden live region
 * with a visible copy of the same line, so a reader browsing the card heard
 * every result twice.
 */
export function SettingsResult({ children }: { children?: ReactNode }) {
  const shown = Children.toArray(children).length > 0;
  return (
    <p role="status" className={shown ? settingsResultClass : "sr-only"}>
      {shown && (
        <>
          <Check size={14} aria-hidden className="mt-px flex-none" />
          {children}
        </>
      )}
    </p>
  );
}

/**
 * The box drawn inside a radio item. Inside rather than on the item: the
 * shared radio's own rule (`.ui-radio-item`, still an unlayered stylesheet)
 * resets border, background and font, and an unlayered rule beats every
 * utility. The item carries `group`, so this reads its checked state.
 */
export const settingsChoiceClass =
  "flex min-h-11 w-full min-w-0 items-center justify-between gap-3 rounded-9 border border-edge bg-inset px-3.5 py-2.5 text-left text-12 font-[580] text-dim transition-[background-color,border-color,color] duration-(--motion-quick) group-hover:border-line-strong group-hover:text-fg group-data-checked:border-brand/45 group-data-checked:bg-brand-wash group-data-checked:text-fg";

/** Classes for the radio item itself, which only lays out its box. */
export const settingsChoiceItemClass = "group block min-w-0 rounded-9";

/**
 * The round mark of a single choice. Its empty ring uses the muted text
 * colour, which is visible on the inset surface in every theme; the control
 * border it used before was nearly the colour of the row behind it.
 */
export function ChoiceDot() {
  return (
    <span
      aria-hidden
      className="grid size-4.5 flex-none place-items-center rounded-full border-[1.5px] border-muted transition-colors duration-(--motion-quick) group-data-checked:border-brand-bright"
    >
      <span className="size-2 scale-50 rounded-full bg-brand-bright opacity-0 transition-[opacity,scale] duration-(--motion-quick) group-data-checked:scale-100 group-data-checked:opacity-100" />
    </span>
  );
}
