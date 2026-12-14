"use client";

import { Fragment, useMemo, useState } from "react";
import {
  CalendarRange,
  ChevronDown,
  ChevronRight,
  Download,
  History,
  RotateCcw,
  ScrollText,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { api, query } from "@/lib/api/client";
import type { AuditActor, AuditLog, AuditPage } from "@/lib/api/types";
import { formatDate, formatDateTime, timeAgo } from "@/lib/format";
import {
  ACTION_OPTIONS,
  ACTION_TONE,
  RECORD_TYPE_OPTIONS,
  RECORD_TYPES,
  actorName,
  changeText,
  fieldChanges,
  headline,
} from "@/lib/audit/describe";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatCard, Toolbar } from "@/components/ui/stat-card";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader, SearchInput, Skeleton } from "@/components/ui/misc";
import { Select } from "@/components/ui/input";
import { Table, TableWrap, TBody, Td, Th, THead, Tr, TableEmpty, Pagination } from "@/components/ui/table";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { SearchSelect } from "@/components/ui/search-select";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;
/** The CSV export reads at most this many entries. */
const EXPORT_LIMIT = 5000;

interface Filters {
  tableName: string;
  actorUserId: string;
  action: string;
  from: string;
  to: string;
  recordId: string;
  hideLines: boolean;
}

const NO_FILTERS: Filters = { tableName: "", actorUserId: "", action: "", from: "", to: "", recordId: "", hideLines: true };

export default function AuditPage() {
  const { organisation, entity, currency, can, ready } = useOrg();
  const toast = useToast();
  const entityId = entity?.id ?? null;
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  /** The record whose full history is shown, with its name for the banner. */
  const [historyOf, setHistoryOf] = useState<{ label: string; type: string } | null>(null);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [exporting, setExporting] = useState(false);

  const allowed = Boolean(organisation && can("audit.view"));
  const params = (extra: Record<string, unknown>) =>
    query({
      legalEntityId: entityId,
      tableName: filters.tableName,
      actorUserId: filters.actorUserId,
      action: filters.action,
      from: filters.from,
      to: filters.to,
      recordId: filters.recordId,
      // A record's own history always shows its lines.
      hideLines: filters.recordId || filters.tableName ? undefined : filters.hideLines,
      ...extra,
    });

  const list = useApi<AuditPage>(allowed ? `/audit-logs${params({ page, pageSize: PAGE_SIZE })}` : null);
  const actors = useApi<AuditActor[]>(allowed ? "/audit-logs/actors" : null);
  const refs = useMemo(() => list.data?.refs ?? {}, [list.data]);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return list.data?.items ?? [];
    return (list.data?.items ?? []).filter((row) =>
      [actorName(row), row.recordLabel ?? "", RECORD_TYPES[row.tableName] ?? "", changeText(row, refs, currency)]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [list.data, search, refs, currency]);

  if (!ready) return <NoCompany />;

  if (!can("audit.view")) {
    return (
      <div className="space-y-5">
        <PageHeader title="Audit trail" description="A permanent record of every change." />
        <Card>
          <EmptyState
            icon={<ShieldCheck className="size-5" />}
            title="Audit history is restricted"
            description="Your role cannot view the audit trail. Ask an owner or administrator for access."
          />
        </Card>
      </div>
    );
  }

  const total = list.data?.total ?? 0;
  const set = (patch: Partial<Filters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };
  const filtered =
    Boolean(search) ||
    (Object.keys(NO_FILTERS) as (keyof Filters)[]).some((key) => filters[key] !== NO_FILTERS[key]);

  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function showHistory(row: AuditLog) {
    if (!row.recordId) return;
    setHistoryOf({ label: row.recordLabel ?? "this record", type: RECORD_TYPES[row.tableName] ?? row.tableName });
    setSearch("");
    set({ recordId: row.recordId, tableName: "", actorUserId: "", action: "", from: "", to: "" });
  }

  function clearHistory() {
    setHistoryOf(null);
    set({ recordId: "" });
  }

  async function exportCsv() {
    if (!organisation) return;
    setExporting(true);
    try {
      const out: string[][] = [["Date and time (UTC)", "Person", "Email", "Action", "Record type", "Record", "Changes", "Record ID", "Entry ID"]];
      let next = 1;
      let fetched = 0;
      for (;;) {
        const chunk = await api<AuditPage>(`/audit-logs${params({ page: next, pageSize: 200 })}`, { organisationId: organisation.id });
        for (const row of chunk.items) {
          const h = headline(row);
          out.push([
            row.occurredAt,
            actorName(row),
            row.actor?.email ?? "",
            h.verb,
            h.type,
            h.record,
            changeText(row, chunk.refs, currency),
            row.recordId ?? "",
            row.id,
          ]);
        }
        fetched += chunk.items.length;
        if (chunk.items.length < 200 || fetched >= chunk.total || fetched >= EXPORT_LIMIT) break;
        next += 1;
      }
      const csv = out.map((line) => line.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\r\n");
      const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `audit-trail-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast.success("Audit trail exported", `${out.length - 1} entr${out.length === 2 ? "y" : "ies"}${fetched >= EXPORT_LIMIT ? ` (first ${EXPORT_LIMIT})` : ""}`);
    } catch (caught) {
      toast.error("Could not export", errorMessage(caught));
    } finally {
      setExporting(false);
    }
  }

  // Day headings: auditors read the trail one day at a time.
  let lastDay = "";

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit trail"
        description="Who changed what, and when. Written by the database itself, so it cannot be edited or deleted, even by an owner."
        actions={
          <>
            <Badge tone="success" dot>
              <ShieldCheck className="mr-1 size-3" /> Tamper-proof
            </Badge>
            <Button variant="secondary" loading={exporting} onClick={() => void exportCsv()} disabled={total === 0}>
              <Download className="size-3.5" /> Export CSV
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard label="Entries" icon={<ScrollText />} tone="primary" value={total.toLocaleString()} hint={filtered ? "Matching these filters" : "Recorded changes"} />
        <StatCard label="People" icon={<Users />} tone="info" value={actors.data?.length ?? "—"} hint="Who have made changes" />
        <StatCard
          label="Latest change"
          icon={<History />}
          value={list.data?.items[0] ? timeAgo(list.data.items[0].occurredAt) : "—"}
          hint={list.data?.items[0] ? `${actorName(list.data.items[0])} · ${formatDateTime(list.data.items[0].occurredAt)}` : undefined}
        />
      </div>

      <Card className="overflow-hidden">
        <Toolbar
          end={
            <div className="flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] text-muted">
              <CalendarRange className="size-4 text-faint" />
              <input type="date" aria-label="From date" value={filters.from} onChange={(e) => set({ from: e.target.value })} className="h-10 bg-transparent text-[13px] text-foreground focus:outline-none" />
              <span className="text-faint">–</span>
              <input type="date" aria-label="To date" value={filters.to} onChange={(e) => set({ to: e.target.value })} className="h-10 bg-transparent text-[13px] text-foreground focus:outline-none" />
            </div>
          }
        >
          <SearchInput value={search} onChange={setSearch} placeholder="Search this page" className="min-w-48 flex-1 sm:max-w-60" />
          <div className="w-full sm:w-44">
            <SearchSelect
              value={filters.actorUserId}
              onChange={(next) => set({ actorUserId: next })}
              aria-label="Person"
              placeholder="Everyone"
              searchPlaceholder="Search people"
              options={[{ value: "", label: "Everyone" }, ...(actors.data ?? []).map((a) => ({ value: a.id, label: a.name }))]}
            />
          </div>
          <div className="w-full sm:w-52">
            <SearchSelect
              value={filters.tableName}
              onChange={(next) => set({ tableName: next })}
              aria-label="Record type"
              placeholder="All records"
              searchPlaceholder="Search record types"
              options={RECORD_TYPE_OPTIONS}
            />
          </div>
          <Select value={filters.action} onChange={(e) => set({ action: e.target.value })} aria-label="Action" className="w-auto min-w-32">
            {ACTION_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
          {filtered ? (
            <Button size="sm" variant="ghost" onClick={() => { setFilters(NO_FILTERS); setHistoryOf(null); setSearch(""); setPage(1); }}>
              <RotateCcw className="size-3.5" /> Reset
            </Button>
          ) : null}
        </Toolbar>

        <div className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-2 text-[12px] text-muted">
          {historyOf ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-2.5 py-1 text-primary">
              <History className="size-3" />
              Full history of {historyOf.type} <span className="font-medium">{historyOf.label}</span>
              <button onClick={clearHistory} aria-label="Show all records" className="ml-0.5 rounded-full hover:bg-primary/15"><X className="size-3" /></button>
            </span>
          ) : null}
          {!filters.recordId && !filters.tableName ? (
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" className="size-3.5 accent-[var(--primary)]" checked={!filters.hideLines} onChange={(e) => set({ hideLines: !e.target.checked })} />
              Show journal and invoice lines
            </label>
          ) : null}
          <span className="ml-auto text-faint">{entityId ? `${entity?.name ?? "This company"} and organisation-wide changes` : "All companies"} · times in your time zone</span>
        </div>

        {list.error ? (
          <div className="px-5 pb-5"><ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} /></div>
        ) : (
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <Th className="w-8" />
                  <Th className="w-28">Time</Th>
                  <Th className="w-44">Person</Th>
                  <Th>What happened</Th>
                  <Th className="hidden lg:table-cell">Details</Th>
                </tr>
              </THead>
              <TBody>
                {list.isLoading && !list.data
                  ? Array.from({ length: 8 }).map((_, index) => (
                      <Tr key={index}><Td colSpan={5}><Skeleton className="h-5 w-full" /></Td></Tr>
                    ))
                  : rows.map((row) => {
                      const isOpen = expanded.has(row.id);
                      const h = headline(row);
                      const day = formatDate(row.occurredAt, "long");
                      const showDay = day !== lastDay;
                      lastDay = day;
                      const fields = isOpen ? fieldChanges(row, refs, currency) : [];
                      return (
                        <Fragment key={row.id}>
                          {showDay ? (
                            <tr className="bg-surface-2/70">
                              <td colSpan={5} className="px-5 py-1.5 text-[11.5px] font-medium uppercase tracking-[0.06em] text-faint">{day}</td>
                            </tr>
                          ) : null}
                          <Tr className="cursor-pointer align-top" onClick={() => toggle(row.id)} aria-expanded={isOpen}>
                            <Td className="text-faint">
                              {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                            </Td>
                            <Td className="whitespace-nowrap text-[12.5px] text-muted" title={formatDateTime(row.occurredAt)}>
                              {new Date(row.occurredAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                            </Td>
                            <Td>
                              <p className="truncate text-[13px] font-medium">{actorName(row)}</p>
                              {row.actor?.email ? <p className="truncate text-[11.5px] text-faint">{row.actor.email}</p> : null}
                            </Td>
                            <Td>
                              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px]">
                                <Badge tone={ACTION_TONE[h.verb] ?? (row.action === "UPDATE" ? "info" : "neutral")}>{h.verb}</Badge>
                                <span className="text-muted">{h.type}</span>
                                {h.record ? <span className="font-medium">{h.record}</span> : null}
                              </div>
                            </Td>
                            <Td className="hidden max-w-[380px] lg:table-cell">
                              <p className="truncate text-[12px] text-muted">{changeText(row, refs, currency, 3) || "—"}</p>
                            </Td>
                          </Tr>
                          {isOpen ? (
                            <tr className="bg-surface-2/40">
                              <td />
                              <td colSpan={4} className="px-3 pb-4 pt-1">
                                <div className="space-y-3 rounded-lg border border-line bg-surface p-4">
                                  <p className="text-[12.5px] text-muted">
                                    <span className="font-medium text-foreground">{actorName(row)}</span>{" "}
                                    {h.verb.toLowerCase()} {h.type} {h.record ? <span className="font-medium text-foreground">{h.record}</span> : null} on{" "}
                                    {formatDateTime(row.occurredAt)}.
                                  </p>
                                  {fields.length ? (
                                    <table className="w-full text-[12.5px]">
                                      <thead>
                                        <tr className="border-b border-line text-left text-[11px] uppercase tracking-[0.05em] text-faint">
                                          <th className="w-1/4 py-1.5 pr-3 font-medium">Field</th>
                                          {row.action !== "INSERT" ? <th className="py-1.5 pr-3 font-medium">{row.action === "DELETE" ? "Value when deleted" : "Before"}</th> : null}
                                          {row.action !== "DELETE" ? <th className="py-1.5 font-medium">{row.action === "INSERT" ? "Value" : "After"}</th> : null}
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {fields.map((f) => (
                                          <tr key={f.column} className="border-b border-line/60 last:border-0 align-top">
                                            <td className="py-1.5 pr-3 text-muted">{f.label}</td>
                                            {row.action !== "INSERT" ? (
                                              <td className={cn("break-words py-1.5 pr-3", row.action === "UPDATE" && "text-danger line-through decoration-danger/40")}>{f.before}</td>
                                            ) : null}
                                            {row.action !== "DELETE" ? (
                                              <td className={cn("break-words py-1.5", row.action === "UPDATE" && "font-medium text-success")}>{f.after}</td>
                                            ) : null}
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  ) : (
                                    <p className="text-[12.5px] text-faint">No readable fields changed.</p>
                                  )}
                                  <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3 text-[11.5px] text-faint">
                                    {row.recordId && !filters.recordId ? (
                                      <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); showHistory(row); }}>
                                        <History className="size-3.5" /> Full history of this {h.type}
                                      </Button>
                                    ) : null}
                                    <span>Entry <span className="font-mono">{row.id}</span></span>
                                    {row.recordId ? <span>Record <span className="font-mono">{row.recordId}</span></span> : null}
                                    <details className="w-full" onClick={(e) => e.stopPropagation()}>
                                      <summary className="cursor-pointer select-none">Raw data as stored</summary>
                                      <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-surface-2 p-2.5 font-mono text-[10.5px] leading-5 text-muted">{JSON.stringify(row.changes, null, 2)}</pre>
                                    </details>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      );
                    })}
                {!list.isLoading && rows.length === 0 ? (
                  <TableEmpty colSpan={5}>{filtered ? "No audit entries match these filters." : "No changes recorded yet."}</TableEmpty>
                ) : null}
              </TBody>
            </Table>
          </TableWrap>
        )}

        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} noun="entries" />
      </Card>
    </div>
  );
}
