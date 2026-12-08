import type { AccountType } from "@/lib/api/types";

export const ACCOUNT_TYPES: AccountType[] = [
  "ASSET",
  "LIABILITY",
  "EQUITY",
  "REVENUE",
  "EXPENSE",
];

export const TYPE_META: Record<AccountType, { label: string; singular: string; dot: string; tone: string }> = {
  ASSET: { label: "Assets", singular: "Asset", dot: "bg-info", tone: "text-info" },
  LIABILITY: { label: "Liabilities", singular: "Liability", dot: "bg-accent", tone: "text-accent" },
  EQUITY: { label: "Equity", singular: "Equity", dot: "bg-primary", tone: "text-primary" },
  REVENUE: { label: "Revenue", singular: "Revenue", dot: "bg-success", tone: "text-success" },
  EXPENSE: { label: "Expenses", singular: "Expense", dot: "bg-danger", tone: "text-danger" },
};
