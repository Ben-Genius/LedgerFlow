import { Badge, type BadgeTone } from "@/components/ui/badge";
import type {
  InvoiceStatus,
  JournalSource,
  JournalStatus,
  PeriodStatus,
  TransactionStatus,
} from "@/lib/api/types";

const INVOICE_TONES: Record<InvoiceStatus, BadgeTone> = {
  DRAFT: "neutral",
  ISSUED: "info",
  PAID: "success",
  VOIDED: "neutral",
};

export function InvoiceStatusBadge({
  status,
  overdueDays = 0,
}: {
  status: InvoiceStatus;
  overdueDays?: number;
}) {
  if (status === "ISSUED" && overdueDays > 0) {
    return (
      <Badge tone="danger" dot>
        Overdue {overdueDays}d
      </Badge>
    );
  }
  if (status === "VOIDED") return <Badge tone="neutral">Voided</Badge>;
  return (
    <Badge tone={INVOICE_TONES[status]} dot={status === "ISSUED"}>
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </Badge>
  );
}

const TRANSACTION_TONES: Record<TransactionStatus, BadgeTone> = {
  DRAFT: "warning",
  POSTED: "success",
  VOIDED: "neutral",
};

export function TransactionStatusBadge({ status }: { status: TransactionStatus }) {
  return (
    <Badge tone={TRANSACTION_TONES[status]} dot={status !== "VOIDED"}>
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </Badge>
  );
}

const JOURNAL_SOURCES: Record<JournalSource, string> = {
  MANUAL: "Manual",
  REVERSAL: "Reversal",
  OPENING_BALANCE: "Opening",
  TRANSACTION: "Transaction",
  SYSTEM: "System",
  INVOICE: "Invoice",
  INVOICE_PAYMENT: "Payment",
};

export function JournalSourceBadge({ source }: { source: JournalSource }) {
  return <Badge tone={source === "MANUAL" ? "neutral" : "accent"}>{JOURNAL_SOURCES[source]}</Badge>;
}

export function JournalStatusBadge({ status }: { status: JournalStatus }) {
  return status === "POSTED" ? (
    <Badge tone="success" dot>
      Posted
    </Badge>
  ) : (
    <Badge tone="warning" dot>
      Draft
    </Badge>
  );
}

export function PeriodStatusBadge({ status }: { status: PeriodStatus }) {
  return status === "OPEN" ? (
    <Badge tone="primary" dot>
      Open
    </Badge>
  ) : (
    <Badge tone="neutral">Closed</Badge>
  );
}

export function CurrencyBadge({ currency }: { currency: string }) {
  return <Badge tone="neutral">{currency}</Badge>;
}
