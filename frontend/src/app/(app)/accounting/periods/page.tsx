"use client";

import { useMemo, useState } from "react";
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
import { Card, CardBody } from "@/components/ui/card";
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

  const currentOpen = useMemo(
    () => (list.data ?? []).find((period) => period.status === "OPEN") ?? null,
    [list.data],
  );

  if (!ready) return <NoCompany />;
  const canClose = can("periods.close");
  const today = todayIso();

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
        <Card
          className={cn(
            "relative overflow-hidden",
            currentOpen.endDate < today ? "border-warning/30" : "border-primary/20",
          )}
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(520px_220px_at_100%_0%,var(--primary-soft),transparent_72%)]" />
          <CardBody className="relative flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="flex size-10 items-center justify-center rounded-[11px] border border-line bg-surface text-primary shadow-sm">
                <CalendarRange className="size-4.5" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-faint">
                    Current open period
                  </p>
                  <PeriodStatusBadge status="OPEN" />
                </div>
                <p className="mt-1 text-[17px] font-semibold tracking-[-0.02em]">{currentOpen.name}</p>
                <p className="mt-0.5 text-[12.5px] text-muted">
                  {formatDate(currentOpen.startDate)} – {formatDate(currentOpen.endDate)} ·{" "}
                  {currentOpen.postedJournals} posted journal
                  {currentOpen.postedJournals === 1 ? "" : "s"}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {currentOpen.endDate < today ? (
                <Badge tone="warning" dot>
                  Past its end date
                </Badge>
              ) : null}
              {canClose ? (
                <Button
                  variant="primary"
                  loading={busyId === currentOpen.id}
                  onClick={() => void toggle(currentOpen)}
                >
                  <Lock className="size-3.5" />
                  Close period
                </Button>
              ) : (
                <Badge tone="neutral">Ask an accountant to close</Badge>
              )}
            </div>
          </CardBody>
        </Card>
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
            {periods.map((period) => {
              const open = period.status === "OPEN";
              const overdue = open && period.endDate < today;
              return (
                <div
                  key={period.id}
                  className="flex flex-wrap items-center gap-4 px-5 py-3.5 transition-colors hover:bg-surface-2/40"
                >
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-[10px] ring-1 ring-inset",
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
                      <p className="text-[10.5px] uppercase tracking-[0.06em] text-faint">journals</p>
                    </div>
                    {canClose ? (
                      <Menu
                        trigger={
                          <button
                            className="rounded-[6px] p-1.5 text-faint hover:bg-surface-2 hover:text-foreground"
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
        </Card>
      )}

      <p className="px-1 text-[11.5px] leading-5 text-faint">
        Closing a period is reversible by an accountant. Reopening lets you post corrections and
        then close it again. Posted journals are never edited — they are reversed.
      </p>
    </div>
  );
}
