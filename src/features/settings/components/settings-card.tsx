import { Children, type ComponentType, type ReactNode } from "react";
import { Check } from "lucide-react";
import { emptyStateClass } from "@/components/shared/empty-state";
import { IconTile, type TileIcon } from "@/components/shared/page-sections";
import { buttonClass } from "@/components/ui/button";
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
 * changes. The icon square is the site's IconTile, which takes the Twitch and
 * Steam marks as well as a Lucide icon.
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
  icon: TileIcon;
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
        <IconTile icon={Icon} />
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

/**
 * A list in a card with nothing in it ("Você não bloqueou nenhuma conta",
 * "Nenhuma conta da Twitch conectada"): the site's empty state inside a
 * card (`EmptyState`'s inline shape), its line and at most one way forward,
 * stacked in the middle. Settings drew three of its own, a raised row with
 * a button, an inset band with a lock and one without.
 */
export const settingsEmptyClass = emptyStateClass({ variant: "inline" });

/** A row on the card's inset surface: a choice, a person, a category. */
export const settingsRowClass =
  "flex min-h-14 min-w-0 items-center justify-between gap-3 rounded-9 border border-edge bg-raised px-3.5 py-2.5";

/**
 * An administrative action: the same neutral button as "Salvar perfil".
 * Solid accent is kept for the few actions that are the point of a row.
 * A card's buttons are the site's (`buttonClass`) at its middle size, 40px.
 */
export const settingsButtonClass = buttonClass({ tone: "neutral" });

/** The quieter partner of a pair: Cancelar beside Confirmar. */
export const settingsQuietButtonClass = buttonClass({ tone: "quiet" });

/** The one action in a row that takes something away for good. */
export const settingsDangerButtonClass = buttonClass({ tone: "danger" });

/** The action a row exists for, when there is one: Aceitar a request. */
export const settingsPrimaryButtonClass = buttonClass({ tone: "primary" });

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
 * The box drawn inside a radio item. Inside rather than on the item, so one
 * item class serves every choice in Settings while each draws its own box
 * (this row, the appearance tab's cards). The item carries `group`, so this
 * reads its checked state; its rounded corners keep the focus ring on the
 * box's shape. It is filled as a field is (`--field-fill`), so in light it
 * is white, where the grey well read as a disabled control; its edge
 * (`--choice-border`) is the quiet card edge in the dark themes and the
 * field's outline in light, where a white box on a white card has nothing
 * else to show it. The chosen box's edge (`--choice-border-checked`) is the
 * strongest in the row in every theme: in light the accent at 45% was
 * fainter than that outline, so it is the bright step there.
 */
export const settingsChoiceClass =
  "flex min-h-11 w-full min-w-0 items-center justify-between gap-3 rounded-9 border border-(--choice-border) bg-(--field-fill) px-3.5 py-2.5 text-left text-12 font-[580] text-dim transition-[background-color,border-color,color] duration-(--motion-quick) group-hover:border-(--choice-border-hover) group-hover:text-fg group-data-checked:border-(--choice-border-checked) group-data-checked:bg-brand-wash group-data-checked:text-fg";

/** Classes for the radio item itself, which only lays out its box. */
export const settingsChoiceItemClass = "group block min-w-0 rounded-9";

/**
 * The grid of a group of choice rows (Privacidade's scopes), inside an
 * `@container`, and its placeholder's (`settings-skeleton.tsx`). Two options
 * sit side by side from 621px. Three share one row once each box has room
 * for the longest label beside its mark ("Somente seguidores", about
 * 180px), and are one per row before that: filling the row with as many
 * 200px boxes as fit left "Somente você" or "Ninguém" alone under the other
 * two at 768px.
 */
export function settingsChoiceGridClass(options: number) {
  return cn(
    "grid gap-2",
    options > 2 ? "@min-[560px]:grid-cols-3" : "sm:grid-cols-2",
  );
}

/**
 * The round mark of a single choice. Its empty ring uses the muted text
 * colour, which is visible on the field fill in every theme; the control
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
