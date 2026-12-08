import {
  defaultNormalBalance,
  GHANA_SME_TEMPLATE,
  SYSTEM_ACCOUNT_KEYS,
} from './ghana-sme.template.js';

describe('Ghana SME chart template', () => {
  const byCode = new Map(GHANA_SME_TEMPLATE.map((a) => [a.code, a]));

  it('has unique codes', () => {
    expect(byCode.size).toBe(GHANA_SME_TEMPLATE.length);
  });

  it('lists every parent before its children, as a header of the same type', () => {
    const seen = new Set<string>();
    for (const account of GHANA_SME_TEMPLATE) {
      if (account.parent) {
        expect(seen.has(account.parent), `${account.code} parent order`).toBe(
          true,
        );
        const parent = byCode.get(account.parent)!;
        expect(parent.header, `${account.code} parent is a header`).toBe(true);
        expect(parent.type, `${account.code} parent type`).toBe(account.type);
      }
      seen.add(account.code);
    }
  });

  it('defines every system account exactly once, on a postable account unless it is a header slot', () => {
    const keys = GHANA_SME_TEMPLATE.flatMap((a) =>
      a.systemKey ? [a.systemKey] : [],
    );
    expect([...keys].sort()).toEqual([...SYSTEM_ACCOUNT_KEYS].sort());
    for (const a of GHANA_SME_TEMPLATE.filter((x) => x.systemKey)) {
      expect(Boolean(a.header), a.code).toBe(a.systemKey!.endsWith('_header'));
    }
  });

  it('keeps contra accounts the only ones against their normal balance', () => {
    const contra = GHANA_SME_TEMPLATE.filter(
      (a) =>
        a.normalBalance && a.normalBalance !== defaultNormalBalance(a.type),
    ).map((a) => a.code);
    expect(contra.sort()).toEqual(['1590', '3400']);
  });

  it('gives each top-level group a header with no parent', () => {
    const roots = GHANA_SME_TEMPLATE.filter((a) => !a.parent);
    expect(roots.every((a) => a.header)).toBe(true);
    expect(new Set(roots.map((a) => a.type))).toEqual(
      new Set(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']),
    );
  });
});
