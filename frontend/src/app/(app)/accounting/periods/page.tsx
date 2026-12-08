"use client";

import { useMemo, useState } from "react";
import { usePaged } from "@/lib/hooks/use-paged";
import { Pagination } from "@/components/ui/table";
import {
  ArchiveRestore,
  CalendarRange,
  CheckCircle2,
  Lock,
  LockOpen,
  MoreHorizontal,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { periodsApi } from "@/lib/api/endpoints";
import type { AccountingPeriod } from "@/lib/api/types";
import { formatDate, formatDateTime, todayIso } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { IconDisc, Meter } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { EmptyState, Menu, MenuItem, PageHeader, Skeleton } from "@/components/ui/misc";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { PeriodStatusBadge } from "@/components/finance/status";

export default function PeriodsPage() {
  const { organisation, entity, can, ready } = useOrg();
  const toast = useToast();
  const entityId = entity?.id ?? null;
  const [busyId, setBusyId] = useState<string | null>(null);
  const [includeClosed, setIncludeClosed] = useState(true);

  const list = useApi<AccountingPeriod[]>(
    entityId ? `/legal-entities/${entityId}/periods` : null,
  );

  const periods = useMemo(() => {
    const rows = list.data ?? [];
    return includeClosed ? rows : rows.filter((period) => period.status === "OPEN");
  }, [list.data, includeClosed]);
  const paged = usePaged(periods, 12, includeClosed);

  if (!ready) return <NoCompany />;
  const canClose = can("periods.close");
  const today = todayIso();
  // Books close in order, so the next one to close is the oldest open period that has ended.
  const open = (list.data ?? []).filter((period) => period.status === "OPEN");
  const overdue = open.filter((period) => period.endDate < today).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const currentOpen = overdue[0] ?? open.find((period) => period.startDate <= today && period.endDate >= today) ?? open[0] ?? null;
  const isOverdue = Boolean(currentOpen && currentOpen.endDate < today);

  async function toggle(period: AccountingPeriod) {
    if (!organisation || !entity) return;
    setBusyId(period.id);
    try {
      if (period.status === "OPEN") {
        await periodsApi.close(organisation.id, entity.id, period.id);
        toast.success("Period closed", `${period.name} no longer accepts postings.`);
      } else {
        await periodsApi.reopen(organisation.id, entity.id, period.id);
        toast.success("Period reopened", `${period.name} accepts postings again.`);
      }
      await list.mutate();
    } catch (caught) {
      toast.error("Could not update the period", errorMessage(caught));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Periods"
        description="Close the books for a month once its journals are posted. Closed periods reject new postings."
        actions={
          <label className="flex cursor-pointer items-center gap-2 text-[12px] text-muted">
            <input
              type="checkbox"
              checked={includeClosed}
              onChange={(event) => setIncludeClosed(event.target.checked)}
              className="size-3.5 rounded border-line-strong accent-[var(--primary)]"
            />
            Show closed periods
          </label>
        }
      />

      {currentOpen ? (
        <section className={cn("rounded-[var(--radius-card)] p-6", isOverdue ? "bg-ink text-ink-foreground" : "border border-[color:var(--card-border)] bg-surface shadow-[var(--shadow-card)]")}>
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <IconDisc tone={isOverdue ? "warning" : "primary"} size="lg">
                <CalendarRange />
              </IconDisc>
              <div>
                <p className={cn("text-[13px]", isOverdue ? "text-ink-muted" : "text-muted")}>
                  {isOverdue
                    ? `${overdue.length} period${overdue.length === 1 ? "" : "s"} past ${overdue.length === 1 ? "its" : "their"} end date · close the oldest first`
                    : "Current period · open for postings"}
                </p>
                <p className="mt-1 font-display text-[24px] font-medium tracking-[-0.03em]">{currentOpen.name}</p>
                <p className={cn("mt-1 text-[13px]", isOverdue ? "text-ink-muted" : "text-muted")}>
                  {formatDate(currentOpen.startDate)} – {formatDate(currentOpen.endDate)} · {currentOpen.postedJournals} posted journal
                  {currentOpen.postedJournals === 1 ? "" : "s"}
                </p>
              </div>
            </div>
            {canClose ? (
              <Button
                variant={isOverdue ? "inverse" : "secondary"}
                loading={busyId === currentOpen.id}
                onClick={() => void toggle(currentOpen)}
              >
                <Lock className="size-4" />
                {isOverdue ? `Close ${currentOpen.name}` : "Close early"}
              </Button>
            ) : (
              <Badge tone="neutral">Ask an accountant to close</Badge>
            )}
          </div>
          {isOverdue && open.length > 0 ? (
            <div className="mt-5 flex items-center gap-3 text-[12.5px] text-ink-muted">
              <Meter
                tone="primary"
                value={((list.data ?? []).filter((period) => period.status === "CLOSED").length / Math.max((list.data ?? []).filter((period) => period.endDate < today).length, 1)) * 100}
                label="Ended periods that are closed"
                onDark
              />
              <span className="shrink-0">
                {(list.data ?? []).filter((period) => period.status === "CLOSED").length} of {(list.data ?? []).filter((period) => period.endDate < today).length} ended periods closed
              </span>
            </div>
          ) : null}
        </section>
      ) : null}

      {list.error ? (
        <ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} />
      ) : list.isLoading && !list.data ? (
        <div className="space-y-2.5">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-16 w-full" />
          ))}
        </div>
      ) : periods.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarRange className="size-5" />}
            title="No periods"
            description="Periods are created automatically when your company is set up. Reopen one to keep working."
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y divide-line">
            {paged.items.map((period) => {
              const open = period.status === "OPEN";
              const overdue = open && period.endDate < today;
              return (
                <div
                  key={period.id}
                  className="flex flex-wrap items-center gap-4 px-5 py-3.5 transition-colors hover:bg-surface-2/40"
                >
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset",
                      open
                        ? overdue
                          ? "bg-warning-soft text-warning ring-warning/20"
                          : "bg-primary-soft text-primary ring-primary/15"
                        : "bg-surface-2 text-faint ring-line",
                    )}
                  >
                    {open ? <LockOpen className="size-4" /> : <Lock className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[13.5px] font-medium">{period.name}</p>
                      <PeriodStatusBadge status={period.status} />
                      {overdue ? <Badge tone="warning">Needs closing</Badge> : null}
                    </div>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {formatDate(period.startDate)} – {formatDate(period.endDate)}
                      {period.closedAt ? ` · closed ${formatDateTime(period.closedAt)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="money text-[13px] font-medium">{period.postedJournals}</p>
                      <p className="text-[12px] text-faint">journals</p>
                    </div>
                    {canClose ? (
                      <Menu
                        trigger={
                          <button
                            className="rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-foreground"
                            aria-label="Period actions"
                          >
                            <MoreHorizontal className="size-4" />
                          </button>
                        }
                      >
                        {open ? (
                          <MenuItem
                            icon={<CheckCircle2 className="size-3.5" />}
                            danger={overdue}
                            disabled={busyId === period.id}
                            onClick={() => void toggle(period)}
                          >
                            Close period
                          </MenuItem>
                        ) : (
                          <MenuItem
                            icon={<ArchiveRestore className="size-3.5" />}
                            disabled={busyId === period.id}
                            onClick={() => void toggle(period)}
                          >
                            Reopen period
                          </MenuItem>
                        )}
                      </Menu>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} noun="periods" />
        </Card>
      )}

      <p className="px-1 text-[11.5px] leading-5 text-faint">
        Closing a period is reversible by an accountant. Reopening lets you post corrections and
        then close it again. Posted journals are never edited — they are reversed.
      </p>
    </div>
  );
}
