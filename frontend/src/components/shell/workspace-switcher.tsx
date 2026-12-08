"use client";

import { Building2, Check, ChevronsUpDown, Plus } from "lucide-react";
import Link from "next/link";
import { useOrg } from "@/lib/providers/org-provider";
import { Avatar, Menu, MenuItem, MenuLabel, MenuSeparator } from "@/components/ui/misc";
import { cn } from "@/lib/utils";

/** Organisation and company pickers that anchor the sidebar. */
export function WorkspaceSwitcher({ compact = false }: { compact?: boolean }) {
  const {
    organisation,
    organisations,
    entity,
    entities,
    setOrganisation,
    setEntity,
  } = useOrg();

  if (!organisation) return null;

  return (
    <div className={cn("space-y-2", compact && "space-y-1.5")}>
      <Menu
        className="w-full"
        panelClassName="w-64"
        trigger={
          <button className="flex w-full items-center gap-2 rounded-[8px] px-1.5 py-1 text-left transition-colors hover:bg-surface-2">
            <span className="flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-foreground text-[10px] font-semibold text-background">
              {organisation.name.slice(0, 2).toUpperCase()}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-medium uppercase tracking-[0.06em] text-faint">
                Organisation
              </span>
              <span className="block truncate text-[13px] font-medium leading-4">{organisation.name}</span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-faint" />
          </button>
        }
      >
        <MenuLabel>Organisations</MenuLabel>
        {organisations.map((org) => (
          <MenuItem
            key={org.id}
            icon={org.id === organisation.id ? <Check className="size-3.5 text-primary" /> : <span className="block size-3.5" />}
            onClick={() => setOrganisation(org.id)}
          >
            <span className="block truncate">{org.name}</span>
            <span className="block truncate text-[11px] text-faint">
              {org.roles.map((r) => r.name).join(", ")}
            </span>
          </MenuItem>
        ))}
        <MenuSeparator />
        <Link
          href="/settings"
          className="flex items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-foreground"
        >
          <Plus className="size-3.5" />
          Organisation settings
        </Link>
      </Menu>

      <Menu
        className="w-full"
        panelClassName="w-64"
        trigger={
          <button className="flex w-full items-center gap-2.5 rounded-[10px] border border-line bg-surface px-2.5 py-2 text-left shadow-[0_1px_2px_rgba(16,23,19,0.03)] transition-colors hover:border-line-strong hover:bg-surface-2">
            <Avatar name={entity?.name ?? "Company"} size="sm" className="rounded-[8px]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium leading-4">
                {entity?.name ?? "Select a company"}
              </span>
              <span className="block truncate text-[11px] leading-4 text-faint">
                {entity?.baseCurrency ?? organisation.baseCurrency} · {entities.length} compan{entities.length === 1 ? "y" : "ies"}
              </span>
            </span>
            <ChevronsUpDown className="size-3.5 shrink-0 text-faint" />
          </button>
        }
      >
        <MenuLabel>Legal entities</MenuLabel>
        {entities.map((item) => (
          <MenuItem
            key={item.id}
            icon={item.id === entity?.id ? <Check className="size-3.5 text-primary" /> : <Building2 className="size-3.5" />}
            onClick={() => setEntity(item.id)}
          >
            <span className="block truncate">{item.name}</span>
            <span className="block truncate text-[11px] text-faint">
              {item.baseCurrency}
              {item.isDefault ? " · Default" : ""}
            </span>
          </MenuItem>
        ))}
        {entities.length === 0 ? (
          <p className="px-2.5 py-2 text-[12px] text-muted">
            No companies yet. Create one in settings.
          </p>
        ) : null}
        <MenuSeparator />
        <Link
          href="/settings"
          className="flex items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-foreground"
        >
          <Plus className="size-3.5" />
          Manage companies
        </Link>
      </Menu>
    </div>
  );
}
