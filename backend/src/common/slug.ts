import { randomBytes } from 'node:crypto';

/** "Kofi & Sons Construction Ltd." → "kofi-sons-construction-ltd" */
export function slugify(input: string, maxLength = 60): string {
  const slug = input
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
  return slug || 'organisation';
}

/** Adds a short random suffix: "acme" → "acme-3f9a1c". */
export function withRandomSuffix(slug: string): string {
  return `${slug}-${randomBytes(3).toString('hex')}`;
}
