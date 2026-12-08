"use client";

import { useState, type ReactNode } from "react";
import { useOpenFromQuery } from "@/lib/hooks/use-open-from-query";
import { AlertTriangle, CheckCircle2, FolderKanban, MoreHorizontal, Pencil, Plus, RotateCcw, TrendingDown, TrendingUp } from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { errorMessage, useApi } from "@/lib/hooks/use-api";
import { projectsApi } from "@/lib/api/endpoints";
import type { Project, ProjectPnlLine, ProjectProfitAndLoss, ProjectStatus } from "@/lib/api/types";
import { formatMoney, parseMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Modal } from "@/components/ui/modal";
import { EmptyState, Menu, MenuItem, Money, MoneyDisplay, Mono, PageHeader, Skeleton, Tabs } from "@/components/ui/misc";
import { Table, TableWrap, TBody, Td, Th, THead, Tr, Pagination } from "@/components/ui/table";
import { usePaged } from "@/lib/hooks/use-paged";
import { Meter, StatCard } from "@/components/ui/stat-card";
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

  const rows = list.data ?? [];
  const paged = usePaged(rows, 20, status);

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

  const totals = rows.reduce(
    (sum, project) => ({
      revenue: sum.revenue + parseMoney(project.revenue),
      cost: sum.cost + parseMoney(project.cost),
      overBudget: sum.overBudget + (project.budgetUsedPercent !== null && Number(project.budgetUsedPercent) > 100 ? 1 : 0),
    }),
    { revenue: 0, cost: 0, overBudget: 0 },
  );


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

      {rows.length ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard label="Revenue" icon={<TrendingUp />} tone="primary" value={formatMoney(totals.revenue, currency)} hint={`${rows.length} project${rows.length === 1 ? "" : "s"} shown`} />
          <StatCard label="Cost" icon={<TrendingDown />} tone="accent" value={formatMoney(totals.cost, currency)} hint="Posted costs tagged to them" />
          <StatCard
            label="Profit"
            icon={<CheckCircle2 />}
            tone="success"
            value={formatMoney(totals.revenue - totals.cost, currency)}
            valueTone={totals.revenue - totals.cost >= 0 ? "success" : "danger"}
            hint={totals.revenue > 0 ? `${(((totals.revenue - totals.cost) / totals.revenue) * 100).toFixed(1)}% margin` : "No revenue yet"}
          />
          <StatCard
            label="Over budget"
            icon={<AlertTriangle />}
            tone={totals.overBudget ? "danger" : "neutral"}
            value={totals.overBudget}
            valueTone={totals.overBudget ? "danger" : undefined}
            hint={totals.overBudget ? "Costs above the budget set" : "All within budget"}
          />
        </div>
      ) : null}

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
                <Th>Budget used</Th>
                <Th />
                </tr>
              </THead>
              <TBody>
                {paged.items.map((project) => (
                  <Tr key={project.id}>
                    <Td>
                      <button type="button" className="text-left" onClick={() => setViewing(project)}>
                        <span className="block font-medium text-foreground hover:text-primary">{project.name}</span>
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
                    <Td className="min-w-40">
                      {project.budgetUsedPercent !== null ? (
                        <div className="flex items-center gap-2.5">
                          <Meter value={Number(project.budgetUsedPercent)} label={`${project.name} budget used`} />
                          <span className="money w-12 shrink-0 text-right text-[12.5px] text-muted">{project.budgetUsedPercent}%</span>
                        </div>
                      ) : (
                        <span className="text-faint">No budget</span>
                      )}
                    </Td>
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
          <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} noun="projects" />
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

  return (
    <Modal
      variant="drawer"
      size="lg"
      open={Boolean(project)}
      onClose={onClose}
      title={project?.name ?? ""}
      description={project ? `${project.code}${project.contact ? ` · ${project.contact.name}` : ""} · profit and loss from posted entries` : ""}
    >
      {pnl.error ? (
        <ErrorBlock message={errorMessage(pnl.error)} onRetry={() => pnl.mutate()} />
      ) : !data ? (
        <div className="space-y-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-20" />
          <Skeleton className="h-40" />
        </div>
      ) : (
        <PnlReport data={data} currency={currency} />
      )}
    </Modal>
  );
}

function PnlReport({ data, currency }: { data: ProjectProfitAndLoss; currency: string }) {
  const revenue = parseMoney(data.revenue);
  const cost = parseMoney(data.cost);
  const profit = parseMoney(data.profit);
  const scale = Math.max(revenue, cost, 1);
  const contract = parseMoney(data.contractValue);
  const budget = parseMoney(data.budgetCost);
  const billedPercent = contract > 0 ? (revenue / contract) * 100 : null;
  const budgetPercent = data.budgetUsedPercent !== null ? Number(data.budgetUsedPercent) : null;

  return (
    <div className="space-y-6">
      {/* Headline */}
      <div className="rounded-[var(--radius-frame)] border border-line bg-surface-2/60 p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[12px] font-medium text-faint">Profit</p>
            <MoneyDisplay
              value={profit}
              currency={currency}
              className="mt-1 text-[30px] leading-none"
              amountClassName={profit > 0 ? "text-success" : undefined}
            />
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <Badge tone={data.project.status === "COMPLETED" ? "neutral" : "primary"}>
              {data.project.status === "COMPLETED" ? "Completed" : "Active"}
            </Badge>
            <span className="text-[12.5px] text-muted">
              {data.marginPercent !== null ? `${data.marginPercent}% margin` : "No revenue yet"}
            </span>
          </div>
        </div>

        <div className="mt-5 space-y-2.5">
          <CompareBar label="Revenue" value={data.revenue} width={(revenue / scale) * 100} barClass="bg-primary" currency={currency} />
          <CompareBar label="Cost" value={data.cost} width={(cost / scale) * 100} barClass="bg-accent" currency={currency} />
        </div>
      </div>

      {/* Contract and budget */}
      {contract > 0 || budget > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {contract > 0 ? (
            <ProgressTile
              title="Contract billed"
              percent={billedPercent}
              tone="primary"
              detail={<><Money value={data.revenue} currency={currency} /> of <Money value={data.contractValue} currency={currency} /></>}
              remainingLabel="Left to bill"
              remaining={data.revenueRemaining}
              currency={currency}
            />
          ) : null}
          {budget > 0 ? (
            <ProgressTile
              title="Budget used"
              percent={budgetPercent}
              detail={<><Money value={data.cost} currency={currency} /> of <Money value={data.budgetCost} currency={currency} /></>}
              remainingLabel={parseMoney(data.budgetRemaining) < 0 ? "Over budget" : "Remaining"}
              remaining={data.budgetRemaining}
              currency={currency}
            />
          ) : null}
        </div>
      ) : null}

      {/* Statement */}
      <div className="overflow-hidden rounded-[var(--radius-frame)] border border-line">
        <StatementSection title="Revenue" lines={data.revenueByAccount} total={data.revenue} currency={currency} barClass="bg-primary" />
        <StatementSection title="Costs" lines={data.costsByAccount} total={data.cost} currency={currency} barClass="bg-accent" />
        <div className="flex items-center justify-between bg-surface-2 px-4 py-3.5">
          <div>
            <p className="text-[13.5px] font-semibold">Net profit</p>
            {data.marginPercent !== null ? <p className="text-[11.5px] text-faint">{data.marginPercent}% of revenue</p> : null}
          </div>
          <Money value={data.profit} currency={currency} colored className="text-[15px] font-semibold" />
        </div>
      </div>
    </div>
  );
}

function CompareBar({ label, value, width, barClass, currency }: { label: string; value: string; width: number; barClass: string; currency: string }) {
  return (
    <div className="grid grid-cols-[64px_1fr_auto] items-center gap-3 text-[12.5px]">
      <span className="text-muted">{label}</span>
      <div className="h-2 overflow-hidden rounded-full bg-line/60">
        <div className={`h-full rounded-full ${barClass} transition-[width] duration-500`} style={{ width: `${Math.max(width, width > 0 ? 2 : 0)}%` }} />
      </div>
      <Money value={value} currency={currency} className="text-right text-foreground" />
    </div>
  );
}

function ProgressTile({
  title,
  percent,
  tone,
  detail,
  remainingLabel,
  remaining,
  currency,
}: {
  title: string;
  percent: number | null;
  tone?: "primary";
  detail: ReactNode;
  remainingLabel: string;
  remaining: string | null;
  currency: string;
}) {
  const over = parseMoney(remaining) < 0;
  return (
    <div className="rounded-[var(--radius-frame)] border border-line p-4">
      <div className="flex items-baseline justify-between">
        <p className="text-[12.5px] font-medium">{title}</p>
        <span className="money text-[13px] font-semibold">{percent !== null ? `${percent.toFixed(1)}%` : "—"}</span>
      </div>
      <Meter value={percent ?? 0} tone={tone} className="mt-2.5" label={title} />
      <p className="mt-2 text-[11.5px] text-faint">{detail}</p>
      <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5 text-[12px]">
        <span className="text-muted">{remainingLabel}</span>
        <Money value={over ? Math.abs(parseMoney(remaining)) : remaining} currency={currency} className={over ? "text-danger font-medium" : "font-medium"} />
      </div>
    </div>
  );
}

function StatementSection({
  title,
  lines,
  total,
  currency,
  barClass,
}: {
  title: string;
  lines: ProjectPnlLine[];
  total: string;
  currency: string;
  barClass: string;
}) {
  const totalAmount = Math.abs(parseMoney(total)) || 1;
  return (
    <div className="border-b border-line">
      <div className="flex items-center justify-between bg-surface-2/60 px-4 py-2">
        <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-faint">{title}</p>
        <p className="text-[11.5px] text-faint">{lines.length} account{lines.length === 1 ? "" : "s"}</p>
      </div>
      {lines.length === 0 ? (
        <p className="px-4 py-4 text-[12.5px] text-muted">Nothing posted yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {lines.map((line) => {
            const share = (Math.abs(parseMoney(line.amount)) / totalAmount) * 100;
            return (
              <li key={line.accountId} className="px-4 py-2.5">
                <div className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Mono className="shrink-0 text-[11.5px] text-faint">{line.code}</Mono>
                    <span className="truncate">{line.name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="money w-11 text-right text-[11.5px] text-faint">{share.toFixed(0)}%</span>
                    <Money value={line.amount} currency={currency} />
                  </span>
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line/50">
                  <div className={`h-full rounded-full ${barClass} opacity-70`} style={{ width: `${Math.min(share, 100)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="flex items-center justify-between px-4 py-2.5 text-[13px] font-medium">
        <span>Total {title.toLowerCase()}</span>
        <Money value={total} currency={currency} />
      </div>
    </div>
  );
}
