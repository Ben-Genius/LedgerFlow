import { PERMISSION_GROUPS, PERMISSIONS, SYSTEM_ROLES, withRequiredPermissions } from './permissions.catalog.js';

describe('PERMISSION_GROUPS', () => {
  it('lists every permission exactly once', () => {
    const grouped = PERMISSION_GROUPS.flatMap((group) => group.keys);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(Object.keys(PERMISSIONS).sort());
  });
});

describe('PERMISSION_REQUIRES', () => {
  it('gives every built-in role what its permissions need', () => {
    for (const role of SYSTEM_ROLES) {
      expect(withRequiredPermissions(role.permissions)).toEqual([...role.permissions].sort());
    }
  });

  it('adds requirements transitively', () => {
    expect(withRequiredPermissions(['receivables.issue'])).toEqual([
      'accounting.view',
      'receivables.issue',
      'receivables.manage',
      'receivables.view',
    ]);
  });
});
