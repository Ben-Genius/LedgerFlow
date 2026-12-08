"use client";

import { useMemo, useState } from "react";
import {
  ArchiveRestore,
  Banknote,
  Landmark,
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
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, Menu, MenuItem, MoneyDisplay, PageHeader, Skeleton } from "@/components/ui/misc";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { FinancialAccountModal } from "@/components/finance/financial-account-modal";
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
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<FinancialAccount | null>(null);

  const list = useApi<FinancialAccount[]>(
    entityId
      ? `/legal-entities/${entityId}/financial-accounts?includeArchived=${includeArchived}`
      : null,
  );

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

  if (!ready) return <NoCompany />;
  const canManage = can("accounts.manage");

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

      <div className="grid gap-4 md:grid-cols-[1.4fr_1fr]">
        <Card className="relative overflow-hidden">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(480px_220px_at_100%_0%,var(--primary-soft),transparent_72%)]" />
          <CardBody className="relative">
            <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-faint">
              Total cash position
            </p>
            <MoneyDisplay
              value={total}
              currency={currency}
              className="mt-2"
              symbolClassName="text-[18px] font-medium"
              amountClassName="text-[38px] font-semibold tracking-[-0.035em]"
            />
            <p className="mt-2 text-[12.5px] text-muted">
              Across {(list.data ?? []).filter((a) => a.status === "ACTIVE").length} active accounts ·{" "}
              {currency}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="space-y-2.5">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="text-muted">Bank balances</span>
              <span className="money">
                {formatMoney(
                  (list.data ?? []).filter((a) => a.kind === "BANK" && a.status === "ACTIVE").reduce((s, a) => s + parseMoney(a.balance), 0),
                  currency,
                )}
              </span>
            </div>
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="text-muted">Mobile money</span>
              <span className="money">
                {formatMoney(
                  (list.data ?? []).filter((a) => a.kind === "MOBILE_MONEY" && a.status === "ACTIVE").reduce((s, a) => s + parseMoney(a.balance), 0),
                  currency,
                )}
              </span>
            </div>
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="text-muted">Cash on hand</span>
              <span className="money">
                {formatMoney(
                  (list.data ?? []).filter((a) => a.kind === "CASH" && a.status === "ACTIVE").reduce((s, a) => s + parseMoney(a.balance), 0),
                  currency,
                )}
              </span>
            </div>
            <div className="border-t border-line pt-2.5">
              <label className="flex cursor-pointer items-center gap-2 text-[12px] text-muted">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(event) => setIncludeArchived(event.target.checked)}
                  className="size-3.5 rounded border-line-strong accent-[var(--primary)]"
                />
                Show archived accounts
              </label>
            </div>
          </CardBody>
        </Card>
      </div>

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
      ) : (
        groups.map((group) => {
          const Icon = KIND_ICON[group.kind];
          const groupTotal = group.accounts
            .filter((account) => account.status === "ACTIVE")
            .reduce((sum, account) => sum + parseMoney(account.balance), 0);
          return (
            <section key={group.kind} className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-[12px] font-medium uppercase tracking-[0.08em] text-faint">
                  <Icon className="size-3.5" />
                  {KIND_LABEL[group.kind]}
                </h2>
                <span className="money text-[12px] text-muted">{formatMoney(groupTotal, currency)}</span>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {group.accounts.map((account) => (
                  <Card key={account.id} className={cn("group", account.status === "ARCHIVED" && "opacity-70")}>
                    <CardBody className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="flex size-9 items-center justify-center rounded-[10px] bg-surface-2 text-muted ring-1 ring-inset ring-line">
                            <Icon className="size-4" />
                          </span>
                          <div>
                            <p className="text-[13.5px] font-medium leading-4">{account.name}</p>
                            <p className="mt-0.5 text-[11.5px] text-faint">
                              {account.institution || KIND_LABEL[account.kind]}
                              {account.accountNumber ? ` · ${account.accountNumber}` : ""}
                            </p>
                          </div>
                        </div>
                        {canManage ? (
                          <Menu
                            trigger={
                              <button className="rounded-[6px] p-1 text-faint hover:bg-surface-2 hover:text-foreground" aria-label="Account actions">
                                <MoreHorizontal className="size-4" />
                              </button>
                            }
                          >
                            <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => { setEditing(account); setModalOpen(true); }}>
                              Edit details
                            </MenuItem>
                            <MenuItem icon={<ArchiveRestore className="size-3.5" />} danger={account.status === "ACTIVE"} onClick={() => void archive(account)}>
                              {account.status === "ACTIVE" ? "Archive account" : "Restore account"}
                            </MenuItem>
                          </Menu>
                        ) : null}
                      </div>
                      <div>
                        <p className="money text-[22px] font-semibold tracking-[-0.025em]">
                          {formatMoney(account.balance, currency)}
                        </p>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          <Badge tone="neutral">Ledger {account.ledgerAccountCode}</Badge>
                          {account.status === "ARCHIVED" ? <Badge tone="warning">Archived</Badge> : null}
                          <span className="text-[10.5px] text-faint">{account.currency}</span>
                        </div>
                      </div>
                    </CardBody>
                  </Card>
                ))}
              </div>
            </section>
          );
        })
      )}

      <FinancialAccountModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        account={editing}
        onSaved={() => list.mutate()}
      />
    </div>
  );
}
