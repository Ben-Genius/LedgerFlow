import { PERMISSION_GROUPS, PERMISSIONS } from './permissions.catalog.js';

describe('PERMISSION_GROUPS', () => {
  it('lists every permission exactly once', () => {
    const grouped = PERMISSION_GROUPS.flatMap((group) => group.keys);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(Object.keys(PERMISSIONS).sort());
  });
});
