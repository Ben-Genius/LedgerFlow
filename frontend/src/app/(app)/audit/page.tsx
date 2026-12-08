"use client";

import { Fragment, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Database,
  History,
  RotateCcw,
  ScrollText,
  ShieldCheck,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { query } from "@/lib/api/client";
import type { AuditLog, Paged } from "@/lib/api/types";
import { formatDateTime, timeAgo } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, PageHeader, SearchInput, Skeleton } from "@/components/ui/misc";
import { Select } from "@/components/ui/input";
import { Table, TBody, Td, Th, THead, Tr, TableEmpty } from "@/components/ui/table";
import { NoCompany, ErrorBlock } from "@/components/finance/states";

const PAGE_SIZE = 30;

const TABLES = [
  { value: "", label: "All tables" },
  { value: "journal_entries", label: "Journals" },
  { value: "journal_lines", label: "Journal lines" },
  { value: "transactions", label: "Transactions" },
  { value: "financial_accounts", label: "Bank accounts" },
  { value: "chart_of_accounts", label: "Chart of accounts" },
  { value: "invoices", label: "Invoices & bills" },
  { value: "invoice_lines", label: "Invoice lines" },
  { value: "invoice_payments", label: "Payments" },
  { value: "contacts", label: "Contacts" },
  { value: "legal_entities", label: "Companies" },
];

const TABLE_LABELS = Object.fromEntries(TABLES.filter((item) => item.value).map((item) => [item.value, item.label]));

const ACTION_TONES: Record<string, BadgeTone> = {
  INSERT: "success",
  UPDATE: "info",
  DELETE: "danger",
};

function summarize(changes: unknown): string {
  if (!changes || typeof changes !== "object") return "—";
  const record = changes as Record<string, unknown>;
  const keys = Object.keys(record);
  if (keys.length === 0) return "—";
  const parts = keys.slice(0, 3).map((key) => {
    const value = record[key];
    if (value && typeof value === "object" && "from" in (value as object)) {
      const pair = value as { from: unknown; to: unknown };
      return `${key}: ${JSON.stringify(pair.from)} → ${JSON.stringify(pair.to)}`;
    }
    return `${key}: ${JSON.stringify(value)}`;
  });
  return parts.join(" · ") + (keys.length > 3 ? ` · +${keys.length - 3} more` : "");
}

export default function AuditPage() {
  const { organisation, entity, can, ready } = useOrg();
  const entityId = entity?.id ?? null;
  const [page, setPage] = useState(1);
  const [tableName, setTableName] = useState("");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const list = useApi<Paged<AuditLog>>(
    organisation && can("audit.view")
      ? `/audit-logs${query({
          legalEntityId: entityId,
          tableName,
          page,
          pageSize: PAGE_SIZE,
        })}`
      : null,
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list.data?.items ?? []).filter(
      (row) =>
        !needle ||
        row.tableName.toLowerCase().includes(needle) ||
        (row.recordId ?? "").toLowerCase().includes(needle) ||
        (row.actorUserId ?? "").toLowerCase().includes(needle) ||
        JSON.stringify(row.changes ?? "").toLowerCase().includes(needle),
    );
  }, [list.data, search]);

  if (!ready) return <NoCompany />;

  if (!can("audit.view")) {
    return (
      <div className="space-y-5">
        <PageHeader title="Audit log" description="An append-only history of every change." />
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
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Audit log"
        description="Every insert, update and delete, written by the database. Read-only and append-only."
        actions={
          <Badge tone="success" dot>
            <ShieldCheck className="mr-1 size-3" /> Append-only
          </Badge>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-primary-soft text-primary"><ScrollText className="size-4" /></span>
            <div><p className="text-[11px] uppercase tracking-[0.06em] text-faint">Entries</p><p className="money text-[18px] font-semibold">{total}</p></div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-info-soft text-info"><Database className="size-4" /></span>
            <div><p className="text-[11px] uppercase tracking-[0.06em] text-faint">Tables watched</p><p className="money text-[18px] font-semibold">{new Set(rows.map((row) => row.tableName)).size || "—"}</p></div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-surface-2 text-muted"><History className="size-4" /></span>
            <div><p className="text-[11px] uppercase tracking-[0.06em] text-faint">Latest</p><p className="text-[13px] font-medium">{rows[0] ? timeAgo(rows[0].occurredAt) : "—"}</p></div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-center gap-2 pb-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search record, actor or change" className="min-w-56 flex-1 sm:max-w-xs" />
          <Select
            value={tableName}
            onChange={(event) => { setTableName(event.target.value); setPage(1); }}
            aria-label="Table"
            className="w-auto min-w-40"
          >
            {TABLES.map((item) => (
              <option key={item.value} value={item.value}>{item.label}</option>
            ))}
          </Select>
          {(tableName || search || entityId) ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => { setTableName(""); setSearch(""); }}
            >
              <RotateCcw className="size-3.5" /> Reset
            </Button>
          ) : null}
          <span className="ml-auto text-[11.5px] text-faint">
            {entityId ? "Filtered to this company" : "All companies"}
          </span>
        </CardBody>

        {list.error ? (
          <div className="px-5 pb-5"><ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} /></div>
        ) : (
          <Table>
            <THead>
              <tr>
                <Th className="w-8" />
                <Th>When</Th>
                <Th>Action</Th>
                <Th>Table</Th>
                <Th>Record</Th>
                <Th>Summary</Th>
              </tr>
            </THead>
            <TBody>
              {list.isLoading && !list.data
                ? Array.from({ length: 7 }).map((_, index) => (
                    <Tr key={index}><Td colSpan={6}><Skeleton className="h-5 w-full" /></Td></Tr>
                  ))
                : rows.map((row) => {
                    const isOpen = expanded.has(row.id);
                    return (
                      <Fragment key={row.id}>
                        <Tr
                          className="cursor-pointer align-top"
                          onClick={() => toggle(row.id)}
                        >
                          <Td className="text-faint">
                            {isOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
                          </Td>
                          <Td className="whitespace-nowrap text-[12px] text-muted">
                            {formatDateTime(row.occurredAt)}
                            <span className="block text-[10.5px] text-faint">{timeAgo(row.occurredAt)}</span>
                          </Td>
                          <Td>
                            <Badge tone={ACTION_TONES[row.action] ?? "neutral"}>{row.action}</Badge>
                          </Td>
                          <Td className="whitespace-nowrap text-[12px] text-muted">
                            {TABLE_LABELS[row.tableName] ?? row.tableName}
                          </Td>
                          <Td className="max-w-[150px] truncate font-mono text-[10.5px] text-faint">{row.recordId ?? "—"}</Td>
                          <Td className="max-w-[360px]">
                            <p className="truncate text-[11.5px] text-muted">{summarize(row.changes)}</p>
                          </Td>
                        </Tr>
                        {isOpen ? (
                          <tr className="bg-surface-2/50">
                            <td />
                            <td colSpan={5} className="px-3 pb-3 pt-1">
                              <div className="rounded-[4px] border border-line bg-surface p-3">
                                <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] text-faint">
                                  <span>Actor</span>
                                  <span className="font-mono text-[10.5px] text-muted">{row.actorUserId ?? "system"}</span>
                                  <span className="text-line-strong">·</span>
                                  <span>Legal entity</span>
                                  <span className="font-mono text-[10.5px] text-muted">{row.legalEntityId ?? "—"}</span>
                                </div>
                                <pre className="max-h-64 overflow-auto rounded-[4px] bg-surface-2 p-2.5 font-mono text-[10.5px] leading-5 text-muted">
{JSON.stringify(row.changes, null, 2)}
                                </pre>
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
              {!list.isLoading && rows.length === 0 ? (
                <TableEmpty colSpan={6}>
                  {search || tableName ? "No audit entries match these filters." : "No audit entries yet."}
                </TableEmpty>
              ) : null}
            </TBody>
          </Table>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-[12px] text-muted">
          <span>{total === 0 ? "No results" : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}`}</span>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <span className="px-2 text-faint">Page {page} of {pages}</span>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
