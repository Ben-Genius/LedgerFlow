"use client";

import { useOpenFromQuery } from "@/lib/hooks/use-open-from-query";
import { useMemo, useState } from "react";
import {
  ArchiveRestore,
  Banknote,
  Landmark,
  Lock,
  Scale,
  MoreHorizontal,
  Pencil,
  Plus,
  Smartphone,
  Wallet,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi } from "@/lib/hooks/use-api";
import { financialAccountsApi } from "@/lib/api/endpoints";
import type { FinancialAccount, FinancialAccountKind } from "@/lib/api/types";
import { formatMoney, parseMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { IconDisc, Meter, Panel, type Tone } from "@/components/ui/stat-card";
import { Table, TableWrap, TBody, Td, Th, THead, Tr, Pagination } from "@/components/ui/table";
import { usePaged } from "@/lib/hooks/use-paged";
import { EmptyState, Menu, MenuItem, MoneyDisplay, PageHeader, Skeleton } from "@/components/ui/misc";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { FinancialAccountModal } from "@/components/finance/financial-account-modal";
import { OpeningBalanceModal } from "@/components/finance/opening-balance-modal";
import { errorMessage } from "@/lib/hooks/use-api";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<FinancialAccountKind, string> = {
  BANK: "Bank",
  MOBILE_MONEY: "Mobile money",
  CASH: "Cash",
};

const KIND_ICON = {
  BANK: Landmark,
  MOBILE_MONEY: Smartphone,
  CASH: Banknote,
};

export default function AccountsPage() {
  const { organisation, entity, currency, can, ready } = useOrg();
  const toast = useToast();
  const entityId = entity?.id ?? null;
  const [includeArchived, setIncludeArchived] = useState(false);
  const [modalOpen, closeModal, setModalOpen] = useOpenFromQuery();
  const [editing, setEditing] = useState<FinancialAccount | null>(null);
  const [openingFor, setOpeningFor] = useState<FinancialAccount | null>(null);

  const list = useApi<FinancialAccount[]>(
    entityId
      ? `/legal-entities/${entityId}/financial-accounts?includeArchived=${includeArchived}`
      : null,
  );

  const activeAccounts = (list.data ?? []).filter((account) => account.status === "ACTIVE");
  const split = (["BANK", "MOBILE_MONEY", "CASH"] as const).map((kind) => ({
    kind,
    amount: activeAccounts.filter((account) => account.kind === kind).reduce((sum, account) => sum + parseMoney(account.balance), 0),
    bar: kind === "BANK" ? "bg-primary" : kind === "MOBILE_MONEY" ? "bg-warning" : "bg-success",
  }));

  const groups = useMemo(() => {
    const rows = list.data ?? [];
    const order: FinancialAccountKind[] = ["BANK", "MOBILE_MONEY", "CASH"];
    return order
      .map((kind) => ({ kind, accounts: rows.filter((row) => row.kind === kind) }))
      .filter((group) => group.accounts.length > 0);
  }, [list.data]);

  const total = (list.data ?? [])
    .filter((account) => account.status === "ACTIVE")
    .reduce((sum, account) => sum + parseMoney(account.balance), 0);

  const allAccounts = useMemo(() => groups.flatMap((group) => group.accounts), [groups]);
  const paged = usePaged(allAccounts, 20, includeArchived);

  if (!ready) return <NoCompany />;
  const canManage = can("accounts.manage");

  const totalActive = activeAccounts.reduce((sum, account) => sum + parseMoney(account.balance), 0);

  const actions = (account: FinancialAccount) => (
    <Menu
      trigger={
        <button className="rounded-lg p-1 text-faint hover:bg-surface-2 hover:text-foreground" aria-label="Account actions">
          <MoreHorizontal className="size-4" />
        </button>
      }
    >
      <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => { setEditing(account); setModalOpen(true); }}>
        Edit details
      </MenuItem>
      <MenuItem icon={account.openingBalanceLocked ? <Lock className="size-3.5" /> : <Scale className="size-3.5" />} onClick={() => setOpeningFor(account)}>
        {account.openingBalanceLocked || !can("accounts.opening_balance") ? "View opening balance" : "Opening balance…"}
      </MenuItem>
      <MenuItem icon={<ArchiveRestore className="size-3.5" />} danger={account.status === "ACTIVE"} onClick={() => void archive(account)}>
        {account.status === "ACTIVE" ? "Archive account" : "Restore account"}
      </MenuItem>
    </Menu>
  );

  async function archive(account: FinancialAccount) {
    if (!organisation || !entity) return;
    try {
      await financialAccountsApi.update(organisation.id, entity.id, account.id, {
        status: account.status === "ACTIVE" ? "ARCHIVED" : "ACTIVE",
      });
      toast.success(
        account.status === "ACTIVE" ? "Account archived" : "Account restored",
        account.name,
      );
      await list.mutate();
    } catch (caught) {
      toast.error("Could not update the account", errorMessage(caught));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Accounts"
        description="The bank, mobile money and cash accounts money moves through."
        actions={
          <>
            {canManage ? (
              <Button variant="secondary" onClick={() => { setEditing(null); setModalOpen(true); }}>
                <Plus className="size-3.5" />
                Add account
              </Button>
            ) : null}
          </>
        }
      />

      <Panel
        title="Total cash position"
        info="Sum of active account balances"
        bodyClassName="p-5"
        action={
          <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-muted">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
              className="size-4 rounded border-line-strong accent-[var(--primary)]"
            />
            Show archived
          </label>
        }
      >
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <MoneyDisplay
              value={total}
              currency={currency}
              mono
              symbolClassName="text-[14px] font-medium"
              amountClassName="text-[34px] font-medium leading-none"
            />
            <p className="mt-2 text-[13px] text-muted">
              Across {activeAccounts.length} active account{activeAccounts.length === 1 ? "" : "s"} · {currency}
            </p>
          </div>
        </div>
        {/* Where the cash sits: one segmented bar, then the split by kind. */}
        {total > 0 ? (
          <div className="mt-6">
            <div className="flex h-2.5 gap-1 overflow-hidden rounded-lg">
              {split.filter((part) => part.amount > 0).map((part) => (
                <div key={part.kind} className={cn("h-full rounded-lg", part.bar)} style={{ width: `${(part.amount / total) * 100}%` }} />
              ))}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              {split.map((part) => (
                <div key={part.kind}>
                  <p className="flex items-center gap-1.5 text-[12.5px] text-muted">
                    <span className={cn("size-2 rounded-full", part.bar)} />
                    {KIND_LABEL[part.kind]}
                  </p>
                  <p className="money mt-1 font-mono text-[16px] font-medium tracking-[-0.02em]">{formatMoney(part.amount, currency)}</p>
                  <p className="text-[12px] text-faint">{Math.round((part.amount / total) * 100)}% of cash</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Panel>

      {list.error ? <ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} /> : null}

      {list.isLoading && !list.data ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton key={index} className="h-40" />
          ))}
        </div>
      ) : groups.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Wallet className="size-5" />}
            title="No accounts yet"
            description="Add the bank accounts, MoMo wallets and cash boxes your business uses."
            action={
              canManage ? (
                <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
                  <Plus className="size-3.5" /> Add your first account
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : allAccounts.length > CARD_LIMIT ? (
        /* Past a handful of accounts, cards stop scanning well: switch to a sortable-looking table. */
        <Card className="overflow-hidden">
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <Th>Account</Th>
                  <Th>Type</Th>
                  <Th>Ledger</Th>
                  <Th numeric>Balance</Th>
                  <Th numeric>Share</Th>
                  {canManage ? <Th className="w-12" /> : null}
                </tr>
              </THead>
              <TBody>
                {paged.items.map((account) => {
                  const Icon = KIND_ICON[account.kind];
                  const share = totalActive > 0 && account.status === "ACTIVE" ? (parseMoney(account.balance) / totalActive) * 100 : null;
                  return (
                    <Tr key={account.id} className={cn(account.status === "ARCHIVED" && "opacity-70")}>
                      <Td>
                        <div className="flex items-center gap-3">
                          <IconDisc tone={kindTone(account.kind)} size="sm">
                            <Icon />
                          </IconDisc>
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-medium">{account.name}</p>
                            <p className="truncate text-[12px] text-faint">
                              {account.institution || KIND_LABEL[account.kind]}
                              {account.accountNumber ? ` · ${account.accountNumber}` : ""}
                            </p>
                          </div>
                          {account.status === "ARCHIVED" ? <Badge tone="warning">Archived</Badge> : null}
                          <OpeningMarker account={account} currency={currency} />
                        </div>
                      </Td>
                      <Td className="whitespace-nowrap text-[13px] text-muted">{KIND_LABEL[account.kind]} · {account.currency}</Td>
                      <Td className="font-mono text-[12.5px] text-muted">{account.ledgerAccountCode}</Td>
                      <Td numeric className="whitespace-nowrap font-mono font-medium">{formatMoney(account.balance, currency)}</Td>
                      <Td numeric className="w-36">
                        {share !== null ? (
                          <div className="flex items-center justify-end gap-2">
                            <Meter value={share} tone="primary" className="h-1.5 w-16" label={`${account.name} share of cash`} />
                            <span className="w-9 font-mono text-[12px] text-faint">{Math.round(share)}%</span>
                          </div>
                        ) : (
                          <span className="text-faint">—</span>
                        )}
                      </Td>
                      {canManage ? <Td>{actions(account)}</Td> : null}
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          </TableWrap>
          <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} noun="accounts" />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {allAccounts.map((account) => {
            const Icon = KIND_ICON[account.kind];
            return (
              <div
                key={account.id}
                className={cn(
                  "flex flex-col rounded-[var(--radius-frame)] border border-line bg-surface-2 p-1",
                  account.status === "ARCHIVED" && "opacity-70",
                )}
              >
                <div className="flex-1 rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-[var(--shadow-card)]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <IconDisc tone={kindTone(account.kind)} size="sm">
                        <Icon />
                      </IconDisc>
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium leading-4">{account.name}</p>
                        <p className="mt-0.5 truncate text-[11.5px] text-faint">
                          {account.institution || KIND_LABEL[account.kind]}
                          {account.accountNumber ? ` · ${account.accountNumber}` : ""}
                        </p>
                      </div>
                    </div>
                    {canManage ? actions(account) : null}
                  </div>
                  <div className="mt-5">
                    <MoneyDisplay
                      value={account.balance}
                      currency={currency}
                      mono
                      symbolClassName="text-[12px] font-medium"
                      amountClassName="text-[24px] font-medium leading-none"
                    />
                  </div>
                </div>
                <div className="flex min-h-8 items-center justify-between gap-2 px-3 pb-1 pt-1.5 text-[12px] text-muted">
                  <span className="flex items-center gap-2">
                    <span className="font-mono">Ledger {account.ledgerAccountCode}</span>
                    <OpeningMarker account={account} currency={currency} />
                  </span>
                  <span className="flex items-center gap-1.5">
                    {account.status === "ARCHIVED" ? <Badge tone="warning">Archived</Badge> : null}
                    {KIND_LABEL[account.kind]} · {account.currency}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <FinancialAccountModal
        open={modalOpen}
        onClose={() => { closeModal(); setEditing(null); }}
        account={editing}
        onSaved={() => list.mutate()}
      />
      {openingFor ? (
        <OpeningBalanceModal
          key={openingFor.id}
          account={openingFor}
          onClose={() => setOpeningFor(null)}
          onSaved={() => list.mutate()}
        />
      ) : null}
    </div>
  );
}

/** A lock icon once the opening balance is frozen, with the figure on hover. */
function OpeningMarker({ account, currency }: { account: FinancialAccount; currency: string }) {
  if (!account.openingBalanceLocked) return null;
  return (
    <span
      className="inline-flex items-center text-faint"
      title={`Opening balance locked at ${formatMoney(account.openingBalance?.amount ?? 0, currency)}`}
      aria-label="Opening balance locked"
    >
      <Lock className="size-3" />
    </span>
  );
}

/** Up to this many accounts read best as cards; more switch to a table. */
const CARD_LIMIT = 6;

function kindTone(kind: FinancialAccountKind): Tone {
  return kind === "BANK" ? "primary" : kind === "MOBILE_MONEY" ? "warning" : "success";
}
