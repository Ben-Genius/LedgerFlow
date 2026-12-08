"use client";

import { Select } from "@/components/ui/input";
import { useApi } from "@/lib/hooks/use-api";
import { useOrg } from "@/lib/providers/org-provider";
import type { Project } from "@/lib/api/types";

/**
 * Optional project picker for forms that post to the ledger. Shows only active projects, and
 * nothing at all when the company has none or the member cannot see projects.
 */
export function ProjectSelect({
  open,
  value,
  onChange,
  hint = "Optional · tags the revenue or cost to a project",
}: {
  open: boolean;
  value: string;
  onChange: (projectId: string) => void;
  hint?: string;
}) {
  const { entity, can } = useOrg();
  const projects = useApi<Project[]>(
    open && entity && can("projects.view")
      ? `/legal-entities/${entity.id}/projects?status=ACTIVE`
      : null,
  );
  const rows = projects.data ?? [];
  if (rows.length === 0) return null;
  return (
    <Select label="Project" hint={hint} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">No project</option>
      {rows.map((project) => (
        <option key={project.id} value={project.id}>
          {project.code} · {project.name}
        </option>
      ))}
    </Select>
  );
}
