"use client";

import * as Dialog from "@/components/ui/dialog";
import { usePathname, useSearchParams } from "next/navigation";
import { shallowNavigate } from "@/components/shared/shallow-link";
import { useState } from "react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { SearchScope } from "@/features/search/components/search-scope-tabs";
import {
  ChoiceGroup,
  FilterDrawerContent,
  FiltersTrigger,
  SortSelect,
  type SortOption,
} from "./catalog-filter-controls";

/**
 * The order and the filters of every scope but games, with the same button,
 * menu and drawer the catalogue has, so moving between the tabs does not
 * change what "Filtros" looks like or where it opens.
 */
export function EntitySearchControls({
  lang,
  scope,
  sort,
  sortOptions,
  role = "any",
  status = "any",
  verified = false,
}: {
  lang: UiLang;
  scope: Exclude<SearchScope, "games">;
  sort: string;
  sortOptions: SortOption[];
  role?: string;
  status?: string;
  verified?: boolean;
}) {
  const pathname = usePathname();
  const current = useSearchParams();
  const [open, setOpen] = useState(false);
  const [draftRole, setDraftRole] = useState(role);
  const [draftStatus, setDraftStatus] = useState(status);
  const [draftVerified, setDraftVerified] = useState(verified);
  const hasFilters = scope === "people" || scope === "companies";
  const appliedCount =
    (verified ? 1 : 0) + (role !== "any" ? 1 : 0) + (status !== "any" ? 1 : 0);
  const draftCount =
    (draftVerified ? 1 : 0) +
    (draftRole !== "any" ? 1 : 0) +
    (draftStatus !== "any" ? 1 : 0);
  const dirty =
    draftVerified !== verified || draftRole !== role || draftStatus !== status;
  const t = uiText(lang);

  function navigate(changes: Record<string, string | null>) {
    const params = new URLSearchParams(current.toString());
    Object.entries(changes).forEach(([key, value]) => {
      if (value) params.set(key, value);
      else params.delete(key);
    });
    params.delete("page");
    // The results read the address and fetch for themselves; moving it is all
    // this has to do.
    shallowNavigate(`${pathname}?${params}`);
  }

  function applyFilters() {
    setOpen(false);
    navigate({
      verified: draftVerified ? "1" : null,
      role: draftRole === "any" ? null : draftRole,
      status: draftStatus === "any" ? null : draftStatus,
    });
  }

  // The heading over these results stacks up to 700px (catalog.css), so the
  // controls fill the row there and sit at its end past it.
  const controls = (
    <div className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 min-[701px]:flex min-[701px]:w-auto min-[701px]:flex-none">
      {hasFilters && <FiltersTrigger lang={lang} count={appliedCount} />}
      <SortSelect
        lang={lang}
        value={sort}
        options={sortOptions}
        onChange={(value) =>
          navigate({ sort: value === sortOptions[0]?.value ? null : value })
        }
        className={cn(!hasFilters && "col-span-2")}
      />
    </div>
  );

  if (!hasFilters) return controls;
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraftRole(role);
          setDraftStatus(status);
          setDraftVerified(verified);
        }
        setOpen(next);
      }}
    >
      {controls}
      <FilterDrawerContent
        lang={lang}
        canClear={draftCount > 0}
        onClear={() => {
          setDraftRole("any");
          setDraftStatus("any");
          setDraftVerified(false);
        }}
        note={
          dirty
            ? tri(
                lang,
                "Alterações pendentes",
                "Pending changes",
                "Cambios pendientes",
              )
            : tri(
                lang,
                `${draftCount} ${draftCount === 1 ? "filtro ativo" : "filtros ativos"}`,
                `${draftCount} ${draftCount === 1 ? "active filter" : "active filters"}`,
                `${draftCount} ${draftCount === 1 ? "filtro activo" : "filtros activos"}`,
              )
        }
        canApply={dirty}
        applyLabel={tri(
          lang,
          "Aplicar filtros",
          "Apply filters",
          "Aplicar filtros",
        )}
        onApply={applyFilters}
      >
        <div className="grid gap-5 px-4.5 py-4.5 sm:px-5">
          {scope === "people" && (
            <ChoiceGroup
              label={tri(
                lang,
                "Tipo de conta",
                "Account type",
                "Tipo de cuenta",
              )}
              value={draftVerified ? "verified" : "any"}
              onChange={(value) => setDraftVerified(value === "verified")}
              options={[
                { value: "any", label: t.allFeminine },
                {
                  value: "verified",
                  label: tri(lang, "Verificadas", "Verified", "Verificadas"),
                },
              ]}
            />
          )}
          {scope === "companies" && (
            <>
              <ChoiceGroup
                label={tri(
                  lang,
                  "Papel da empresa",
                  "Company role",
                  "Función de la empresa",
                )}
                value={draftRole}
                onChange={setDraftRole}
                options={[
                  { value: "any", label: t.all },
                  {
                    value: "publisher",
                    label: tri(lang, "Publicadoras", "Publishers", "Editoras"),
                  },
                  {
                    value: "developer",
                    label: tri(
                      lang,
                      "Desenvolvedoras",
                      "Developers",
                      "Desarrolladoras",
                    ),
                  },
                ]}
              />
              <ChoiceGroup
                label={tri(lang, "Situação", "Status", "Estado")}
                value={draftStatus}
                onChange={setDraftStatus}
                options={[
                  { value: "any", label: t.all },
                  {
                    value: "active",
                    label: tri(lang, "Ativas", "Active", "Activas"),
                  },
                ]}
              />
            </>
          )}
        </div>
      </FilterDrawerContent>
    </Dialog.Root>
  );
}
