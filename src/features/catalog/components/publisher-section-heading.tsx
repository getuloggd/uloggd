import type { ReactNode } from "react";
import {
  sectionLinkClass,
  sectionRowClass,
  sectionTitleClass,
} from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";

/**
 * "Ver todos" at the end of a section's row. The target is a control's
 * height (32px, 40px under a finger) and reaches past the row above and
 * below it, so the row is as tall as its words with or without it.
 */
export const publisherSeeAllClass = cn(sectionLinkClass, "-my-2");

/**
 * The head of a section on a company's page, titled the way every page's
 * sections are (`sectionTitleClass` in a `sectionRowClass` row): the title,
 * the line under it saying what the section holds, and the way into the rest
 * at the row's end. The page and its placeholders draw the same one.
 */
export function PublisherSectionHeading({
  id,
  title,
  lead,
  children,
}: {
  /** The title's id, for a section or a figure it names. */
  id?: string;
  title: ReactNode;
  lead?: ReactNode;
  /** The row's end: the link to the whole list, when there is more. */
  children?: ReactNode;
}) {
  return (
    <header className={cn(sectionRowClass, "mb-3")}>
      <div className="min-w-0">
        <h2 id={id} className={sectionTitleClass}>
          {title}
        </h2>
        {lead && (
          <p className="m-0 mt-1 text-11 text-pretty text-muted">{lead}</p>
        )}
      </div>
      {children}
    </header>
  );
}
