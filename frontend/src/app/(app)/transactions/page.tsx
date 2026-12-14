"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  FileClock,
  FileUp,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  XCircle,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { useOpenFromQuery } from "@/lib/hooks/use-open-from-query";
import { transactionsApi } from "@/lib/api/endpoints";
import { query } from "@/lib/api/client";
import type { FinancialAccount, Paged, Transaction } from "@/lib/api/types";
import { formatDate, formatDateTime, formatMoney, parseMoney, todayIso } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { IconDisc, StatCard, Toolbar } from "@/components/ui/stat-card";
import { EmptyState, Menu, MenuItem, Money, PageHeader, SearchInput, Skeleton } from "@/components/ui/misc";
import { Select, Field, inputClass as sharedInputClass } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Table, TableWrap, TBody, Td, Th, THead, Tr, TableEmpty, Pagination } from "@/components/ui/table";
import { TransactionStatusBadge } from "@/components/finance/status";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { TransactionModal } from "@/components/finance/transaction-modal";
import { cn } from "@/lib/utils";
import { SearchSelect } from "@/components/ui/search-select";

const PAGE_SIZE = 25;

export default function TransactionsPage() {
  const { organisation, entity, currency, can, ready } = useOrg();
  const toast = useToast();
  const router = useRouter();
  const entityId = entity?.id ?? null;
  const [newOpen, closeNew, setNewOpen] = useOpenFromQuery();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [accountId, setAccountId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState<Transaction | null>(null);
  const [voidTarget, setVoidTarget] = useState<Transaction | null>(null);
  const [voidReason, setVoidReason] = useState("");
  const [voidDate, setVoidDate] = useState(todayIso());
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  /** A draft to edit, or a posted transaction to correct. */
  const [editTarget, setEditTarget] = useState<Transaction | null>(null);
  const [busy, setBusy] = useState(false);
  /** Ids ticked in the table; only drafts can be ticked, since only drafts can be deleted. */
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const accounts = useApi<FinancialAccount[]>(
    entityId && can("accounts.view") ? `/legal-entities/${entityId}/financial-accounts` : null,
  );

  const path = entityId
    ? `/legal-entities/${entityId}/transactions${query({
        type,
        status,
        financialAccountId: accountId,
        from,
        to,
        page,
        pageSize: PAGE_SIZE,
      })}`
    : null;
  const list = useApi<Paged<Transaction>>(entityId ? path : null);
  // Entries recorded but not yet in the ledger, across every page.
  const drafts = useApi<Paged<Transaction>>(
    entityId ? `/legal-entities/${entityId}/transactions?status=DRAFT&pageSize=1` : null,
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list.data?.items ?? []).filter(
      (tx) =>
        !needle ||
        tx.description.toLowerCase().includes(needle) ||
        (tx.counterparty ?? "").toLowerCase().includes(needle) ||
        (tx.reference ?? "").toLowerCase().includes(needle),
    );
  }, [list.data, search]);

  const totals = useMemo(() => {
    const items = (list.data?.items ?? []).filter((tx) => tx.status === "POSTED" && tx.type !== "TRANSFER");
    return {
      income: items.filter((tx) => tx.type === "INCOME").reduce((s, tx) => s + parseMoney(tx.amount), 0),
      expense: items.filter((tx) => tx.type === "EXPENSE").reduce((s, tx) => s + parseMoney(tx.amount), 0),
    };
  }, [list.data]);

  // Only ticks on rows still shown count, so paging or filtering never deletes hidden rows.
  const selectable = rows.filter((tx) => tx.status === "DRAFT");
  const pickedRows = selectable.filter((tx) => picked.has(tx.id));
  const allPicked = selectable.length > 0 && pickedRows.length === selectable.length;

  if (!ready) return <NoCompany />;

  const canCreate = can("transactions.create");
  const canPost = can("transactions.post");
  // Ticked drafts can be deleted (create) or posted (post).
  const canSelect = canCreate || canPost;
  const total = list.data?.total ?? 0;

  const resetFilters = () => {
    setType("");
    setStatus("");
    setAccountId("");
    setFrom("");
    setTo("");
    setPage(1);
  };

  async function postTx(tx: Transaction) {
    if (!organisation || !entity) return;
    setBusy(true);
    setActionError(null);
    try {
      await transactionsApi.post(organisation.id, entity.id, tx.id);
      toast.success("Transaction posted", tx.description);
      await list.mutate();
      setSelected(null);
    } catch (caught) {
      toast.error("Could not post", errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function voidTx() {
    if (!organisation || !entity || !voidTarget) return;
    if (voidReason.trim().length < 1) {
      setActionError("Say why the transaction is being voided.");
      return;
    }
    setBusy(true);
    setActionError(null);
    try {
      await transactionsApi.void(organisation.id, entity.id, voidTarget.id, {
        reason: voidReason.trim(),
        date: voidDate || undefined,
      });
      toast.success("Transaction voided", voidReason.trim());
      setVoidTarget(null);
      setVoidReason("");
      setSelected(null);
      await list.mutate();
    } catch (caught) {
      setActionError(errorMessage(caught, "Could not void the transaction."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteTx() {
    if (!organisation || !entity || !deleteTarget) return;
    setBusy(true);
    try {
      await transactionsApi.remove(organisation.id, entity.id, deleteTarget.id);
      toast.success("Draft deleted");
      setDeleteTarget(null);
      setSelected(null);
      await list.mutate();
    } catch (caught) {
      toast.error("Could not delete", errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  function togglePick(id: string) {
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setPicked(allPicked ? new Set() : new Set(selectable.map((tx) => tx.id)));
  }

  async function postPicked() {
    if (!organisation || !entity || pickedRows.length === 0) return;
    setBusy(true);
    try {
      const result = await transactionsApi.postMany(organisation.id, entity.id, pickedRows.map((tx) => tx.id));
      const notes = [
        result.skipped.length ? `${result.skipped.length} skipped — ${[...new Set(result.skipped.map((s) => s.reason))].join(", ")}` : "",
        result.notDrafts ? `${result.notDrafts} no longer drafts` : "",
      ].filter(Boolean).join(" · ");
      if (result.posted > 0) toast.success(`${result.posted} transaction${result.posted === 1 ? "" : "s"} posted`, notes || undefined);
      else toast.error("Nothing posted", notes || undefined);
      // Keep ticks only on drafts that were skipped, so they can be dealt with.
      setPicked(new Set(result.skipped.map((s) => s.id)));
      await Promise.all([list.mutate(), drafts.mutate()]);
    } catch (caught) {
      toast.error("Could not post", errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  async function deleteMany() {
    if (!organisation || !entity || pickedRows.length === 0) return;
    setBusy(true);
    try {
      const result = await transactionsApi.removeMany(organisation.id, entity.id, pickedRows.map((tx) => tx.id));
      toast.success(
        `${result.deleted} draft${result.deleted === 1 ? "" : "s"} deleted`,
        result.notDrafts ? `${result.notDrafts} skipped — no longer drafts` : undefined,
      );
      setPicked(new Set());
      setBulkDeleteOpen(false);
      await Promise.all([list.mutate(), drafts.mutate()]);
    } catch (caught) {
      toast.error("Could not delete", errorMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  const filtered = Boolean(type || status || accountId || from || to || search);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transactions"
        description="Every movement of money through your bank, cash and mobile money accounts."
        actions={
          canCreate ? (
            <>
              {can("imports.manage") ? (
                <Button variant="secondary" onClick={() => router.push("/transactions/import")}>
                  <FileUp className="size-3.5" />
                  Import
                </Button>
              ) : null}
              <Button variant="primary" onClick={() => setNewOpen(true)}>
                <Plus className="size-3.5" />
                New entry
              </Button>
            </>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Money in" icon={<ArrowDownLeft />} tone="primary" value={formatMoney(totals.income, currency)} hint="Posted, in this list" />
        <StatCard label="Money out" icon={<ArrowUpRight />} tone="accent" value={formatMoney(totals.expense, currency)} hint="Posted, in this list" />
        <StatCard
          label="Net movement"
          icon={<ArrowLeftRight />}
          value={formatMoney(totals.income - totals.expense, currency)}
          valueTone={totals.income - totals.expense >= 0 ? "success" : "danger"}
          hint="Money in less money out"
        />
        <button
          type="button"
          onClick={() => { setStatus("DRAFT"); setPage(1); }}
          className="text-left focus-visible:outline-offset-4"
          aria-label="Show drafts to post"
        >
          <StatCard
            label="Drafts to post"
            icon={<FileClock />}
            tone={(drafts.data?.total ?? 0) > 0 ? "warning" : "neutral"}
            value={drafts.data?.total ?? 0}
            valueTone={(drafts.data?.total ?? 0) > 0 ? "warning" : undefined}
            hint={(drafts.data?.total ?? 0) > 0 ? "Not in the ledger yet · show them" : "Everything is posted"}
            className="h-full transition-shadow hover:shadow-pop"
          />
        </button>
      </div>

      <Card className="overflow-hidden">
        <Toolbar
          end={
            <div className="flex items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] text-muted">
              <CalendarRange className="size-4 text-faint" />
              <input
                type="date"
                aria-label="From date"
                value={from}
                onChange={(event) => { setFrom(event.target.value); setPage(1); }}
                className="h-10 bg-transparent text-[13px] text-foreground focus:outline-none"
              />
              <span className="text-faint">–</span>
              <input
                type="date"
                aria-label="To date"
                value={to}
                onChange={(event) => { setTo(event.target.value); setPage(1); }}
                className="h-10 bg-transparent text-[13px] text-foreground focus:outline-none"
              />
            </div>
          }
        >
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search description, counterparty or reference"
            className="min-w-56 flex-1 sm:max-w-xs"
          />
          <Select value={type} onChange={(event) => { setType(event.target.value); setPage(1); }} aria-label="Type" className="w-auto min-w-32">
            <option value="">All types</option>
            <option value="INCOME">Money in</option>
            <option value="EXPENSE">Money out</option>
            <option value="TRANSFER">Transfers</option>
          </Select>
          <Select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} aria-label="Status" className="w-auto min-w-32">
            <option value="">All statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="POSTED">Posted</option>
            <option value="VOIDED">Voided</option>
          </Select>
          <div className="w-full sm:w-48">
            <SearchSelect
              value={accountId}
              onChange={(next) => { setAccountId(next); setPage(1); }}
              aria-label="Account"
              placeholder="All accounts"
              searchPlaceholder="Search accounts"
              options={[
                { value: "", label: "All accounts" },
                ...(accounts.data ?? []).map((account) => ({ value: account.id, label: account.name })),
              ]}
            />
          </div>
          {filtered ? (
            <Button size="sm" variant="ghost" onClick={resetFilters}>
              <RotateCcw className="size-3.5" />
              Reset
            </Button>
          ) : null}
        </Toolbar>

        {canSelect && pickedRows.length > 0 ? (
          <div className="flex flex-wrap items-center gap-3 border-y border-line bg-surface-2 px-5 py-2.5 text-[13px]">
            <span className="font-medium">
              {pickedRows.length} draft{pickedRows.length === 1 ? "" : "s"} selected
            </span>
            <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
            <div className="ml-auto flex items-center gap-2">
              {canPost ? (
                <Button size="sm" variant="primary" loading={busy} onClick={() => void postPicked()}>
                  <CheckCircle2 className="size-3.5" />
                  Post selected
                </Button>
              ) : null}
              {canCreate ? (
                <Button size="sm" variant="danger" disabled={busy} onClick={() => setBulkDeleteOpen(true)}>
                  <Trash2 className="size-3.5" />
                  Delete selected
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {list.error ? (
          <div className="px-5 pb-5">
            <ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} />
          </div>
        ) : (
          <TableWrap>
          <Table>
            <THead>
              <tr>
                {canSelect ? (
                  <Th className="w-10 pr-0">
                    <input
                      type="checkbox"
                      aria-label="Select every draft shown"
                      title={selectable.length ? "Select every draft shown" : "No drafts to select"}
                      className="size-4 accent-[var(--primary)]"
                      checked={allPicked}
                      ref={(el) => {
                        if (el) el.indeterminate = pickedRows.length > 0 && !allPicked;
                      }}
                      disabled={selectable.length === 0}
                      onChange={toggleAll}
                    />
                  </Th>
                ) : null}
                <Th className="hidden sm:table-cell">Date</Th>
                <Th>Description</Th>
                <Th className="hidden md:table-cell">Account</Th>
                <Th className="hidden xl:table-cell">Category</Th>
                <Th numeric>Amount</Th>
                <Th className="hidden sm:table-cell">Status</Th>
                <Th className="hidden sm:table-cell" />
              </tr>
            </THead>
            <TBody>
              {list.isLoading && !list.data
                ? Array.from({ length: 6 }).map((_, index) => (
                    <Tr key={index}>
                      <Td colSpan={canSelect ? 8 : 7}>
                        <Skeleton className="h-5 w-full" />
                      </Td>
                    </Tr>
                  ))
                : rows.map((tx) => (
                    <Tr
                      key={tx.id}
                      className={cn("cursor-pointer", picked.has(tx.id) && tx.status === "DRAFT" && "bg-primary/5")}
                      onClick={() => setSelected(tx)}
                    >
                      {canSelect ? (
                        <Td className="w-10 pr-0" onClick={(event) => event.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select ${tx.description}`}
                            title={tx.status === "DRAFT" ? undefined : "Only drafts can be selected"}
                            className="size-4 accent-[var(--primary)] disabled:opacity-40"
                            checked={tx.status === "DRAFT" && picked.has(tx.id)}
                            disabled={tx.status !== "DRAFT"}
                            onChange={() => togglePick(tx.id)}
                          />
                        </Td>
                      ) : null}
                      <Td className="hidden whitespace-nowrap text-[13px] text-muted sm:table-cell">{formatDate(tx.transactionDate)}</Td>
                      <Td>
                        <div className="flex items-center gap-3">
                          <IconDisc tone={tx.type === "INCOME" ? "primary" : tx.type === "EXPENSE" ? "accent" : "neutral"}>
                            {tx.type === "INCOME" ? <ArrowDownLeft /> : tx.type === "EXPENSE" ? <ArrowUpRight /> : <ArrowLeftRight />}
                          </IconDisc>
                          <div className="min-w-0">
                            <div className="max-w-[150px] truncate text-[13.5px] sm:max-w-[240px] font-medium">{tx.description}</div>
                            <div className="max-w-[150px] truncate text-[12px] sm:max-w-[240px] text-faint">
                              <span className="sm:hidden">{formatDate(tx.transactionDate)} · </span>
                              {tx.counterparty || tx.reference || tx.type.charAt(0) + tx.type.slice(1).toLowerCase()}
                            </div>
                          </div>
                        </div>
                      </Td>
                      <Td className="hidden whitespace-nowrap text-[13px] text-muted md:table-cell">{tx.financialAccount.name}</Td>
                      <Td className="hidden max-w-[180px] truncate text-[13px] text-muted xl:table-cell">
                        {tx.type === "TRANSFER"
                          ? `→ ${tx.toFinancialAccount?.name ?? "—"}`
                          : tx.categoryAccount
                            ? `${tx.categoryAccount.code} · ${tx.categoryAccount.name}`
                            : "—"}
                      </Td>
                      <Td numeric className={cn("whitespace-nowrap font-medium", tx.type === "INCOME" ? "text-success" : "text-foreground")}>
                        <Money value={tx.amount} currency={currency} />
                        {/* Phones: status under the amount; row actions live in the detail drawer. */}
                        <div className="mt-1 sm:hidden">
                          <TransactionStatusBadge status={tx.status} />
                        </div>
                      </Td>
                      <Td className="hidden sm:table-cell"><TransactionStatusBadge status={tx.status} /></Td>
                      <Td className="hidden sm:table-cell" onClick={(event) => event.stopPropagation()}>
                        <Menu
                          trigger={
                            <button className="rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-foreground" aria-label="Actions">
                              <MoreHorizontal className="size-4" />
                            </button>
                          }
                        >
                          <MenuItem onClick={() => setSelected(tx)}>View details</MenuItem>
                          {canCreate && tx.status === "DRAFT" ? (
                            <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => setEditTarget(tx)}>Edit draft</MenuItem>
                          ) : null}
                          {canCreate && canPost && tx.status === "POSTED" ? (
                            <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => setEditTarget(tx)}>Correct…</MenuItem>
                          ) : null}
                          {canPost && tx.status === "DRAFT" ? (
                            <MenuItem icon={<CheckCircle2 className="size-3.5" />} onClick={() => void postTx(tx)}>Post transaction</MenuItem>
                          ) : null}
                          {canPost && tx.status === "POSTED" ? (
                            <MenuItem icon={<XCircle className="size-3.5" />} danger onClick={() => { setVoidTarget(tx); setVoidReason(""); setVoidDate(tx.transactionDate); setActionError(null); }}>
                              Void transaction
                            </MenuItem>
                          ) : null}
                          {tx.status === "DRAFT" ? (
                            <MenuItem icon={<Trash2 className="size-3.5" />} danger onClick={() => setDeleteTarget(tx)}>Delete draft</MenuItem>
                          ) : null}
                        </Menu>
                      </Td>
                    </Tr>
                  ))}
              {!list.isLoading && rows.length === 0 ? (
                <TableEmpty colSpan={canSelect ? 8 : 7}>
                  {filtered ? "No transactions match these filters." : "No transactions yet — record your first entry."}
                </TableEmpty>
              ) : null}
            </TBody>
          </Table>
          </TableWrap>
        )}

        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} noun="transactions" />
      </Card>

      {!list.isLoading && !list.data?.items.length && !filtered && canCreate ? (
        <Card>
          <EmptyState
            icon={<ArrowLeftRight className="size-5" />}
            title="Your ledger is quiet"
            description="Record money in, money out, or move funds between accounts. Each entry posts a balanced journal."
            action={<Button variant="primary" onClick={() => setNewOpen(true)}><Plus className="size-3.5" />Record a transaction</Button>}
          />
        </Card>
      ) : null}

      <TransactionModal open={newOpen} onClose={closeNew} onSaved={() => list.mutate()} />
      {/* Mounted per transaction, so the form starts from its values. */}
      {editTarget ? (
        <TransactionModal
          key={editTarget.id}
          open
          transaction={editTarget}
          onClose={() => setEditTarget(null)}
          onSaved={(saved) => {
            void list.mutate();
            setSelected((current) => (current ? saved : current));
          }}
        />
      ) : null}

      {/* Detail */}
      <Modal
        open={Boolean(selected)}
        variant="drawer"
        size="lg"
        onClose={() => setSelected(null)}
        title={selected?.description}
        description={selected ? `${formatDate(selected.transactionDate)} · ${selected.type.charAt(0) + selected.type.slice(1).toLowerCase()}` : undefined}
        footer={
          selected ? (
            <>
              {canPost && selected.status === "DRAFT" ? (
                <Button variant="primary" loading={busy} onClick={() => postTx(selected)}>
                  <CheckCircle2 className="size-3.5" /> Post
                </Button>
              ) : null}
              {canCreate && (selected.status === "DRAFT" || (canPost && selected.status === "POSTED")) ? (
                <Button variant="secondary" onClick={() => setEditTarget(selected)}>
                  <Pencil className="size-3.5" /> {selected.status === "DRAFT" ? "Edit" : "Correct"}
                </Button>
              ) : null}
              {canPost && selected.status === "POSTED" ? (
                <Button variant="danger" onClick={() => { setVoidTarget(selected); setVoidReason(""); setVoidDate(selected.transactionDate); setActionError(null); }}>
                  <XCircle className="size-3.5" /> Void
                </Button>
              ) : null}
              <Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>
            </>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-line bg-surface-2 px-4 py-3">
              <div>
                <p className="text-[11px] uppercase tracking-[0.07em] text-faint">Amount</p>
                <p className="money mt-0.5 text-[24px] font-semibold tracking-[-0.02em]">{formatMoney(selected.amount, currency)}</p>
              </div>
              <TransactionStatusBadge status={selected.status} />
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-[13px]">
              {[
                ["Account", selected.financialAccount.name],
                ["Category", selected.categoryAccount ? `${selected.categoryAccount.code} · ${selected.categoryAccount.name}` : selected.toFinancialAccount ? `→ ${selected.toFinancialAccount.name}` : "—"],
                ["Counterparty", selected.counterparty || "—"],
                ["Reference", selected.reference || "—"],
                ["Journal", selected.journal ? `#${selected.journal.number ?? "—"}` : "Not posted"],
                ["Created", formatDateTime(selected.createdAt)],
                ["Posted", selected.postedAt ? formatDateTime(selected.postedAt) : "—"],
                ["Voided", selected.voidedAt ? formatDateTime(selected.voidedAt) : "—"],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[11px] uppercase tracking-[0.05em] text-faint">{label}</dt>
                  <dd className="mt-0.5 break-words">{value}</dd>
                </div>
              ))}
            </dl>
            {selected.voidReason ? (
              <div className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-[12.5px]">
                <span className="text-faint">Void reason: </span>
                {selected.voidReason}
              </div>
            ) : null}
            {selected.voidJournal ? (
              <Badge tone="neutral">Reversing journal #{selected.voidJournal.number ?? "—"}</Badge>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Void */}
      <Modal
        open={Boolean(voidTarget)}
        onClose={() => setVoidTarget(null)}
        title="Void this transaction?"
        description="A reversing journal is posted so the audit trail stays complete."
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidTarget(null)} disabled={busy}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={voidTx}>Void transaction</Button>
          </>
        }
      >
        <div className="space-y-3.5">
          {actionError ? <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{actionError}</p> : null}
          <Field label="Reason" htmlFor="void-reason" required>
            <textarea
              id="void-reason"
              value={voidReason}
              onChange={(event) => setVoidReason(event.target.value)}
              rows={3}
              placeholder="Duplicate entry, wrong account…"
              className="w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-[3px] focus:ring-primary/15"
            />
          </Field>
          <Field label="Reversal date" htmlFor="void-date">
            <input
              id="void-date"
              type="date"
              value={voidDate}
              onChange={(event) => setVoidDate(event.target.value)}
              className={sharedInputClass}
            />
          </Field>
        </div>
      </Modal>

      {/* Bulk delete */}
      <Modal
        open={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        title={`Delete ${pickedRows.length} draft${pickedRows.length === 1 ? "" : "s"}?`}
        description="This permanently removes the selected drafts. Posted entries cannot be deleted."
        footer={
          <>
            <Button variant="ghost" onClick={() => setBulkDeleteOpen(false)} disabled={busy}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={deleteMany}>Delete drafts</Button>
          </>
        }
      >
        <ul className="max-h-60 space-y-1 overflow-y-auto text-[13px] text-muted">
          {pickedRows.map((tx) => (
            <li key={tx.id} className="flex justify-between gap-3">
              <span className="truncate">{tx.description}</span>
              <Money value={tx.amount} currency={currency} />
            </li>
          ))}
        </ul>
      </Modal>

      {/* Delete */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete this draft?"
        description="This permanently removes the draft and its lines. Posted entries cannot be deleted."
        footer={
          <>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={busy}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={deleteTx}>Delete draft</Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">{deleteTarget?.description}</p>
      </Modal>
    </div>
  );
}
