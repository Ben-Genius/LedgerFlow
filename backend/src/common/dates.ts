/** "2026-12-07" → Date at UTC midnight, the form Prisma uses for DATE columns. */
export function parseIsoDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

/** Date → "2026-12-07". */
export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** First and last day of the month containing `date` (UTC; Ghana is UTC+0). */
export function monthBounds(date: Date): { start: Date; end: Date } {
  const start = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1),
  );
  const end = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  );
  return { start, end };
}
