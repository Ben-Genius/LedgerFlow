"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type DragEvent } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ClipboardPaste,
  Columns3,
  FileSpreadsheet,
  FileUp,
  FolderKanban,
  Landmark,
  Scale,
  Upload,
} from "lucide-react";
import { useOrg } from "@/lib/providers/org-provider";
import { useToast } from "@/lib/providers/toast-provider";
import { useApi, errorMessage } from "@/lib/hooks/use-api";
import { projectsApi, transactionsApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/client";
import type {
  FinancialAccount,
  ImportResult,
  ImportRowInput,
  ImportRowReport,
  LedgerAccount,
  PostManyResult,
  Project,
} from "@/lib/api/types";
import { formatDate, formatMoney } from "@/lib/format";
import { TYPE_META } from "@/lib/account-types";
import {
  centsToString,
  decodeBytes,
  detectHeaderRow,
  guessDateOrder,
  guessRoles,
  parseDelimited,
  readStatement,
  ROLE_LABELS,
  type ColumnRole,
  type DateOrder,
  type StatementRow,
} from "@/lib/import/statement";
import { readWorkbook, type Sheet } from "@/lib/import/xlsx";
import { matchAccount, projectCode, projectKey, suggestCategory, suggestTransfer, titleCase } from "@/lib/import/suggest";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, Textarea } from "@/components/ui/input";
import { EmptyState, PageHeader, SearchInput } from "@/components/ui/misc";
import { SearchSelect, type SearchSelectOption } from "@/components/ui/search-select";
import { StatCard } from "@/components/ui/stat-card";
import { Table, TableWrap, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { NoCompany } from "@/components/finance/states";

type Step = "upload" | "columns" | "review" | "done";
type View = "all" | "attention" | "excluded";

/** A file row being reviewed. `category` is a ledger account id, or "fa:<id>" for a transfer. */
interface ReviewRow extends StatementRow {
  include: boolean;
  category: string;
  suggested: boolean;
}

const STEPS: { key: Step; label: string }[] = [
  { key: "upload", label: "Upload" },
  { key: "columns", label: "Match columns" },
  { key: "review", label: "Review" },
  { key: "done", label: "Done" },
];
const PAGE = 150;
const ROLES = Object.keys(ROLE_LABELS) as ColumnRole[];

export default function ImportTransactionsPage() {
  const { organisation, entity, currency, can, ready } = useOrg();
  const toast = useToast();
  const router = useRouter();
  const entityId = entity?.id ?? null;
  const allowed = can("imports.manage") && can("transactions.create");

  const accounts = useApi<FinancialAccount[]>(entityId && allowed ? `/legal-entities/${entityId}/financial-accounts` : null);
  const ledger = useApi<LedgerAccount[]>(entityId && allowed ? `/legal-entities/${entityId}/accounts` : null);
  const projects = useApi<Project[]>(entityId && allowed && can("projects.view") ? `/legal-entities/${entityId}/projects` : null);

  const [step, setStep] = useState<Step>("upload");
  const [accountId, setAccountId] = useState("");
  const [fileName, setFileName] = useState("");
  const [paste, setPaste] = useState("");
  const [grid, setGrid] = useState<string[][]>([]);
  /** The sheets of an Excel workbook, when the file was one; the grid is the chosen sheet. */
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState<number | null>(null);
  const [roles, setRoles] = useState<ColumnRole[]>([]);
  const [order, setOrder] = useState<DateOrder>("dmy");
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [projectMap, setProjectMap] = useState<Record<string, string>>({});
  /** An "Account" cell of the file (as projectKey) → the bank, MoMo or cash account it means. */
  const [accountMap, setAccountMap] = useState<Record<string, string>>({});
  const [reports, setReports] = useState<Map<number, ImportRowReport>>(new Map());
  const [checking, setChecking] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [postResult, setPostResult] = useState<PostManyResult | null>(null);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>("all");
  const [limit, setLimit] = useState(PAGE);
  const [creating, setCreating] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const financial = useMemo(() => (accounts.data ?? []).filter((a) => a.status === "ACTIVE"), [accounts.data]);
  const account = financial.find((a) => a.id === accountId) ?? null;
  const hasAccountColumn = roles.includes("account");
  /** The account a row goes into: the one its Account cell names, else the one chosen at upload. */
  const rowAccount = (r: StatementRow, map = accountMap) => (r.account && map[projectKey(r.account)]) || accountId;
  const categories = useMemo(() => {
    const moneyLedgers = new Set((accounts.data ?? []).map((a) => a.ledgerAccountId));
    return (ledger.data ?? []).filter((a) => a.status === "ACTIVE" && a.isPostable && !moneyLedgers.has(a.id));
  }, [ledger.data, accounts.data]);
  const categoryOptions = useMemo<SearchSelectOption[]>(() => {
    const TYPE_ORDER = ["ASSET", "EXPENSE", "REVENUE", "LIABILITY", "EQUITY"] as const;
    const byType = (type: (typeof TYPE_ORDER)[number]) =>
      categories
        .filter((c) => c.type === type)
        .map((c) => ({ value: c.id, label: `${c.code} · ${c.name}`, group: TYPE_META[type].label }));
    // Assets and the bank, cash and mobile money accounts come first: they are the ones
    // people look for when money moves between their own accounts.
    return [
      ...byType("ASSET"),
      ...financial
        .filter((a) => hasAccountColumn || a.id !== accountId)
        .map((a) => ({ value: `fa:${a.id}`, label: a.name, hint: "Transfer", group: "Bank, cash & mobile money (transfer)" })),
      ...TYPE_ORDER.filter((t) => t !== "ASSET").flatMap(byType),
    ];
  }, [categories, financial, accountId, hasAccountColumn]);
  const activeProjects = useMemo(() => (projects.data ?? []).filter((p) => p.status === "ACTIVE"), [projects.data]);

  // ── Step 1: read the file ────────────────────────────────────────
  function load(text: string, name: string) {
    setSheets([]);
    loadGrid(parseDelimited(text), name);
  }

  function loadGrid(parsed: string[][], name: string) {
    setError(null);
    if (parsed.filter((r) => r.some(Boolean)).length < 2) {
      setError("That file has no rows LedgerFlow can read. Check it holds the transactions, or copy the cells and paste them.");
      return;
    }
    const header = detectHeaderRow(parsed);
    setGrid(parsed);
    setHeaderRow(header);
    setRoles(header === null ? parsed[0].map(() => "ignore") : guessRoles(parsed[header]));
    setOrder(guessDateOrder(parsed.map((r) => r[0] ?? "")));
    setFileName(name);
    setStep("columns");
  }

  async function readFile(file: File) {
    const bytes = await file.arrayBuffer();
    const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
    // .xlsx files are zips ("PK"); the old binary .xls starts D0 CF 11 E0.
    if (head[0] === 0xd0 && head[1] === 0xcf) {
      setError("That is an old Excel 97–2003 (.xls) workbook. In Excel choose File → Save As → Excel Workbook (.xlsx) or CSV, then upload it again.");
      return;
    }
    if (head[0] === 0x50 && head[1] === 0x4b) {
      try {
        const found = await readWorkbook(bytes);
        if (found.length === 0) {
          setError("That workbook has no filled-in sheets.");
          return;
        }
        // Start on the sheet with the most rows: usually the transactions, not a cover sheet.
        const best = found.reduce((top, sheet, i) => (sheet.rows.length > found[top].rows.length ? i : top), 0);
        setSheets(found);
        setSheetIndex(best);
        loadGrid(found[best].rows, file.name);
      } catch {
        setError("LedgerFlow couldn't read that workbook. Save it as CSV, or copy the cells and paste them below.");
      }
      return;
    }
    load(decodeBytes(bytes), file.name);
  }

  function chooseSheet(index: number) {
    setSheetIndex(index);
    loadGrid(sheets[index].rows, fileName);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (file) void readFile(file);
  }

  // ── Step 2: columns ──────────────────────────────────────────────
  const width = useMemo(() => Math.max(0, ...grid.slice(0, 200).map((r) => r.length)), [grid]);
  const preview = useMemo(
    () => (step === "columns" ? readStatement(grid, headerRow, roles, order) : null),
    [step, grid, headerRow, roles, order],
  );
  const hasAmount = roles.includes("out") || roles.includes("in") || roles.includes("amount");
  const columnsReady = roles.includes("date") && (roles.includes("description") || roles.includes("counterparty")) && hasAmount;

  function setRole(index: number, role: ColumnRole) {
    setRoles((current) => {
      const next = Array.from({ length: width }, (_, i) => current[i] ?? "ignore");
      if (role !== "ignore") next.forEach((r, i) => r === role && (next[i] = "ignore"));
      next[index] = role;
      return next;
    });
  }

  async function toReview() {
    if (!preview || !organisation || !entity) return;
    const projectIds = new Map(activeProjects.map((p) => [projectKey(p.name), p.id]));
    activeProjects.forEach((p) => projectIds.set(projectKey(p.code), p.id));
    const map: Record<string, string> = {};
    for (const row of preview.rows) {
      const key = projectKey(row.project);
      if (key && !(key in map)) map[key] = projectIds.get(key) ?? "";
    }
    const accountsFound: Record<string, string> = {};
    for (const row of preview.rows) {
      const key = projectKey(row.account);
      if (key && !(key in accountsFound)) accountsFound[key] = matchAccount(row.account, financial) ?? "";
    }
    const next: ReviewRow[] = preview.rows.map((row) => {
      const text = `${row.description} ${row.counterparty}`;
      const own = (row.account && accountsFound[projectKey(row.account)]) || accountId;
      const transfer = suggestTransfer(text, financial.filter((a) => a.id !== own));
      const category = transfer ? `fa:${transfer}` : transfer === undefined ? "" : (suggestCategory(text, categories) ?? "");
      return {
        ...row,
        description: fallbackDescription(row),
        include: row.kind === "transaction" && row.problems.length === 0,
        category,
        suggested: Boolean(category),
      };
    });
    setProjectMap(map);
    setAccountMap(accountsFound);
    setRows(next);
    setResult(null);
    setPostResult(null);
    setView("all");
    setSearch("");
    setLimit(PAGE);
    setStep("review");
    await check(next, true, accountsFound);
  }

  /** Statements often leave the narration blank (bank charges, levies); the server needs some text. */
  function fallbackDescription(r: { description: string; counterparty: string; reference: string; direction: "IN" | "OUT" }) {
    return r.description.trim() || r.counterparty.trim() || (r.reference.trim() && `Ref ${r.reference.trim()}`) || (r.direction === "IN" ? "Money in" : "Money out");
  }

  // ── Step 3: review ───────────────────────────────────────────────
  function payload(list: ReviewRow[], accountsByLabel = accountMap): ImportRowInput[] {
    return list
      .filter((r) => r.include && r.kind === "transaction" && r.date)
      .map((r) => {
        const transfer = r.category.startsWith("fa:") ? r.category.slice(3) : undefined;
        const projectId = transfer ? undefined : projectMap[projectKey(r.project)] || undefined;
        return {
          line: r.line,
          financialAccountId: rowAccount(r, accountsByLabel) || undefined,
          direction: r.direction,
          transactionDate: r.date!,
          description: fallbackDescription(r).slice(0, 500),
          counterparty: r.counterparty ? r.counterparty.slice(0, 200) : null,
          reference: r.reference ? r.reference.slice(0, 100) : null,
          amount: centsToString(r.cents),
          categoryAccountId: transfer ? undefined : r.category || undefined,
          otherFinancialAccountId: transfer,
          projectId,
        };
      });
  }

  /** Asks the server about duplicates and closed months; nothing is saved. */
  async function check(list: ReviewRow[], firstTime = false, accountsByLabel = accountMap) {
    if (!organisation || !entity) return;
    const body = payload(
      list.map((r) => ({ ...r, include: r.kind === "transaction" && r.problems.length === 0 })),
      accountsByLabel,
    );
    if (body.length === 0) return;
    setChecking(true);
    try {
      const res = await transactionsApi.import(organisation.id, entity.id, { financialAccountId: accountId || undefined, dryRun: true, rows: body });
      const map = new Map(res.rows.map((r) => [r.line, r]));
      setReports(map);
      if (firstTime) {
        // Rows that look already recorded, and the second half of a transfer the file shows from
        // both accounts, start unticked.
        setRows((current) =>
          current.map((r) => (map.get(r.line)?.duplicateOf || map.get(r.line)?.transferPairOf ? { ...r, include: false } : r)),
        );
      }
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setChecking(false);
    }
  }

  function update(lines: Set<number>, patch: Partial<ReviewRow>) {
    setRows((current) => current.map((r) => (lines.has(r.line) ? { ...r, ...patch } : r)));
  }

  const needsCategory = (r: ReviewRow) => r.include && !r.category;
  const attention = (r: ReviewRow) => {
    const report = reports.get(r.line);
    return needsCategory(r) || r.problems.length > 0 || Boolean(r.balanceMismatch) || Boolean(report?.warnings.length) || Boolean(report?.errors.length && r.category);
  };
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (view === "excluded" && r.include) return false;
      if (view === "attention" && !attention(r)) return false;
      if (!term) return true;
      return `${r.description} ${r.counterparty} ${r.project} ${r.reference}`.toLowerCase().includes(term);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, view, search, reports]);

  const included = rows.filter((r) => r.include && r.kind === "transaction");
  const missing = included.filter((r) => !r.category).length;
  const totals = included.reduce(
    (acc, r) => (r.direction === "IN" ? { ...acc, in: acc.in + r.cents } : { ...acc, out: acc.out + r.cents }),
    { in: BigInt(0), out: BigInt(0) },
  );
  const balance = useMemo(() => readSummary(rows), [rows]);
  const accountLabels = useMemo(() => {
    const labels = new Map<string, { label: string; count: number }>();
    for (const r of rows) {
      const key = projectKey(r.account);
      if (!key || r.kind !== "transaction") continue;
      const entry = labels.get(key) ?? { label: r.account, count: 0 };
      entry.count += 1;
      labels.set(key, entry);
    }
    return [...labels.entries()];
  }, [rows]);
  const usedAccounts = new Set(included.map((r) => rowAccount(r)).filter(Boolean));
  const accountName = (id: string) => financial.find((a) => a.id === id)?.name ?? "";
  const intoText =
    usedAccounts.size > 1 ? `${usedAccounts.size} accounts` : accountName([...usedAccounts][0] ?? accountId) || "—";
  const unassigned = included.filter((r) => !rowAccount(r)).length;
  const projectLabels = useMemo(() => {
    const labels = new Map<string, { label: string; count: number }>();
    for (const r of rows) {
      const key = projectKey(r.project);
      if (!key || !r.include) continue;
      const entry = labels.get(key) ?? { label: r.project, count: 0 };
      entry.count += 1;
      labels.set(key, entry);
    }
    return [...labels.entries()];
  }, [rows]);

  async function createProject(key: string, label: string) {
    if (!organisation || !entity) return;
    setCreating(key);
    try {
      const taken = new Set((projects.data ?? []).map((p) => p.code.toLowerCase()));
      const created = await projectsApi.create(organisation.id, entity.id, { code: projectCode(label, taken), name: titleCase(label) });
      await projects.mutate();
      setProjectMap((m) => ({ ...m, [key]: created.id }));
      toast.success("Project created", created.name);
    } catch (caught) {
      toast.error("Could not create the project", errorMessage(caught));
    } finally {
      setCreating(null);
    }
  }

  async function runImport() {
    if (!organisation || !entity) return;
    setImporting(true);
    setError(null);
    try {
      const res = await transactionsApi.import(organisation.id, entity.id, { financialAccountId: accountId || undefined, dryRun: false, rows: payload(rows) });
      setResult(res);
      setStep("done");
    } catch (caught) {
      if (caught instanceof ApiError && caught.details && typeof caught.details === "object" && "rows" in caught.details) {
        const bad = (caught.details as { rows: ImportRowReport[] }).rows;
        setReports((m) => new Map([...m, ...bad.map((r) => [r.line, r] as const)]));
        setView("attention");
      }
      setError(errorMessage(caught));
    } finally {
      setImporting(false);
    }
  }

  async function postAll() {
    if (!organisation || !entity || !result) return;
    setPosting(true);
    try {
      const res = await transactionsApi.postMany(organisation.id, entity.id, result.ids);
      setPostResult(res);
      toast.success(`${res.posted} transaction${res.posted === 1 ? "" : "s"} posted`);
    } catch (caught) {
      toast.error("Could not post", errorMessage(caught));
    } finally {
      setPosting(false);
    }
  }

  function restart() {
    setStep("upload");
    setGrid([]);
    setRows([]);
    setPaste("");
    setFileName("");
    setReports(new Map());
    setResult(null);
    setPostResult(null);
    setError(null);
  }

  if (!ready) return <NoCompany />;
  if (!allowed) {
    return (
      <Card>
        <EmptyState
          icon={<FileUp className="size-5" />}
          title="Importing needs the import permission"
          description="Ask an owner or administrator to give your role “Import Excel and CSV files”."
        />
      </Card>
    );
  }

  const money = (cents: bigint) => formatMoney(centsToString(cents), currency);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Import transactions"
        description="Bring in a bank, MoMo or cash statement from Excel. Nothing is saved until you import, and everything arrives as a draft."
        actions={
          <Button variant="ghost" onClick={() => router.push("/transactions")}>
            <ArrowLeft className="size-3.5" /> Transactions
          </Button>
        }
      />

      <ol className="flex flex-wrap items-center gap-2 text-[13px]" aria-label="Import steps">
        {STEPS.map((s, index) => {
          const current = STEPS.findIndex((x) => x.key === step);
          return (
            <li key={s.key} className="flex items-center gap-2">
              <span
                className={cn(
                  "flex items-center gap-2 rounded-full border px-3 py-1",
                  index === current
                    ? "border-foreground bg-foreground text-background"
                    : index < current
                      ? "border-line bg-surface text-foreground"
                      : "border-line text-faint",
                )}
                aria-current={index === current ? "step" : undefined}
              >
                <span className="font-mono text-[11px]">{index + 1}</span> {s.label}
              </span>
              {index < STEPS.length - 1 ? <span className="h-px w-5 bg-line" aria-hidden /> : null}
            </li>
          );
        })}
      </ol>

      {error ? (
        <div role="alert" className="rounded-lg border border-danger/25 bg-danger-soft px-4 py-3 text-[13px] text-danger">
          {error}
        </div>
      ) : null}

      {step === "upload" ? (
        <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
          <Card className="space-y-4 p-5">
            <div>
              <h2 className="text-[15px] font-medium">1. Which account is this statement for?</h2>
              <p className="text-[13px] text-muted">
                Every row moves money in or out of this account. A file covering several accounts needs an Account column
                (e.g. “GCB”, “MoMo”, “Petty cash”); then this is only for rows that leave it blank, and you can skip it.
              </p>
            </div>
            <SearchSelect
              id="import-account"
              value={accountId}
              onChange={setAccountId}
              placeholder="Choose a bank, MoMo or cash account"
              options={financial.map((a) => ({
                value: a.id,
                label: a.name,
                hint: formatMoney(a.balance, a.currency),
                group: a.kind === "BANK" ? "Bank" : a.kind === "MOBILE_MONEY" ? "Mobile money" : "Cash",
              }))}
            />
            {financial.length === 0 && !accounts.isLoading ? (
              <p className="text-[12.5px] text-muted">
                No accounts yet. <Link className="text-primary hover:underline" href="/accounts">Add the account first</Link>, with its opening balance.
              </p>
            ) : null}
            <div className="rounded-lg border border-line bg-surface-2/60 p-3.5 text-[12.5px] leading-5 text-muted">
              <p className="font-medium text-foreground">What a good file looks like</p>
              One row per payment or receipt, with a date, a description and the amount, in one “Amount” column or separate
              money in and money out columns. Title rows, a running balance and a “Received by” or “Project” column are all
              fine.
            </div>
          </Card>

          <Card className="space-y-4 p-5">
            <div>
              <h2 className="text-[15px] font-medium">2. Add the statement</h2>
              <p className="text-[13px] text-muted">An Excel workbook or CSV file, or cells copied straight from Excel or Google Sheets.</p>
            </div>
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={onDrop}
              className="flex flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border border-dashed border-line-strong bg-surface-2/40 px-4 py-8 text-center"
            >
              <FileSpreadsheet className="size-6 text-primary" aria-hidden />
              <p className="text-[13.5px] font-medium">Drop an Excel or CSV file here</p>
              <p className="text-[12px] text-muted">.xlsx, .csv or .tsv</p>
              <input
                ref={fileInput}
                type="file"
                accept=".xlsx,.xls,.csv,.tsv,.txt,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="sr-only"
                id="import-file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void readFile(file);
                  e.target.value = "";
                }}
              />
              <Button variant="secondary" size="sm" onClick={() => fileInput.current?.click()}>
                <Upload className="size-3.5" /> Choose file
              </Button>
            </div>
            <Textarea
              label="Or paste from Excel"
              id="import-paste"
              rows={4}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              placeholder="Select the cells in Excel, including the header row, copy and paste here"
              className="font-mono text-[12px]"
            />
            <Button variant="primary" disabled={!paste.trim()} onClick={() => load(paste, "Pasted cells")}>
              <ClipboardPaste className="size-3.5" /> Use pasted cells
            </Button>
          </Card>
        </div>
      ) : null}

      {step === "columns" && preview ? (
        <Card className="overflow-hidden">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-5 py-4">
            <div>
              <h2 className="flex items-center gap-2 text-[15px] font-medium">
                <Columns3 className="size-4 text-primary" /> Match the columns
              </h2>
              <p className="text-[13px] text-muted">
                {fileName} · LedgerFlow guessed from the headers; change any that are wrong.
              </p>
            </div>
            <div className="flex flex-wrap items-end gap-3">
              {sheets.length > 1 ? (
                <Select label="Sheet" value={String(sheetIndex)} onChange={(e) => chooseSheet(Number(e.target.value))} fieldClassName="w-48">
                  {sheets.map((sheet, i) => (
                    <option key={i} value={i}>
                      {sheet.name}
                    </option>
                  ))}
                </Select>
              ) : null}
              <Select
                label="Header row"
                value={headerRow === null ? "" : String(headerRow)}
                onChange={(e) => {
                  const index = e.target.value === "" ? null : Number(e.target.value);
                  setHeaderRow(index);
                  setRoles(index === null ? grid[0].map(() => "ignore") : guessRoles(grid[index]));
                }}
                fieldClassName="w-56"
              >
                <option value="">No header row</option>
                {grid.slice(0, 30).map((r, i) =>
                  r.some(Boolean) ? (
                    <option key={i} value={i}>
                      Row {i + 1}: {r.filter(Boolean).slice(0, 3).join(" · ").slice(0, 40)}
                    </option>
                  ) : null,
                )}
              </Select>
              <Select label="Dates are written" value={order} onChange={(e) => setOrder(e.target.value as DateOrder)} fieldClassName="w-48">
                <option value="dmy">Day first (30/11/2026)</option>
                <option value="mdy">Month first (11/30/2026)</option>
              </Select>
            </div>
          </div>
          <TableWrap>
            <Table>
              <THead>
                <tr>
                  <Th className="w-56">Column in your file</Th>
                  <Th className="w-60">Use it as</Th>
                  <Th>Examples</Th>
                </tr>
              </THead>
              <TBody>
                {Array.from({ length: width }, (_, i) => {
                  const samples = grid
                    .slice((headerRow ?? -1) + 1)
                    .map((r) => r[i])
                    .filter(Boolean)
                    .slice(0, 4);
                  if (samples.length === 0 && !(headerRow !== null && grid[headerRow][i])) return null;
                  return (
                    <Tr key={i}>
                      <Td className="text-[13px] font-medium">
                        {headerRow !== null && grid[headerRow][i] ? grid[headerRow][i] : `Column ${String.fromCharCode(65 + (i % 26))}`}
                      </Td>
                      <Td>
                        <Select aria-label={`Use column ${i + 1} as`} value={roles[i] ?? "ignore"} onChange={(e) => setRole(i, e.target.value as ColumnRole)}>
                          {ROLES.map((role) => (
                            <option key={role} value={role}>
                              {ROLE_LABELS[role]}
                            </option>
                          ))}
                        </Select>
                      </Td>
                      <Td className="text-[12.5px] text-muted">
                        <span className="line-clamp-1">{samples.join("  ·  ")}</span>
                      </Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          </TableWrap>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-4">
            <p className="text-[13px] text-muted">
              {columnsReady ? (
                <>
                  Found <strong className="text-foreground">{preview.rows.filter((r) => r.kind === "transaction").length} transactions</strong>
                  {preview.rows.some((r) => r.kind === "opening") ? " and an opening balance" : ""}
                  {preview.summary.hasBalance
                    ? preview.summary.mismatches === 0
                      ? " · the running balance agrees on every row"
                      : ` · the running balance disagrees on ${preview.summary.mismatches} row${preview.summary.mismatches === 1 ? "" : "s"}`
                    : ""}
                  .
                </>
              ) : (
                "Choose at least a Date column, a Description (or Paid to) column, and the amount column or columns."
              )}
              {columnsReady && !accountId && !hasAccountColumn ? (
                <span className="block text-warning">Go back and choose the account, or mark the file&apos;s Account column.</span>
              ) : null}
            </p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={restart}>
                Start again
              </Button>
              <Button variant="primary" disabled={!columnsReady || (!accountId && !hasAccountColumn)} onClick={() => void toReview()}>
                Review rows
              </Button>
            </div>
          </div>
        </Card>
      ) : null}

      {step === "review" ? (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            <StatCard
              label="To import"
              icon={<FileUp />}
              tone="primary"
              value={String(included.length)}
              hint={`of ${rows.filter((r) => r.kind === "transaction").length} in the file · into ${intoText}`}
            />
            <StatCard label="Money in" icon={<ArrowDownLeft />} tone="success" value={money(totals.in)} hint="Ticked rows" />
            <StatCard label="Money out" icon={<ArrowUpRight />} tone="danger" value={money(totals.out)} hint="Ticked rows" />
            <StatCard
              label="Balance check"
              icon={<Scale />}
              tone={balance.mismatches ? "warning" : "success"}
              value={!balance.hasBalance ? "—" : balance.mismatches ? `${balance.mismatches} off` : "Agrees"}
              hint={
                balance.hasBalance && balance.opening !== null && balance.closing !== null
                  ? `${money(balance.opening)} → ${money(balance.closing)}`
                  : balance.hasBalance
                    ? "Checked per account"
                    : "No running balance column"
              }
            />
          </div>

          {accountLabels.length > 0 ? (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-[15px] font-medium">
                <Landmark className="size-4 text-primary" /> Accounts in the file
              </h2>
              <p className="mb-3 text-[13px] text-muted">
                Each row goes into the account its Account column names.
                {accountId ? ` Rows with a blank or unmatched account go into ${account?.name}.` : ""}
                {unassigned ? ` ${unassigned} ticked row${unassigned === 1 ? " has" : "s have"} no account yet.` : ""}
              </p>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {accountLabels.map(([key, { label, count }]) => (
                  <div key={key} className="rounded-lg border border-line p-3">
                    <p className="mb-2 flex items-center justify-between gap-2 text-[13px]">
                      <span className="truncate font-medium">{label}</span>
                      <span className="shrink-0 text-muted">{count} rows</span>
                    </p>
                    <SearchSelect
                      size="sm"
                      aria-label={`Account for ${label}`}
                      value={accountMap[key] ?? ""}
                      onChange={(value) => {
                        const next = { ...accountMap, [key]: value };
                        setAccountMap(next);
                        void check(rows, false, next);
                      }}
                      placeholder={accountId ? `Use ${account?.name}` : "Choose the account"}
                      options={financial.map((a) => ({ value: a.id, label: a.name, hint: formatMoney(a.balance, a.currency) }))}
                    />
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {projectLabels.length > 0 && can("projects.view") ? (
            <Card className="p-5">
              <h2 className="flex items-center gap-2 text-[15px] font-medium">
                <FolderKanban className="size-4 text-primary" /> Projects in the file
              </h2>
              <p className="mb-3 text-[13px] text-muted">Tag these rows to a LedgerFlow project, so their costs show in its profit.</p>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {projectLabels.map(([key, { label, count }]) => (
                  <div key={key} className="rounded-lg border border-line p-3">
                    <p className="mb-2 flex items-center justify-between gap-2 text-[13px]">
                      <span className="truncate font-medium">{label}</span>
                      <span className="shrink-0 text-muted">{count} rows</span>
                    </p>
                    <div className="flex items-center gap-2">
                      <SearchSelect
                        size="sm"
                        aria-label={`Project for ${label}`}
                        className="flex-1"
                        value={projectMap[key] ?? ""}
                        onChange={(value) => setProjectMap((m) => ({ ...m, [key]: value }))}
                        placeholder="No project"
                        options={[
                          { value: "", label: "No project" },
                          ...activeProjects.map((p) => ({ value: p.id, label: `${p.code} · ${p.name}` })),
                        ]}
                      />
                      {!projectMap[key] && can("projects.manage") ? (
                        <Button size="sm" variant="subtle" loading={creating === key} onClick={() => void createProject(key, label)}>
                          Create
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-4">
              <SearchInput value={search} onChange={setSearch} placeholder="Find rows, e.g. cement" className="w-full sm:w-64" />
              <Select aria-label="Show" value={view} onChange={(e) => setView(e.target.value as View)} fieldClassName="w-48">
                <option value="all">All rows ({rows.length})</option>
                <option value="attention">Needs a look ({rows.filter(attention).length})</option>
                <option value="excluded">Not importing ({rows.filter((r) => !r.include).length})</option>
              </Select>
              <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                <span className="text-[12.5px] text-muted">
                  Category for the {shown.filter((r) => r.include && r.kind === "transaction").length} rows shown
                </span>
                <SearchSelect
                  size="sm"
                  aria-label="Set the category for every row shown"
                  className="w-64"
                  value=""
                  onChange={(value) =>
                    update(new Set(shown.filter((r) => r.include && r.kind === "transaction").map((r) => r.line)), { category: value, suggested: false })
                  }
                  placeholder="Set category…"
                  options={categoryOptions}
                />
              </div>
            </div>
            <TableWrap scroll>
              <Table className="min-w-[1040px]">
                <THead sticky>
                  <tr>
                    <Th className="w-12">
                      <input
                        type="checkbox"
                        aria-label="Import every row shown"
                        className="size-4 accent-[var(--primary)]"
                        checked={shown.some((r) => r.kind === "transaction") && shown.filter((r) => r.kind === "transaction" && !r.problems.length).every((r) => r.include)}
                        onChange={(e) =>
                          update(new Set(shown.filter((r) => r.kind === "transaction" && !r.problems.length).map((r) => r.line)), { include: e.target.checked })
                        }
                      />
                    </Th>
                    <Th className="w-28">Date</Th>
                    <Th>Description</Th>
                    <Th className="w-36">Project</Th>
                    <Th className="w-32 text-right">In</Th>
                    <Th className="w-32 text-right">Out</Th>
                    <Th className="w-72">Category</Th>
                  </tr>
                </THead>
                <TBody>
                  {shown.slice(0, limit).map((r) => {
                    const report = reports.get(r.line);
                    const notes = [
                      ...r.problems.map((p) => ({ tone: "danger" as const, text: p })),
                      ...(needsCategory(r) ? [{ tone: "danger" as const, text: "Choose a category" }] : []),
                      ...(r.include && r.category ? (report?.errors ?? []).filter((e) => !/Choose a category/.test(e)).map((e) => ({ tone: "danger" as const, text: e })) : []),
                      ...(report?.warnings ?? []).map((w) => ({ tone: "warning" as const, text: w })),
                      ...(r.balanceMismatch
                        ? [{ tone: "warning" as const, text: `Balance in the file is ${money(r.balanceMismatch.file)}; the rows above add up to ${money(r.balanceMismatch.expected)}` }]
                        : []),
                    ];
                    if (r.kind === "opening") {
                      return (
                        <Tr key={r.line} className="bg-surface-2/50">
                          <Td />
                          <Td className="text-[13px] text-muted">{r.date ? formatDate(r.date) : r.rawDate}</Td>
                          <Td colSpan={5} className="text-[13px] text-muted">
                            Opening balance {r.balance !== null ? money(r.balance) : ""} · not imported. {accountName(rowAccount(r)) || "The account"}&apos;s own
                            balance in LedgerFlow is{" "}
                            {(() => {
                              const own = financial.find((a) => a.id === rowAccount(r));
                              return own ? formatMoney(own.balance, own.currency) : "—";
                            })()}
                            .
                          </Td>
                        </Tr>
                      );
                    }
                    return (
                      <Tr key={r.line} className={cn(!r.include && "opacity-55")}>
                        <Td>
                          <input
                            type="checkbox"
                            aria-label={`Import row ${r.line}`}
                            className="size-4 accent-[var(--primary)]"
                            checked={r.include}
                            disabled={r.problems.length > 0}
                            onChange={(e) => update(new Set([r.line]), { include: e.target.checked })}
                          />
                        </Td>
                        <Td className="whitespace-nowrap text-[13px]">
                          {r.date ? formatDate(r.date) : <span className="text-danger">{r.rawDate || "—"}</span>}
                          <span className="block font-mono text-[11px] text-faint">row {r.line}</span>
                        </Td>
                        <Td>
                          <p className="text-[13px] font-medium">{r.description}</p>
                          {r.counterparty || hasAccountColumn ? (
                            <p className="text-[12px] text-muted">
                              {[hasAccountColumn ? accountName(rowAccount(r)) || "No account" : "", r.counterparty].filter(Boolean).join(" · ")}
                            </p>
                          ) : null}
                          {notes.map((n, i) => (
                            <p key={i} className={cn("mt-1 flex items-start gap-1 text-[12px]", n.tone === "danger" ? "text-danger" : "text-warning")}>
                              <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden /> {n.text}
                            </p>
                          ))}
                        </Td>
                        <Td className="text-[12.5px] text-muted">
                          {r.project ? (
                            <>
                              {activeProjects.find((p) => p.id === projectMap[projectKey(r.project)])?.code ?? <span className="text-faint">None</span>}
                              <span className="block truncate text-[11px] text-faint">{r.project}</span>
                            </>
                          ) : null}
                        </Td>
                        <Td numeric className="text-[13px] text-success">
                          {r.direction === "IN" ? money(r.cents) : ""}
                        </Td>
                        <Td numeric className="text-[13px]">
                          {r.direction === "OUT" ? money(r.cents) : ""}
                        </Td>
                        <Td>
                          <SearchSelect
                            size="sm"
                            aria-label={`Category for row ${r.line}`}
                            value={r.category}
                            onChange={(value) => update(new Set([r.line]), { category: value, suggested: false, include: true })}
                            placeholder="Choose…"
                            options={categoryOptions}
                            disabled={r.problems.length > 0}
                          />
                          {r.suggested && r.category ? <Badge tone="info" className="mt-1">Suggested</Badge> : null}
                        </Td>
                      </Tr>
                    );
                  })}
                  {shown.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center text-[13px] text-muted">
                        No rows match.
                      </td>
                    </tr>
                  ) : null}
                </TBody>
              </Table>
            </TableWrap>
            {shown.length > limit ? (
              <div className="border-t border-line px-5 py-3 text-center">
                <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + PAGE)}>
                  Show {Math.min(PAGE, shown.length - limit)} more of {shown.length - limit}
                </Button>
              </div>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface-2/40 px-5 py-4">
              <p className="text-[13px] text-muted">
                {missing > 0
                  ? `${missing} ticked row${missing === 1 ? "" : "s"} still need${missing === 1 ? "s" : ""} a category.`
                  : checking
                    ? "Checking for rows already in LedgerFlow…"
                    : `${included.length} rows will arrive as drafts in ${account?.name ?? "the account"}. Nothing reaches the books until someone posts them.`}
              </p>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => setStep("columns")}>
                  Back
                </Button>
                <Button variant="primary" loading={importing} disabled={included.length === 0 || missing > 0 || checking} onClick={() => void runImport()}>
                  Import {included.length} as drafts
                </Button>
              </div>
            </div>
          </Card>
        </>
      ) : null}

      {step === "done" && result ? (
        <Card className="p-6">
          <div className="flex flex-col items-start gap-4 sm:flex-row">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="size-5" />
            </span>
            <div className="flex-1 space-y-3">
              <div>
                <h2 className="text-[17px] font-medium">
                  {result.created} transaction{result.created === 1 ? "" : "s"} imported as drafts
                </h2>
                <p className="text-[13.5px] text-muted">
                  Into {intoText} · {formatMoney(result.summary.moneyIn, currency)} in, {formatMoney(result.summary.moneyOut, currency)} out. They are
                  not in the books yet.
                </p>
              </div>
              {postResult ? (
                <div className="rounded-lg border border-line bg-surface-2/50 p-3.5 text-[13px]">
                  <p className="font-medium">
                    {postResult.posted} posted to the ledger.
                  </p>
                  {postResult.skipped.length ? (
                    <p className="text-warning">
                      {postResult.skipped.length} left as drafts: {[...new Set(postResult.skipped.map((s) => s.reason))].join(", ")}. Reopen the month in
                      Periods, then post them from Transactions.
                    </p>
                  ) : null}
                </div>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {can("transactions.post") && !postResult ? (
                  <Button variant="primary" loading={posting} onClick={() => void postAll()}>
                    Post all {result.created} now
                  </Button>
                ) : null}
                <Button variant="secondary" onClick={() => router.push("/transactions")}>
                  Review in Transactions
                </Button>
                <Button variant="ghost" onClick={restart}>
                  Import another file
                </Button>
              </div>
            </div>
          </div>
        </Card>
      ) : null}
    </div>
  );
}

/** The balance check over the rows as reviewed (the file's own order and figures). */
function readSummary(rows: StatementRow[]) {
  let opening: bigint | null = null;
  let closing: bigint | null = null;
  let mismatches = 0;
  let hasBalance = false;
  for (const r of rows) {
    if (r.balance !== null) hasBalance = true;
    if (r.balanceMismatch) mismatches += 1;
    if (r.kind === "opening" && opening === null) opening = r.balance;
    if (r.balance !== null) closing = r.balance;
  }
  // Opening and closing figures only mean something for a file of one account.
  if (new Set(rows.map((r) => r.account.trim().toLowerCase())).size > 1) return { opening: null, closing: null, mismatches, hasBalance };
  if (opening === null) {
    const first = rows.find((r) => r.kind === "transaction" && r.balance !== null);
    if (first) opening = first.balance! - (first.direction === "IN" ? first.cents : -first.cents);
  }
  return { opening, closing, mismatches, hasBalance };
}
