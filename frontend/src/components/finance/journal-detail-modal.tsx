"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, RotateCcw } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { journalsApi } from "@/lib/api/endpoints";
import type { Journal } from "@/lib/api/types";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { JournalSourceBadge, JournalStatusBadge } from "@/components/finance/status";

export function JournalDetailModal({
  journalId,
  onClose,
  onChanged,
}: {
  journalId: string | null;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const { organisation, entity, currency, can } = useOrg();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseDate, setReverseDate] = useState(todayIso());
  const [reverseDescription, setReverseDescription] = useState("");

  const detail = useApi<Journal>(
    journalId && entity?.id
      ? `/legal-entities/${entity.id}/journals/${journalId}`
      : null,
  );

  useEffect(() => {
    setError(null);
    setReverseOpen(false);
    if (detail.data) {
      setReverseDate(detail.data.entryDate);
      setReverseDescription(`Reversal of ${detail.data.description}`);
    }
  }, [journalId, detail.data]);

  const journal = detail.data ?? null;

  async function post() {
    if (!organisation || !entity || !journal) return;
    setBusy(true);
    setError(null);
    try {
      await journalsApi.post(organisation.id, entity.id, journal.id);
      toast.success("Journal posted", journal.description);
      await detail.mutate();
      onChanged?.();
    } catch (caught) {
      setError(errorMessage(caught, "Could not post the journal."));
    } finally {
      setBusy(false);
    }
  }

  async function reverse() {
    if (!organisation || !entity || !journal) return;
    setBusy(true);
    setError(null);
    try {
      await journalsApi.reverse(organisation.id, entity.id, journal.id, {
        entryDate: reverseDate,
        description: reverseDescription.trim() || undefined,
      });
      toast.success("Reversal posted", journal.description);
      onChanged?.();
      onClose();
    } catch (caught) {
      setError(errorMessage(caught, "Could not reverse the journal."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={Boolean(journalId)}
      variant="drawer"
      onClose={onClose}
      title={journal ? journal.description : "Journal"}
      description={
        journal
          ? `${journal.number ? `#${journal.number} · ` : ""}${formatDate(journal.entryDate)}`
          : undefined
      }
      size="lg"
      footer={
        journal ? (
          <>
            {journal.status === "POSTED" && can("journals.post") ? (
              <Button variant="secondary" onClick={() => setReverseOpen((open) => !open)}>
                <RotateCcw className="size-3.5" /> Reverse
              </Button>
            ) : null}
            {journal.status === "DRAFT" && can("journals.post") ? (
              <Button variant="primary" loading={busy} onClick={post}>
                <CheckCircle2 className="size-3.5" /> Post journal
              </Button>
            ) : null}
            <Button variant="ghost" onClick={onClose}>Close</Button>
          </>
        ) : null
      }
    >
      {detail.isLoading && !journal ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-40 w-full" />
        </div>
      ) : detail.error ? (
        <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{errorMessage(detail.error)}</p>
      ) : journal ? (
        <div className="space-y-4">
          {error ? <p className="rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p> : null}

          <div className="flex flex-wrap items-center gap-2">
            <JournalStatusBadge status={journal.status} />
            <JournalSourceBadge source={journal.source} />
            <Badge tone={journal.balanced ? "success" : "danger"} dot>
              {journal.balanced ? "Balanced" : "Unbalanced"}
            </Badge>
            {journal.reversalOf ? <Badge tone="neutral">Reverses #{journal.reversalOf.number ?? "—"}</Badge> : null}
            {journal.reversedBy ? <Badge tone="warning">Reversed by #{journal.reversedBy.number ?? "—"}</Badge> : null}
            {journal.reference ? <Badge tone="neutral">Ref {journal.reference}</Badge> : null}
          </div>

          <div className="overflow-hidden rounded-lg border border-line">
            <Table>
              <THead>
                <tr>
                  <Th>Account</Th>
                  <Th>Description</Th>
                  <Th numeric>Debit</Th>
                  <Th numeric>Credit</Th>
                </tr>
              </THead>
              <TBody>
                {journal.lines.map((line) => (
                  <Tr key={line.id}>
                    <Td>
                      <span className="font-mono text-[11px] text-faint">{line.accountCode}</span>
                      <span className="ml-2 text-[12.5px]">{line.accountName}</span>
                    </Td>
                    <Td className="max-w-[220px] truncate text-[12px] text-muted">{line.description || "—"}</Td>
                    <Td numeric>{line.debit !== "0.00" ? <span className="text-[12.5px]">{formatMoney(line.debit, currency)}</span> : <span className="text-faint">—</span>}</Td>
                    <Td numeric>{line.credit !== "0.00" ? <span className="text-[12.5px]">{formatMoney(line.credit, currency)}</span> : <span className="text-faint">—</span>}</Td>
                  </Tr>
                ))}
              </TBody>
              <tfoot className="border-t border-line bg-surface-2/60">
                <tr>
                  <Td className="text-[11px] uppercase tracking-[0.06em] text-faint">Totals</Td>
                  <Td />
                  <Td numeric className="text-[12.5px] font-medium">{formatMoney(journal.totalDebit, currency)}</Td>
                  <Td numeric className="text-[12.5px] font-medium">{formatMoney(journal.totalCredit, currency)}</Td>
                </tr>
              </tfoot>
            </Table>
          </div>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12px] sm:grid-cols-4">
            <div><dt className="text-faint">Created</dt><dd className="mt-0.5">{formatDateTime(journal.createdAt)}</dd></div>
            <div><dt className="text-faint">Posted</dt><dd className="mt-0.5">{journal.postedAt ? formatDateTime(journal.postedAt) : "—"}</dd></div>
            <div><dt className="text-faint">Currency</dt><dd className="mt-0.5">{journal.currency}</dd></div>
            <div><dt className="text-faint">Source</dt><dd className="mt-0.5">{journal.source.toLowerCase().replace("_", " ")}</dd></div>
          </dl>

          {reverseOpen ? (
            <div className="space-y-3 rounded-lg border border-accent/25 bg-accent-soft/40 p-3.5">
              <p className="text-[12.5px] font-medium text-accent">Post a reversing journal</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Reversal date" htmlFor="rev-date">
                  <input
                    id="rev-date"
                    type="date"
                    value={reverseDate}
                    onChange={(event) => setReverseDate(event.target.value)}
                    className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] focus:border-primary focus:outline-none"
                  />
                </Field>
                <Field label="Description" htmlFor="rev-description">
                  <input
                    id="rev-description"
                    value={reverseDescription}
                    onChange={(event) => setReverseDescription(event.target.value)}
                    className="h-9 w-full rounded-lg border border-line-strong bg-surface px-2.5 text-[12.5px] focus:border-primary focus:outline-none"
                  />
                </Field>
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setReverseOpen(false)}>Cancel</Button>
                <Button size="sm" variant="primary" loading={busy} onClick={reverse}>Post reversal</Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </Modal>
  );
}
