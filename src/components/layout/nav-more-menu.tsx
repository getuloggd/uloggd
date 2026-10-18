"use client";

import { NAV_ROW, RAIL_LABEL } from "./sidebar-classes";

import { Ellipsis, LockKeyhole } from "lucide-react";
import { NAVIGATION_ICONS, NAVIGATION_ICON_FALLBACK } from "./navigation-icons";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { navigationPathIsActive } from "@/shared/navigation/navigation";

/**
 * Secondary destinations, folded away so the sidebar keeps a short primary
 * list. Icons live here rather than being passed in, because a server
 * component cannot hand a component reference to a client one.
 */

export type MoreItem = {
  key: string;
  label: string;
  href: string;
  requiresAuth?: boolean;
  /** Icon name from the shared map. Falls back to the key for older callers. */
  icon?: string;
  /**
   * The href is the onboarding page standing in for one the account does not
   * have yet, so the item is never the current page, even on that page.
   */
  opensOnboarding?: boolean;
};

/** Whether an item is the page being shown. */
export function navigationItemIsActive(pathname: string, item: MoreItem) {
  return !item.opensOnboarding && navigationPathIsActive(pathname, item.href);
}

// Destinations, so the size of the sidebar's rows rather than a menu's: the
// current one bold with its icon in the accent, a locked one dimmed with
// the lock at the end (still pointing, so its tooltip can say why).
const MENU_ROW =
  "min-h-10 gap-2.5 rounded-8 px-2.5 text-[0.78125rem] font-medium data-active:font-[640] data-active:text-fg data-active:[&>svg]:text-brand-bright data-disabled:pointer-events-auto! data-disabled:text-muted data-disabled:opacity-62";

export function NavMoreMenu({
  items,
  label,
  isAuthenticated,
  pending = false,
  requiresSignIn,
}: {
  items: MoreItem[];
  label: string;
  isAuthenticated: boolean;
  pending?: boolean;
  requiresSignIn: string;
}) {
  const pathname = usePathname();

  if (!items.length) return null;

  const holdsCurrent = items.some((item) =>
    navigationItemIsActive(pathname, item),
  );

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={NAV_ROW}
          data-active={holdsCurrent || undefined}
          aria-label={label}
          data-ui
        >
          <Ellipsis size={20} />
          <span className={RAIL_LABEL}>{label}</span>
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="isolate min-w-52.5"
          side="right"
          align="end"
          sideOffset={10}
          collisionPadding={12}
        >
          {items.map((item) => {
            const Icon =
              NAVIGATION_ICONS[item.icon ?? item.key] ??
              NAVIGATION_ICON_FALLBACK;
            const disabled =
              pending || (item.requiresAuth === true && !isAuthenticated);

            if (disabled) {
              return (
                <DropdownMenu.Item
                  key={item.key}
                  disabled
                  className={MENU_ROW}
                  aria-label={
                    pending ? item.label : `${item.label}: ${requiresSignIn}`
                  }
                >
                  <Icon size={17} />
                  <span>{item.label}</span>
                  {!pending && (
                    <LockKeyhole className="ml-auto text-muted" size={13} />
                  )}
                </DropdownMenu.Item>
              );
            }

            return (
              <DropdownMenu.Item key={item.key} asChild className={MENU_ROW}>
                <Link
                  href={item.href}
                  data-active={
                    navigationItemIsActive(pathname, item) || undefined
                  }
                >
                  <Icon size={17} />
                  {item.label}
                </Link>
              </DropdownMenu.Item>
            );
          })}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
