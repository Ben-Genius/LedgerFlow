"use client";

import { useMemo, useState } from "react";
import { ChevronRight, ListTree, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import type { AccountType, LedgerAccount } from "@/lib/api/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, Menu, MenuItem, PageHeader, SearchInput, Skeleton, Tabs } from "@/components/ui/misc";
import { Table, TBody, Td, Th, THead, Tr, TableEmpty, Pagination } from "@/components/ui/table";
import { usePaged } from "@/lib/hooks/use-paged";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { LedgerAccountModal } from "@/components/finance/ledger-account-modal";
import { TYPE_META } from "@/lib/account-types";
import { cn } from "@/lib/utils";

export default function ChartOfAccountsPage() {
  const { entity, can, ready } = useOrg();
  const entityId = entity?.id ?? null;
  const [includeArchived, setIncludeArchived] = useState(false);
  const [type, setType] = useState("ALL");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LedgerAccount | null>(null);

  const list = useApi<LedgerAccount[]>(
    entityId
      ? `/legal-entities/${entityId}/accounts?includeArchived=${includeArchived}`
      : null,
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const items = (list.data ?? []).filter(
      (account) =>
        (type === "ALL" || account.type === type) &&
        (!needle ||
          account.code.toLowerCase().includes(needle) ||
          account.name.toLowerCase().includes(needle)),
    );
    const ids = new Set(items.map((item) => item.id));
    const byParent = new Map<string | null, LedgerAccount[]>();
    for (const item of items) {
      const parent = item.parentId && ids.has(item.parentId) ? item.parentId : null;
      const bucket = byParent.get(parent) ?? [];
      bucket.push(item);
      byParent.set(parent, bucket);
    }
    for (const bucket of byParent.values()) bucket.sort((a, b) => a.code.localeCompare(b.code));
    const output: Array<{ account: LedgerAccount; depth: number }> = [];
    const walk = (parent: string | null, depth: number) => {
      for (const account of byParent.get(parent) ?? []) {
        output.push({ account, depth });
        walk(account.id, depth + 1);
      }
    };
    walk(null, 0);
    return output;
  }, [list.data, type, search]);
  const paged = usePaged(rows, 50, `${type}|${search}|${includeArchived}`);

  if (!ready) return <NoCompany />;
  const canManage = can("accounting.manage");
  const all = list.data ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Chart of accounts"
        description="The structure of your ledger — every account, grouped by type."
        actions={
          canManage ? (
            <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
              <Plus className="size-3.5" />
              New account
            </Button>
          ) : null
        }
      />

      <div className="grid gap-3 sm:grid-cols-4">
        {(["ASSET", "LIABILITY", "EQUITY", "REVENUE"] as AccountType[]).map((accountType) => {
          const meta = TYPE_META[accountType];
          const group = all.filter((account) => account.type === accountType);
          return (
            <Card key={accountType}>
              <CardBody className="py-3.5">
                <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
                  <span className={cn("size-1.5 rounded-full", meta.dot)} />
                  {meta.label}
                </div>
                <p className="money mt-1 text-[18px] font-semibold">{group.filter((a) => a.isPostable).length}</p>
                <p className="text-[11px] text-faint">
                  {group.length} accounts · {group.filter((a) => !a.isPostable).length} headers
                </p>
              </CardBody>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-center gap-3 pb-3">
          <Tabs
            value={type}
            onChange={setType}
            items={[
              { value: "ALL", label: "All", count: all.length },
              ...(["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"] as AccountType[]).map((value) => ({
                value,
                label: TYPE_META[value].label,
                count: all.filter((account) => account.type === value).length,
              })),
            ]}
          />
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search code or name"
            className="ml-auto w-full sm:w-56"
          />
          <label className="flex cursor-pointer items-center gap-2 text-[12px] text-muted">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
              className="size-3.5 rounded border-line-strong accent-[var(--primary)]"
            />
            Archived
          </label>
        </CardBody>

        {list.error ? (
          <div className="px-5 pb-5">
            <ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} />
          </div>
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Code</Th>
                <Th>Account</Th>
                <Th>Type</Th>
                <Th>Normal</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </THead>
            <TBody>
              {list.isLoading && !list.data
                ? Array.from({ length: 8 }).map((_, index) => (
                    <Tr key={index}><Td colSpan={6}><Skeleton className="h-5 w-full" /></Td></Tr>
                  ))
                : paged.items.map(({ account, depth }) => {
                    const meta = TYPE_META[account.type];
                    return (
                      <Tr key={account.id} className={cn(!account.isPostable && "bg-surface-2/40")}>
                        <Td className="whitespace-nowrap font-mono text-[12px] text-muted">{account.code}</Td>
                        <Td>
                          <div className="flex items-center" style={{ paddingLeft: depth * 18 }}>
                            {depth > 0 ? (
                              <ChevronRight className="mr-1 size-3 shrink-0 text-faint/60" />
                            ) : null}
                            <span className={cn("text-[13px]", !account.isPostable && "font-medium")}>
                              {account.name}
                            </span>
                            {account.isSystem ? <Badge tone="neutral" className="ml-2">System</Badge> : null}
                          </div>
                          {account.description ? (
                            <p className="mt-0.5 max-w-[420px] truncate text-[11px] text-faint" style={{ paddingLeft: depth * 18 + (depth > 0 ? 16 : 0) }}>
                              {account.description}
                            </p>
                          ) : null}
                        </Td>
                        <Td>
                          <span className={cn("inline-flex items-center gap-1.5 text-[12px]", meta.tone)}>
                            <span className={cn("size-1.5 rounded-full", meta.dot)} />
                            {meta.label.replace(/s$/, "")}
                          </span>
                        </Td>
                        <Td className="text-[12px] text-muted">{account.normalBalance === "DEBIT" ? "Debit" : "Credit"}</Td>
                        <Td>
                          {account.status === "ARCHIVED" ? (
                            <Badge tone="warning">Archived</Badge>
                          ) : account.isPostable ? (
                            <Badge tone="success" dot>Postable</Badge>
                          ) : (
                            <Badge tone="neutral">Header</Badge>
                          )}
                        </Td>
                        <Td>
                          {canManage ? (
                            <Menu
                              trigger={
                                <button className="rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-foreground" aria-label="Account actions">
                                  <MoreHorizontal className="size-4" />
                                </button>
                              }
                            >
                              <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => { setEditing(account); setModalOpen(true); }}>
                                Edit account
                              </MenuItem>
                            </Menu>
                          ) : null}
                        </Td>
                      </Tr>
                    );
                  })}
              {!list.isLoading && rows.length === 0 ? (
                <TableEmpty colSpan={6}>No accounts match this view.</TableEmpty>
              ) : null}
            </TBody>
          </Table>
        )}
        {rows.length ? <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} noun="accounts" /> : null}
      </Card>

      {!list.isLoading && all.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ListTree className="size-5" />}
            title="No chart of accounts"
            description="A chart is created with every company. If it is missing, add your first header or account."
            action={canManage ? <Button variant="primary" onClick={() => setModalOpen(true)}><Plus className="size-3.5" />New account</Button> : undefined}
          />
        </Card>
      ) : null}

      <LedgerAccountModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        account={editing}
        accounts={all}
        onSaved={() => list.mutate()}
      />
    </div>
  );
}
