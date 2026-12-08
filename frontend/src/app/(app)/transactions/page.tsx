"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  Filter,
  MoreHorizontal,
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
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, Menu, MenuItem, Money, PageHeader, SearchInput, Skeleton } from "@/components/ui/misc";
import { Select, Field } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Table, TBody, Td, Th, THead, Tr, TableEmpty } from "@/components/ui/table";
import { TransactionStatusBadge } from "@/components/finance/status";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { TransactionModal } from "@/components/finance/transaction-modal";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 25;

export default function TransactionsPage() {
  const { organisation, entity, currency, can, ready } = useOrg();
  const toast = useToast();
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
  const [busy, setBusy] = useState(false);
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

  if (!ready) return <NoCompany />;

  const canCreate = can("transactions.create");
  const canPost = can("transactions.post");
  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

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

  const filtered = Boolean(type || status || accountId || from || to || search);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Transactions"
        description="Every movement of money through your bank, cash and mobile money accounts."
        actions={
          canCreate ? (
            <Button variant="primary" onClick={() => setNewOpen(true)}>
              <Plus className="size-3.5" />
              New entry
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-success-soft text-success">
              <ArrowDownLeft className="size-4" />
            </span>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Money in</p>
              <p className="money text-[17px] font-semibold">{formatMoney(totals.income, currency)}</p>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-accent-soft text-accent">
              <ArrowUpRight className="size-4" />
            </span>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Money out</p>
              <p className="money text-[17px] font-semibold">{formatMoney(totals.expense, currency)}</p>
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="flex items-center gap-3 py-4">
            <span className="flex size-9 items-center justify-center rounded-full bg-info-soft text-info">
              <ArrowLeftRight className="size-4" />
            </span>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Net on this page</p>
              <p className={cn("money text-[17px] font-semibold", totals.income - totals.expense >= 0 ? "text-success" : "text-danger")}>
                {formatMoney(totals.income - totals.expense, currency)}
              </p>
            </div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardBody className="space-y-3 pb-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search description, counterparty or reference"
              className="min-w-56 flex-1 sm:max-w-xs"
            />
            <div className="flex flex-wrap items-center gap-2">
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
              <Select value={accountId} onChange={(event) => { setAccountId(event.target.value); setPage(1); }} aria-label="Account" className="w-auto min-w-36">
                <option value="">All accounts</option>
                {(accounts.data ?? []).map((account) => (
                  <option key={account.id} value={account.id}>{account.name}</option>
                ))}
              </Select>
            </div>
            {filtered ? (
              <Button size="sm" variant="ghost" onClick={resetFilters}>
                <RotateCcw className="size-3.5" />
                Reset
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted">
            <Filter className="size-3.5 text-faint" />
            <span>Date range</span>
            <input
              type="date"
              value={from}
              onChange={(event) => { setFrom(event.target.value); setPage(1); }}
              className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
            />
            <span className="text-faint">to</span>
            <input
              type="date"
              value={to}
              onChange={(event) => { setTo(event.target.value); setPage(1); }}
              className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[12px] focus:border-primary focus:outline-none"
            />
          </div>
        </CardBody>

        {list.error ? (
          <div className="px-5 pb-5">
            <ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} />
          </div>
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Date</Th>
                <Th>Description</Th>
                <Th>Account</Th>
                <Th>Category</Th>
                <Th numeric>Amount</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </THead>
            <TBody>
              {list.isLoading && !list.data
                ? Array.from({ length: 6 }).map((_, index) => (
                    <Tr key={index}>
                      <Td colSpan={7}>
                        <Skeleton className="h-5 w-full" />
                      </Td>
                    </Tr>
                  ))
                : rows.map((tx) => (
                    <Tr key={tx.id} className="cursor-pointer" onClick={() => setSelected(tx)}>
                      <Td className="whitespace-nowrap text-[12px] text-muted">{formatDate(tx.transactionDate)}</Td>
                      <Td>
                        <div className="max-w-[260px] truncate text-[13px] font-medium">{tx.description}</div>
                        <div className="text-[11px] text-faint">
                          {tx.counterparty || tx.reference || tx.type.charAt(0) + tx.type.slice(1).toLowerCase()}
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap text-[12px] text-muted">{tx.financialAccount.name}</Td>
                      <Td className="max-w-[160px] truncate text-[12px] text-muted">
                        {tx.type === "TRANSFER"
                          ? `→ ${tx.toFinancialAccount?.name ?? "—"}`
                          : tx.categoryAccount
                            ? `${tx.categoryAccount.code} · ${tx.categoryAccount.name}`
                            : "—"}
                      </Td>
                      <Td numeric className={tx.type === "INCOME" ? "text-success" : tx.type === "EXPENSE" ? "text-foreground" : "text-info"}>
                        <Money value={tx.amount} currency={currency} />
                      </Td>
                      <Td><TransactionStatusBadge status={tx.status} /></Td>
                      <Td onClick={(event) => event.stopPropagation()}>
                        <Menu
                          trigger={
                            <button className="rounded-[6px] p-1.5 text-faint hover:bg-surface-2 hover:text-foreground" aria-label="Actions">
                              <MoreHorizontal className="size-4" />
                            </button>
                          }
                        >
                          <MenuItem onClick={() => setSelected(tx)}>View details</MenuItem>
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
                <TableEmpty colSpan={7}>
                  {filtered ? "No transactions match these filters." : "No transactions yet — record your first entry."}
                </TableEmpty>
              ) : null}
            </TBody>
          </Table>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3 text-[12px] text-muted">
          <span>
            {total === 0 ? "No results" : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}`}
          </span>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
            <span className="px-2 text-faint">Page {page} of {pages}</span>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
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

      {/* Detail */}
      <Modal
        open={Boolean(selected)}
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
            <div className="flex items-center justify-between rounded-[12px] border border-line bg-surface-2 px-4 py-3">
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
              <div className="rounded-[9px] border border-line bg-surface-2 px-3 py-2 text-[12.5px]">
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
          {actionError ? <p className="rounded-[8px] bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{actionError}</p> : null}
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
              className="h-9.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm focus:border-primary focus:outline-none"
            />
          </Field>
        </div>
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
