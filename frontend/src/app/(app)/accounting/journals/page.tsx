"use client";

import { useMemo, useState } from "react";
import { BookOpen, CheckCircle2, FileClock, MoreHorizontal, Plus, RotateCcw } from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { useOpenFromQuery } from "@/lib/hooks/use-open-from-query";
import { journalsApi } from "@/lib/api/endpoints";
import { query } from "@/lib/api/client";
import type { JournalListItem, Paged } from "@/lib/api/types";
import { formatDate, formatMoney, parseMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, Menu, MenuItem, PageHeader, SearchInput, Skeleton } from "@/components/ui/misc";
import { Select } from "@/components/ui/input";
import { Table, TBody, Td, Th, THead, Tr, TableEmpty } from "@/components/ui/table";
import { JournalSourceBadge, JournalStatusBadge } from "@/components/finance/status";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { JournalModal } from "@/components/finance/journal-modal";
import { JournalDetailModal } from "@/components/finance/journal-detail-modal";

const PAGE_SIZE = 25;

export default function JournalsPage() {
  const { organisation, entity, currency, can, ready } = useOrg();
  const toast = useToast();
  const entityId = entity?.id ?? null;
  const [newOpen, closeNew, setNewOpen] = useOpenFromQuery();
  const [detailId, setDetailId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [search, setSearch] = useState("");

  const path = entityId
    ? `/legal-entities/${entityId}/journals${query({ status, from, to, page, pageSize: PAGE_SIZE })}`
    : null;
  const list = useApi<Paged<JournalListItem>>(entityId ? path : null);
  const drafts = useApi<Paged<JournalListItem>>(
    entityId && can("accounting.view")
      ? `/legal-entities/${entityId}/journals?status=DRAFT&pageSize=1`
      : null,
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list.data?.items ?? []).filter(
      (row) =>
        !needle ||
        row.description.toLowerCase().includes(needle) ||
        (row.number ?? "").toLowerCase().includes(needle) ||
        (row.reference ?? "").toLowerCase().includes(needle),
    );
  }, [list.data, search]);

  const totals = useMemo(() => {
    const items = list.data?.items ?? [];
    return {
      posted: items.filter((row) => row.status === "POSTED").reduce((sum, row) => sum + parseMoney(row.total), 0),
      all: items.reduce((sum, row) => sum + parseMoney(row.total), 0),
    };
  }, [list.data]);

  if (!ready) return <NoCompany />;

  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  async function post(row: JournalListItem) {
    if (!organisation || !entity) return;
    try {
      await journalsApi.post(organisation.id, entity.id, row.id);
      toast.success("Journal posted", row.description);
      await list.mutate();
      await drafts.mutate();
    } catch (caught) {
      toast.error("Could not post", errorMessage(caught));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Journals"
        description="Every double-entry journal in the ledger — manual, system and reversals."
        actions={
          can("accounting.manage") || can("journals.post") ? (
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <Plus className="size-3.5" />
              New journal
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard label="Entries" icon={<BookOpen />} tone="primary" value={total} hint="Matching the current filters" />
        <StatCard label="Posted value" icon={<CheckCircle2 />} tone="success" value={formatMoney(totals.posted, currency)} hint="Posted entries in this list" />
        <StatCard
          label="Drafts waiting"
          icon={<FileClock />}
          tone={(drafts.data?.total ?? 0) > 0 ? "warning" : "neutral"}
          value={drafts.data?.total ?? 0}
          valueTone={(drafts.data?.total ?? 0) > 0 ? "warning" : undefined}
          hint={(drafts.data?.total ?? 0) > 0 ? "Not in the ledger until posted" : "Nothing waiting"}
        />
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-center gap-2 pb-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Search description, number or reference" className="min-w-56 flex-1 sm:max-w-xs" />
          <Select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Status" className="w-auto">
            <option value="">All statuses</option>
            <option value="POSTED">Posted</option>
            <option value="DRAFT">Draft</option>
          </Select>
          <div className="flex items-center gap-1.5 text-[12px] text-muted">
            <input type="date" value={from} onChange={(event) => { setFrom(event.target.value); setPage(1); }} className="h-8 rounded-lg border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none" />
            <span className="text-faint">to</span>
            <input type="date" value={to} onChange={(event) => { setTo(event.target.value); setPage(1); }} className="h-8 rounded-lg border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none" />
          </div>
        </CardBody>

        {list.error ? (
          <div className="px-5 pb-5"><ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} /></div>
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Date</Th>
                <Th>Journal</Th>
                <Th>Source</Th>
                <Th numeric>Amount</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </THead>
            <TBody>
              {list.isLoading && !list.data
                ? Array.from({ length: 6 }).map((_, index) => (
                    <Tr key={index}><Td colSpan={6}><Skeleton className="h-5 w-full" /></Td></Tr>
                  ))
                : rows.map((row) => (
                    <Tr key={row.id} className="cursor-pointer" onClick={() => setDetailId(row.id)}>
                      <Td className="whitespace-nowrap text-[12px] text-muted">{formatDate(row.entryDate)}</Td>
                      <Td>
                        <div className="flex items-center gap-2">
                          {row.number ? <span className="font-mono text-[11px] text-faint">#{row.number}</span> : null}
                          <span className="max-w-[300px] truncate text-[13px] font-medium">{row.description}</span>
                          {row.isReversal ? <span className="text-[10px] uppercase tracking-wide text-accent">Reversal</span> : null}
                          {row.isReversed ? <span className="text-[10px] uppercase tracking-wide text-faint">Reversed</span> : null}
                        </div>
                        {row.reference ? <p className="text-[11px] text-faint">Ref {row.reference}</p> : null}
                      </Td>
                      <Td><JournalSourceBadge source={row.source} /></Td>
                      <Td numeric>{formatMoney(row.total, currency)}</Td>
                      <Td><JournalStatusBadge status={row.status} /></Td>
                      <Td onClick={(event) => event.stopPropagation()}>
                        <Menu trigger={<button className="rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-foreground" aria-label="Journal actions"><MoreHorizontal className="size-4" /></button>}>
                          <MenuItem onClick={() => setDetailId(row.id)}>View journal</MenuItem>
                          {row.status === "DRAFT" && can("journals.post") ? (
                            <MenuItem icon={<CheckCircle2 className="size-3.5" />} onClick={() => void post(row)}>Post journal</MenuItem>
                          ) : null}
                          {row.status === "POSTED" && can("journals.post") ? (
                            <MenuItem icon={<RotateCcw className="size-3.5" />} onClick={() => setDetailId(row.id)}>Reverse…</MenuItem>
                          ) : null}
                        </Menu>
                      </Td>
                    </Tr>
                  ))}
              {!list.isLoading && rows.length === 0 ? (
                <TableEmpty colSpan={6}>No journals match this view.</TableEmpty>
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

      {!list.isLoading && total === 0 && !status && !from && !to ? (
        <Card>
          <EmptyState
            icon={<BookOpen className="size-5" />}
            title="No journals yet"
            description="Transactions, invoices and payments post here automatically. You can also write a manual journal."
            action={(can("accounting.manage") || can("journals.post")) ? <Button variant="primary" onClick={() => setNewOpen(true)}><Plus className="size-3.5" />New journal</Button> : undefined}
          />
        </Card>
      ) : null}

      <JournalModal open={newOpen} onClose={closeNew} onSaved={() => { void list.mutate(); void drafts.mutate(); }} />
      <JournalDetailModal
        journalId={detailId}
        onClose={() => setDetailId(null)}
        onChanged={() => { void list.mutate(); void drafts.mutate(); }}
      />
    </div>
  );
}
