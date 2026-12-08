"use client";

import { useState } from "react";
import { useOpenFromQuery } from "@/lib/hooks/use-open-from-query";
import { CheckCircle2, FolderKanban, MoreHorizontal, Pencil, Plus, RotateCcw, TrendingUp } from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { errorMessage, useApi } from "@/lib/hooks/use-api";
import { projectsApi } from "@/lib/api/endpoints";
import type { Project, ProjectPnlLine, ProjectProfitAndLoss, ProjectStatus } from "@/lib/api/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { EmptyState, Menu, MenuItem, Money, PageHeader, Skeleton, Tabs } from "@/components/ui/misc";
import { Table, TableWrap, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { ErrorBlock, NoCompany } from "@/components/finance/states";
import { ProjectModal } from "@/components/finance/project-modal";

export default function ProjectsPage() {
  const { organisation, entity, currency, can, ready } = useOrg();
  const toast = useToast();
  const [status, setStatus] = useState<ProjectStatus | "ALL">("ACTIVE");
  const [modalOpen, closeModal, setModalOpen] = useOpenFromQuery();
  const [editing, setEditing] = useState<Project | null>(null);
  const [viewing, setViewing] = useState<Project | null>(null);

  const list = useApi<Project[]>(
    entity ? `/legal-entities/${entity.id}/projects${status === "ALL" ? "" : `?status=${status}`}` : null,
  );

  if (!ready) return <NoCompany />;
  const canManage = can("projects.manage");

  async function setProjectStatus(project: Project, next: ProjectStatus) {
    if (!organisation || !entity) return;
    try {
      await projectsApi.update(organisation.id, entity.id, project.id, { status: next });
      toast.success(next === "COMPLETED" ? "Project completed" : "Project reopened", project.name);
      await list.mutate();
    } catch (caught) {
      toast.error("Could not update the project", errorMessage(caught));
    }
  }

  const rows = list.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Projects"
        description="Profit by job: revenue and costs from posted entries tagged to each project."
        actions={
          canManage ? (
            <Button variant="secondary" onClick={() => { setEditing(null); setModalOpen(true); }}>
              <Plus className="size-3.5" /> New project
            </Button>
          ) : null
        }
      />

      <Tabs
        items={[
          { value: "ACTIVE", label: "Active" },
          { value: "COMPLETED", label: "Completed" },
          { value: "ALL", label: "All" },
        ]}
        value={status}
        onChange={(value) => setStatus(value as ProjectStatus | "ALL")}
      />

      {list.error ? <ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} /> : null}

      {list.isLoading && !list.data ? (
        <Skeleton className="h-48" />
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={<FolderKanban className="size-5" />}
            title="No projects here"
            description="Create a project, then pick it on transactions and invoices to track its profit."
            action={
              canManage ? (
                <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
                  <Plus className="size-3.5" /> New project
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <Card>
          <TableWrap>
            <Table>
              <THead>
                <tr>
                <Th>Project</Th>
                <Th>Customer</Th>
                <Th numeric>Revenue</Th>
                <Th numeric>Cost</Th>
                <Th numeric>Profit</Th>
                <Th numeric>Margin</Th>
                <Th numeric>Budget used</Th>
                <Th />
                </tr>
              </THead>
              <TBody>
                {rows.map((project) => (
                  <Tr key={project.id}>
                    <Td>
                      <button type="button" className="text-left" onClick={() => setViewing(project)}>
                        <span className="block font-medium text-ink hover:text-primary">{project.name}</span>
                        <span className="flex items-center gap-2 text-[11.5px] text-faint">
                          {project.code}
                          {project.status === "COMPLETED" ? <Badge tone="neutral">Completed</Badge> : null}
                        </span>
                      </button>
                    </Td>
                    <Td className="text-muted">{project.contact?.name ?? "—"}</Td>
                    <Td numeric><Money value={project.revenue} currency={currency} /></Td>
                    <Td numeric><Money value={project.cost} currency={currency} /></Td>
                    <Td numeric><Money value={project.profit} currency={currency} colored /></Td>
                    <Td numeric>{project.marginPercent !== null ? `${project.marginPercent}%` : "—"}</Td>
                    <Td numeric>{project.budgetUsedPercent !== null ? `${project.budgetUsedPercent}%` : "—"}</Td>
                    <Td className="w-10">
                      <Menu
                        align="right"
                        trigger={<Button variant="ghost" size="icon" aria-label="Project actions"><MoreHorizontal className="size-4" /></Button>}
                      >
                        <MenuItem icon={<TrendingUp className="size-3.5" />} onClick={() => setViewing(project)}>Profit and loss</MenuItem>
                        {canManage ? (
                          <>
                            <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => { setEditing(project); setModalOpen(true); }}>Edit</MenuItem>
                            {project.status === "ACTIVE" ? (
                              <MenuItem icon={<CheckCircle2 className="size-3.5" />} onClick={() => setProjectStatus(project, "COMPLETED")}>Mark completed</MenuItem>
                            ) : (
                              <MenuItem icon={<RotateCcw className="size-3.5" />} onClick={() => setProjectStatus(project, "ACTIVE")}>Reopen</MenuItem>
                            )}
                          </>
                        ) : null}
                      </Menu>
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </TableWrap>
        </Card>
      )}

      <ProjectModal open={modalOpen} onClose={() => { closeModal(); setEditing(null); }} onSaved={() => list.mutate()} project={editing} />
      <ProjectPnlModal project={viewing} onClose={() => setViewing(null)} currency={currency} />
    </div>
  );
}

function ProjectPnlModal({ project, onClose, currency }: { project: Project | null; onClose: () => void; currency: string }) {
  const { entity } = useOrg();
  const pnl = useApi<ProjectProfitAndLoss>(
    project && entity ? `/legal-entities/${entity.id}/projects/${project.id}/profit-and-loss` : null,
  );
  const data = pnl.data;

  function section(title: string, lines: ProjectPnlLine[], total: string) {
    return (
      <div className="space-y-1.5">
        <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-faint">{title}</p>
        {lines.length === 0 ? <p className="text-[12.5px] text-muted">Nothing posted yet.</p> : null}
        {lines.map((line) => (
          <div key={line.accountId} className="flex justify-between text-[13px]">
            <span className="text-muted">{line.code} · {line.name}</span>
            <Money value={line.amount} currency={currency} />
          </div>
        ))}
        <div className="flex justify-between border-t border-line pt-1.5 text-[13px] font-medium">
          <span>Total {title.toLowerCase()}</span>
          <Money value={total} currency={currency} />
        </div>
      </div>
    );
  }

  return (
    <Modal open={Boolean(project)} onClose={onClose} title={project ? `${project.code} · ${project.name}` : ""} description="Profit and loss from posted entries tagged to this project.">
      {pnl.error ? (
        <ErrorBlock message={errorMessage(pnl.error)} onRetry={() => pnl.mutate()} />
      ) : !data ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="space-y-4">
          {section("Revenue", data.revenueByAccount, data.revenue)}
          {section("Costs", data.costsByAccount, data.cost)}
          <div className="flex justify-between rounded-[4px] bg-surface-2 px-3 py-2 text-[14px] font-semibold">
            <span>Profit{data.marginPercent !== null ? ` · ${data.marginPercent}% margin` : ""}</span>
            <Money value={data.profit} currency={currency} colored />
          </div>
          {data.contractValue || data.budgetCost ? (
            <div className="grid grid-cols-2 gap-3 text-[12.5px]">
              {data.contractValue ? (
                <div><p className="text-faint">Contract left to bill</p><Money value={data.revenueRemaining} currency={currency} /></div>
              ) : null}
              {data.budgetCost ? (
                <div><p className="text-faint">Budget remaining</p><Money value={data.budgetRemaining} currency={currency} /></div>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}
