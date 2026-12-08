"use client";

import { useOpenFromQuery } from "@/lib/hooks/use-open-from-query";
import { useMemo, useState } from "react";
import { ArchiveRestore, CalendarClock, Mail, MoreHorizontal, Pencil, Phone, Plus, UserPlus, Users } from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { contactsApi } from "@/lib/api/endpoints";
import type { Contact } from "@/lib/api/types";
import { formatDate } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Meter, StatCard } from "@/components/ui/stat-card";
import { Card, CardBody } from "@/components/ui/card";
import { Avatar, EmptyState, Menu, MenuItem, PageHeader, SearchInput, Skeleton } from "@/components/ui/misc";
import { Table, TBody, Td, Th, THead, Tr, TableEmpty, Pagination } from "@/components/ui/table";
import { usePaged } from "@/lib/hooks/use-paged";
import { NoCompany, ErrorBlock } from "@/components/finance/states";
import { ContactModal } from "@/components/finance/contact-modal";

export function ContactsView({ role }: { role: "customer" | "supplier" }) {
  const { organisation, entity, can, ready } = useOrg();
  const toast = useToast();
  const entityId = entity?.id ?? null;
  const [search, setSearch] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [modalOpen, closeModal, setModalOpen] = useOpenFromQuery();
  const [editing, setEditing] = useState<Contact | null>(null);

  const list = useApi<Contact[]>(
    entityId
      ? `/legal-entities/${entityId}/contacts?role=${role}&includeArchived=${includeArchived}`
      : null,
  );

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (list.data ?? []).filter(
      (contact) =>
        !needle ||
        contact.name.toLowerCase().includes(needle) ||
        (contact.email ?? "").toLowerCase().includes(needle) ||
        (contact.phone ?? "").toLowerCase().includes(needle),
    );
  }, [list.data, search]);
  const paged = usePaged(rows, 25, `${role}|${search}|${includeArchived}`);

  if (!ready) return <NoCompany />;

  const permission = role === "customer" ? "receivables.manage" : "payables.manage";
  const canManage = can(permission);
  const label = role === "customer" ? "Customer" : "Supplier";
  const plural = role === "customer" ? "Customers" : "Suppliers";
  const active = (list.data ?? []).filter((contact) => !contact.isArchived);
  const withEmail = active.filter((contact) => contact.email).length;
  const avgTerms = active.length
    ? Math.round(active.reduce((sum, contact) => sum + contact.paymentTermsDays, 0) / active.length)
    : 0;

  async function toggleArchive(contact: Contact) {
    if (!organisation || !entity) return;
    try {
      await contactsApi.update(organisation.id, entity.id, contact.id, {
        isArchived: !contact.isArchived,
      });
      toast.success(contact.isArchived ? "Contact restored" : "Contact archived", contact.name);
      await list.mutate();
    } catch (caught) {
      toast.error("Could not update the contact", errorMessage(caught));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title={plural}
        description={
          role === "customer"
            ? "The people and companies you invoice. Contacts appear on invoices and receipts."
            : "The people and companies you buy from. Contacts appear on bills and payments."
        }
        actions={
          canManage ? (
            <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
              <Plus className="size-3.5" /> Add {label.toLowerCase()}
            </Button>
          ) : null
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard label={`Active ${plural.toLowerCase()}`} icon={<Users />} tone="primary" value={active.length} />
        <StatCard
          label="With an email"
          icon={<Mail />}
          value={withEmail}
          hint={active.length ? `${Math.round((withEmail / Math.max(active.length, 1)) * 100)}% can receive documents by email` : undefined}
        >
          {active.length ? <Meter tone="primary" value={(withEmail / active.length) * 100} label="Share with an email address" /> : null}
        </StatCard>
        <StatCard label="Average terms" icon={<CalendarClock />} value={`${avgTerms} days`} hint="Payment terms across active contacts" />
      </div>

      <Card>
        <CardBody className="flex flex-wrap items-center gap-3 pb-3">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder={`Search ${plural.toLowerCase()}`}
            className="min-w-56 flex-1 sm:max-w-xs"
          />
          <label className="ml-auto flex cursor-pointer items-center gap-2 text-[12px] text-muted">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
              className="size-3.5 rounded border-line-strong accent-[var(--primary)]"
            />
            Show archived
          </label>
        </CardBody>

        {list.error ? (
          <div className="px-5 pb-5"><ErrorBlock message={errorMessage(list.error)} onRetry={() => list.mutate()} /></div>
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Name</Th>
                <Th>Contact</Th>
                <Th>Terms</Th>
                <Th>Since</Th>
                <Th>Status</Th>
                <Th />
              </tr>
            </THead>
            <TBody>
              {list.isLoading && !list.data
                ? Array.from({ length: 5 }).map((_, index) => (
                    <Tr key={index}><Td colSpan={6}><Skeleton className="h-5 w-full" /></Td></Tr>
                  ))
                : paged.items.map((contact) => (
                    <Tr key={contact.id} className={contact.isArchived ? "opacity-70" : undefined}>
                      <Td>
                        <div className="flex items-center gap-2.5">
                          <Avatar name={contact.name} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium">{contact.name}</p>
                            {contact.taxId ? <p className="text-[11px] text-faint">TIN {contact.taxId}</p> : null}
                          </div>
                        </div>
                      </Td>
                      <Td>
                        <div className="space-y-0.5 text-[11.5px] text-muted">
                          {contact.email ? (
                            <p className="flex items-center gap-1.5"><Mail className="size-3 text-faint" />{contact.email}</p>
                          ) : null}
                          {contact.phone ? (
                            <p className="flex items-center gap-1.5"><Phone className="size-3 text-faint" />{contact.phone}</p>
                          ) : null}
                          {!contact.email && !contact.phone ? <span className="text-faint">No contact details</span> : null}
                        </div>
                      </Td>
                      <Td className="money text-[12px] text-muted">{contact.paymentTermsDays} days</Td>
                      <Td className="whitespace-nowrap text-[12px] text-muted">{formatDate(contact.createdAt)}</Td>
                      <Td>
                        {contact.isArchived ? (
                          <Badge tone="warning">Archived</Badge>
                        ) : contact.isCustomer && contact.isSupplier ? (
                          <Badge tone="accent">Both</Badge>
                        ) : (
                          <Badge tone="success" dot>Active</Badge>
                        )}
                      </Td>
                      <Td>
                        {canManage ? (
                          <Menu
                            trigger={
                              <button className="rounded-lg p-1.5 text-faint hover:bg-surface-2 hover:text-foreground" aria-label="Contact actions">
                                <MoreHorizontal className="size-4" />
                              </button>
                            }
                          >
                            <MenuItem icon={<Pencil className="size-3.5" />} onClick={() => { setEditing(contact); setModalOpen(true); }}>
                              Edit contact
                            </MenuItem>
                            <MenuItem
                              icon={<ArchiveRestore className="size-3.5" />}
                              danger={!contact.isArchived}
                              onClick={() => void toggleArchive(contact)}
                            >
                              {contact.isArchived ? "Restore contact" : "Archive contact"}
                            </MenuItem>
                          </Menu>
                        ) : null}
                      </Td>
                    </Tr>
                  ))}
              {!list.isLoading && rows.length === 0 ? (
                <TableEmpty colSpan={6}>
                  {search ? `No ${plural.toLowerCase()} match your search.` : `No ${plural.toLowerCase()} yet.`}
                </TableEmpty>
              ) : null}
            </TBody>
          </Table>
        )}
        {rows.length ? <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} noun={plural.toLowerCase()} /> : null}
      </Card>

      {!list.isLoading && (list.data ?? []).length === 0 && canManage ? (
        <Card>
          <EmptyState
            icon={role === "customer" ? <Users className="size-5" /> : <UserPlus className="size-5" />}
            title={`No ${plural.toLowerCase()} yet`}
            description={
              role === "customer"
                ? "Add the customers you invoice so their details fill in automatically."
                : "Add the suppliers you buy from so bills and payments stay tidy."
            }
            action={
              <Button variant="primary" onClick={() => { setEditing(null); setModalOpen(true); }}>
                <Plus className="size-3.5" /> Add {label.toLowerCase()}
              </Button>
            }
          />
        </Card>
      ) : null}

      <ContactModal
        open={modalOpen}
        onClose={() => { closeModal(); setEditing(null); }}
        contact={editing}
        role={role}
        onSaved={() => list.mutate()}
      />
    </div>
  );
}
