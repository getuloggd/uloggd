"use client";

import * as Select from "@/components/ui/select";
import { VISIBILITY_MARKS } from "@/components/shared/card-caption";
import { selectTriggerClass } from "@/components/ui/field";
import {
  VISIBILITIES,
  visibilityLabel,
  type Visibility,
} from "@/features/privacy/visibility";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The marks are the cards' (`card-caption.tsx`), whose module a server page
 * can read; the controls that draw one beside this select read them here.
 */
export { VISIBILITY_MARKS };

/**
 * Who can see this: the one control for the one question.
 *
 * It lived inside the review composer, a twelve-hundred-line form, and five
 * other screens imported it from there; the screenshot composer gave up and
 * built its own out of the same Radix parts, with different icons and
 * differently spelled labels. It belongs here, next to the other controls.
 */
export function VisibilitySelect({
  value,
  onChange,
  lang,
  name = "visibility",
  label = uiText(lang).visibility,
  className,
}: {
  value: Visibility;
  onChange?: (value: Visibility) => void;
  lang: UiLang;
  /** The field name, for the composers that post a plain form. */
  name?: string;
  label?: string;
  /** The row's own size for the trigger, when it is not a form's field. */
  className?: string;
}) {
  return (
    <Select.Root
      name={name}
      value={value}
      onValueChange={(next) => onChange?.(next as Visibility)}
    >
      <Select.Trigger
        className={selectTriggerClass({
          className: cn(
            "editor-select-trigger w-full justify-between",
            className,
          ),
        })}
        aria-label={label}
        data-ui
      >
        <Select.ValueIcon />
        <Select.Value />
        <Select.Icon />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content>
          <Select.Viewport>
            {VISIBILITIES.map((option) => {
              const Mark = VISIBILITY_MARKS[option];
              return (
                <Select.Option
                  key={option}
                  value={option}
                  label={visibilityLabel(option, lang)}
                  icon={<Mark size={14} aria-hidden />}
                />
              );
            })}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
