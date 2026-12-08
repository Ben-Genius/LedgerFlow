"use client";

import { useState } from "react";
import {
  Building2,
  Check,
  Landmark,
  Plus,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useAuth } from "@/lib/providers/auth-provider";
import { useOrg } from "@/lib/providers/org-provider";
import { useApi } from "@/lib/hooks/use-api";
import type { LegalEntity } from "@/lib/api/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader, Skeleton } from "@/components/ui/misc";
import { TBody, Table, Td, Th, THead, Tr, TableEmpty } from "@/components/ui/table";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { LegalEntityModal } from "@/components/finance/legal-entity-modal";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export default function SettingsPage() {
  const { reloadMe, me } = useAuth();
  const { organisation, entity, currency, ready, can, setEntity } = useOrg();
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<LegalEntity | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const list = useApi<LegalEntity[]>(
    organisation ? `/legal-entities${reloadKey ? `?v=${reloadKey}` : ""}` : null,
  );

  if (!ready) return <NoCompany />;

  const canManage = can("entities.manage");
  const roleNames = organisation?.roles.map((role) => role.name) ?? [];
  const rows = list.data ?? [];

  async function onSaved(saved: LegalEntity) {
    setReloadKey((key) => key + 1);
    await reloadMe();
    setEntity(saved.id);
    void list.mutate();
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Settings"
        description="Your organisation, the companies you keep books for and the access your role carries."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Organisation"
            description="The account that groups your companies and people."
            action={<Landmark className="size-4 text-faint" />}
          />
          <CardBody className="grid gap-3 pt-0 sm:grid-cols-2">
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Name</p>
              <p className="mt-0.5 text-[13.5px] font-medium">{organisation?.name}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Workspace</p>
              <p className="mt-0.5 font-mono text-[12.5px] text-muted">{organisation?.slug}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Country</p>
              <p className="mt-0.5 text-[13px]">{organisation?.countryCode}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Reporting currency</p>
              <p className="mt-0.5 text-[13px]">{organisation?.baseCurrency}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11px] uppercase tracking-[0.06em] text-faint">Signed in as</p>
              <p className="mt-0.5 flex items-center gap-2 text-[13px]">
                <UserRound className="size-3.5 text-faint" />
                {me?.user?.fullName ?? me?.user?.email}
              </p>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Your access"
            description="Roles decide what you can see and change here."
            action={<ShieldCheck className="size-4 text-faint" />}
          />
          <CardBody className="space-y-3 pt-0">
            <div className="flex flex-wrap gap-1.5">
              {roleNames.length ? (
                roleNames.map((name) => (
                  <Badge key={name} tone="info">{name}</Badge>
                ))
              ) : (
                <span className="text-[12.5px] text-muted">No roles assigned</span>
              )}
            </div>
            <p className="text-[12px] leading-5 text-muted">
              You hold {organisation?.permissions.length ?? 0} permissions in this organisation.
              {canManage
                ? " You can add companies and change their details."
                : " Ask an owner or administrator to add companies or change details."}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {["journals.view", "reports.view", "receivables.view", "payables.view", "audit.view"].map(
                (permission) => (
                  <span
                    key={permission}
                    className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[10.5px] text-muted"
                  >
                    {can(permission) ? (
                      <Check className="size-3 text-success" />
                    ) : (
                      <span className="size-3 rounded-full border border-line-strong" />
                    )}
                    {permission.replace(".", " · ")}
                  </span>
                ),
              )}
            </div>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader
          title="Companies"
          description="Each company keeps its own chart of accounts, journals and reports."
          action={
            canManage ? (
              <Button size="sm" variant="primary" onClick={() => setAddOpen(true)}>
                <Plus className="size-3.5" /> Add company
              </Button>
            ) : null
          }
        />
        {list.error ? (
          <div className="px-5 pb-5">
            <ErrorBlock message="Could not load companies." onRetry={() => list.mutate()} />
          </div>
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Company</Th>
                <Th>Country</Th>
                <Th>Currency</Th>
                <Th>Fiscal year</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </THead>
            <TBody>
              {list.isLoading && !list.data
                ? Array.from({ length: 3 }).map((_, index) => (
                    <Tr key={index}>
                      <Td colSpan={6}><Skeleton className="h-6 w-full" /></Td>
                    </Tr>
                  ))
                : rows.map((row) => {
                    const active = entity?.id === row.id;
                    return (
                      <Tr key={row.id} className={active ? "bg-primary-soft/30" : undefined}>
                        <Td>
                          <div className="flex items-center gap-2.5">
                            <span className="flex size-8 items-center justify-center rounded-[4px] bg-surface-2 text-muted ring-1 ring-inset ring-line">
                              <Building2 className="size-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 text-[13px] font-medium">
                                {row.name}
                                {row.isDefault ? <Badge tone="neutral">Default</Badge> : null}
                                {active ? <Badge tone="success" dot>Active</Badge> : null}
                              </p>
                              <p className="truncate text-[11px] text-faint">
                                {row.legalName ?? "No legal name"}
                                {row.registrationNumber ? ` · ${row.registrationNumber}` : ""}
                              </p>
                            </div>
                          </div>
                        </Td>
                        <Td className="text-[12.5px] text-muted">{row.countryCode}</Td>
                        <Td className="money text-[12.5px]">{row.baseCurrency}</Td>
                        <Td className="whitespace-nowrap text-[12px] text-muted">
                          From {MONTHS[row.fiscalYearStartMonth - 1]}
                        </Td>
                        <Td>
                          {row.status === "ACTIVE" ? (
                            <Badge tone="success" dot>Active</Badge>
                          ) : (
                            <Badge tone="neutral">Inactive</Badge>
                          )}
                        </Td>
                        <Td>
                          <div className="flex items-center justify-end gap-1.5">
                            {!active ? (
                              <Button size="sm" variant="ghost" onClick={() => setEntity(row.id)}>
                                Use
                              </Button>
                            ) : null}
                            {canManage ? (
                              <Button size="sm" variant="secondary" onClick={() => setEditing(row)}>
                                Edit
                              </Button>
                            ) : null}
                          </div>
                        </Td>
                      </Tr>
                    );
                  })}
              {!list.isLoading && rows.length === 0 ? (
                <TableEmpty colSpan={6}>No companies yet.</TableEmpty>
              ) : null}
            </TBody>
          </Table>
        )}
        <div className="flex items-center justify-between border-t border-line px-5 py-3 text-[11.5px] text-faint">
          <span>{rows.length} {rows.length === 1 ? "company" : "companies"}</span>
          <span>Reports use {currency}</span>
        </div>
      </Card>

      <LegalEntityModal open={addOpen} onClose={() => setAddOpen(false)} onSaved={onSaved} />
      <LegalEntityModal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        entity={editing}
        onSaved={() => { setEditing(null); setReloadKey((key) => key + 1); void list.mutate(); void reloadMe(); }}
      />
    </div>
  );
}
