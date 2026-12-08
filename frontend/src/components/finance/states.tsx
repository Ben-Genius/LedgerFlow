import { Building2 } from "lucide-react";
import Link from "next/link";
import { EmptyState, Spinner } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";

export function NoCompany() {
  return (
    <div className="rounded-[var(--radius-card)] border border-line bg-surface shadow-card">
      <EmptyState
        icon={<Building2 className="size-5" />}
        title="No company selected"
        description="LedgerFlow keeps books per legal entity. Create your first company to open the ledger."
        action={
          <Link
            href="/settings"
            className="inline-flex h-9 items-center rounded-[var(--radius-control)] bg-primary px-3.5 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Manage companies
          </Link>
        }
      />
    </div>
  );
}

export function LoadingBlock({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2.5 rounded-[var(--radius-card)] border border-line bg-surface py-16 text-[13px] text-muted shadow-card">
      <Spinner />
      {label}…
    </div>
  );
}

export function ErrorBlock({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-[var(--radius-card)] border border-danger/20 bg-danger-soft/50 px-5 py-8 text-center shadow-card">
      <p className="text-sm font-medium text-danger">Could not load this view</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] leading-5 text-muted">{message}</p>
      {onRetry ? (
        <Button size="sm" variant="secondary" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}
