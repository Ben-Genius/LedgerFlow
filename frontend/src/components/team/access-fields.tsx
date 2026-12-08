"use client";

import { Check, Lock } from "lucide-react";
import type { TeamRole } from "@/lib/api/types";
import { cn } from "@/lib/utils";

/** Role choice as cards: what each role does is the decision, so the description is shown. */
export function RolePicker({
  roles,
  value,
  onChange,
}: {
  roles: TeamRole[];
  value: string;
  onChange: (roleId: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Role" className="grid gap-2 sm:grid-cols-2">
      {roles.map((role) => {
        const selected = role.id === value;
        return (
          <button
            key={role.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!role.assignable}
            onClick={() => onChange(role.id)}
            title={role.assignable ? undefined : "This role has access you do not have, so you cannot give it."}
            className={cn(
              "flex items-start gap-3 rounded-[var(--radius-card)] border p-3 text-left transition-colors",
              selected ? "border-primary bg-primary-soft/60 ring-2 ring-primary/15" : "border-line hover:border-line-strong",
              !role.assignable && "cursor-not-allowed opacity-55 hover:border-line",
            )}
          >
            <span
              className={cn(
                "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border",
                selected ? "border-primary bg-primary text-white" : "border-line-strong",
              )}
            >
              {selected ? <Check className="size-3" /> : null}
            </span>
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-[13.5px] font-medium">
                {role.name}
                {!role.assignable ? <Lock className="size-3 text-faint" /> : null}
              </span>
              <span className="mt-0.5 block text-[12px] leading-4 text-muted">{role.description}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** All companies, or a chosen few. */
export function CompanyAccess({
  entities,
  allEntities,
  selected,
  onChange,
}: {
  entities: { id: string; name: string }[];
  allEntities: boolean;
  selected: string[];
  onChange: (next: { allEntities: boolean; legalEntityIds: string[] }) => void;
}) {
  const toggle = (id: string) =>
    onChange({
      allEntities: false,
      legalEntityIds: selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id],
    });

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-2 p-1 text-[13px]">
        {[
          { all: true, label: "All companies" },
          { all: false, label: "Chosen companies" },
        ].map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={allEntities === option.all}
            onClick={() => onChange({ allEntities: option.all, legalEntityIds: option.all ? [] : selected })}
            className={cn(
              "h-8 rounded-md font-medium transition-colors",
              allEntities === option.all ? "bg-surface text-foreground shadow-[var(--shadow-card)]" : "text-muted hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
      {allEntities ? (
        <p className="text-[12px] text-muted">Includes companies added later.</p>
      ) : (
        <div className="max-h-44 space-y-1 overflow-y-auto rounded-lg border border-line p-1.5">
          {entities.map((entity) => (
            <label key={entity.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-[13px] hover:bg-surface-2">
              <input
                type="checkbox"
                checked={selected.includes(entity.id)}
                onChange={() => toggle(entity.id)}
                className="size-4 accent-[var(--primary)]"
              />
              {entity.name}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
