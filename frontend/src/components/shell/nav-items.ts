import {
  ArrowLeftRight,
  BookOpen,
  Building2,
  CalendarRange,
  FileText,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  ListTree,
  ReceiptText,
  ScrollText,
  Settings,
  TrendingUp,
  Users,
  UsersRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  permission?: string;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
      { label: "Reports", href: "/reports", icon: TrendingUp, permission: "reports.view" },
    ],
  },
  {
    label: "Money",
    items: [
      { label: "Transactions", href: "/transactions", icon: ArrowLeftRight, permission: "transactions.view" },
      { label: "Accounts", href: "/accounts", icon: Wallet, permission: "accounts.view" },
      { label: "Projects", href: "/projects", icon: FolderKanban, permission: "projects.view" },
    ],
  },
  {
    label: "Sales",
    items: [
      { label: "Invoices", href: "/sales/invoices", icon: FileText, permission: "receivables.view" },
      { label: "Customers", href: "/sales/customers", icon: Users, permission: "receivables.view" },
    ],
  },
  {
    label: "Purchases",
    items: [
      { label: "Bills", href: "/purchases/bills", icon: ReceiptText, permission: "payables.view" },
      { label: "Suppliers", href: "/purchases/suppliers", icon: Building2, permission: "payables.view" },
    ],
  },
  {
    label: "Accounting",
    items: [
      { label: "Chart of accounts", href: "/accounting/chart-of-accounts", icon: ListTree, permission: "accounting.view" },
      { label: "Journals", href: "/accounting/journals", icon: BookOpen, permission: "accounting.view" },
      { label: "Periods", href: "/accounting/periods", icon: CalendarRange, permission: "accounting.view" },
    ],
  },
  {
    label: "Workspace",
    items: [
      { label: "Team & roles", href: "/team", icon: UsersRound, permission: "users.view" },
      { label: "Audit log", href: "/audit", icon: ScrollText, permission: "audit.view" },
      { label: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

export const QUICK_LINKS: NavItem[] = [
  { label: "Trial balance", href: "/reports?tab=trial-balance", icon: Landmark, permission: "reports.view" },
  { label: "General ledger", href: "/reports?tab=general-ledger", icon: BookOpen, permission: "reports.view" },
];
