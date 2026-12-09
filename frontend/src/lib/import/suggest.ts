/**
 * First guesses for an imported row: a category from words in its description, a transfer
 * when it says so, and a project from the name in the file. Every guess is shown as a
 * suggestion and can be changed before anything is saved.
 */

export interface CategoryOption {
  id: string;
  name: string;
  type: string;
}

/** Order matters: the first rule whose words appear wins ("cement and transport" is materials). */
const RULES: { words: RegExp; account: RegExp }[] = [
  { words: /scaffold|backho(e|le)|excavat|\bhire\b|rental|tipper|crane|compactor/i, account: /equipment hire|plant hire|\bhire\b/i },
  { words: /workmanship|laying|labou?r|carpent|mason|bending|clearing|digging|wages?|artisan|daily rate/i, account: /direct labou?r|labou?r|wages/i },
  { words: /cement|sand|block|rods?\b|rebar|iron|steel|wire|plumbing|\bpop\b|gravel|stone|chipping|timber|wood|roofing|paint|tiles?|material/i, account: /direct materials|materials/i },
  { words: /survey|architect|engineer|consult|legal|lawyer|audit|accountant fee/i, account: /professional/i },
  { words: /transport|\btnt\b|t&t|fuel|petrol|petro\b|diesel|\bfare\b|delivery|uber|bolt/i, account: /fuel|transport/i },
  { words: /\brent\b/i, account: /^rent$|rent\b/i },
  { words: /electric|\becg\b|water bill|internet|airtime|data bundle|utilit/i, account: /utilit|telephone|communicat/i },
  { words: /food|fruit|waakye|lunch|provision|refreshment|welfare|snack/i, account: /welfare|entertain|sundry/i },
  { words: /salary|salaries/i, account: /salar/i },
  { words: /interest|bank charge|charges|commission|e-?levy/i, account: /bank charge|interest|finance/i },
];

const TRANSFER = /\btransfer\b|\btrf\b|\bsweep\b|from .*bank|to .*bank/i;

/** The category whose name fits a rule matched by the row's words, or null. */
export function suggestCategory(text: string, categories: CategoryOption[]): string | null {
  for (const rule of RULES) {
    if (!rule.words.test(text)) continue;
    const match = categories.find((c) => c.type === "EXPENSE" && rule.account.test(c.name));
    if (match) return match.id;
  }
  return null;
}

const STOP = new Set(["bank", "account", "current", "savings", "limited", "ltd", "the", "momo", "mobile", "money", "cash", "merchant", "wallet"]);
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));

/**
 * Transfers: the other account when its name shares a distinctive word with the row
 * ("Transfer from Guaranty Trust Bank" → "Guaranty Trust"), or undefined when the row is
 * a transfer but the account is unclear, or null when the row is not a transfer at all.
 */
export function suggestTransfer(
  text: string,
  accounts: { id: string; name: string; institution: string | null }[],
): string | null | undefined {
  if (!TRANSFER.test(text)) return null;
  const rowWords = new Set(words(text));
  const hits = accounts.filter((a) => words(`${a.name} ${a.institution ?? ""}`).some((w) => rowWords.has(w)));
  return hits.length === 1 ? hits[0].id : undefined;
}

/** "EAST LEGON HILLS" and "East Legon Hill" are the same project name. */
export function projectKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w))
    .join(" ");
}

/** A short code from a project name: "East Legon Hills" → "ELH". */
export function projectCode(name: string, taken: Set<string>): string {
  const initials = name
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase())
    .join("")
    .slice(0, 6) || "PRJ";
  let code = initials;
  for (let n = 2; taken.has(code.toLowerCase()); n += 1) code = `${initials}${n}`;
  return code;
}

/** "EAST LEGON HILLS " → "East Legon Hills" */
export function titleCase(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

const KIND_WORDS: [RegExp, string][] = [
  [/\b(momo|mobile money|mtn|vodafone|telecel|airteltigo|at money|wallet)\b/i, "MOBILE_MONEY"],
  [/\b(cash|petty|till|imprest)\b/i, "CASH"],
  [/\b(bank|current|savings|cheque)\b/i, "BANK"],
];

/**
 * The account an "Account" cell such as "GCB", "Petty cash" or "MoMo" names: by its name or
 * institution first, then by kind when only one account is of that kind; undefined when unclear.
 */
export function matchAccount(
  label: string,
  accounts: { id: string; name: string; institution: string | null; kind: string }[],
): string | undefined {
  const key = projectKey(label);
  if (!key) return undefined;
  const exact = accounts.filter((a) => projectKey(a.name) === key);
  if (exact.length === 1) return exact[0].id;
  const labelWords = new Set(words(label));
  const named = accounts.filter((a) => words(`${a.name} ${a.institution ?? ""}`).some((w) => labelWords.has(w)));
  if (named.length === 1) return named[0].id;
  for (const [pattern, kind] of KIND_WORDS) {
    if (!pattern.test(label)) continue;
    const ofKind = (named.length ? named : accounts).filter((a) => a.kind === kind);
    if (ofKind.length === 1) return ofKind[0].id;
  }
  return undefined;
}
