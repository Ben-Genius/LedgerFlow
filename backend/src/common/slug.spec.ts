import { slugify, withRandomSuffix } from './slug.js';

describe('slugify', () => {
  it.each([
    ['Kofi & Sons Construction Ltd.', 'kofi-sons-construction-ltd'],
    ['  Accra   Energy  ', 'accra-energy'],
    ['Société Générale Ghana', 'societe-generale-ghana'],
    ['!!!', 'organisation'],
  ])('%s → %s', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('never ends with a hyphen after truncation', () => {
    expect(slugify('a'.repeat(59) + ' b', 60)).not.toMatch(/-$/);
  });

  it('adds a 6-character hex suffix', () => {
    expect(withRandomSuffix('acme')).toMatch(/^acme-[0-9a-f]{6}$/);
  });
});
