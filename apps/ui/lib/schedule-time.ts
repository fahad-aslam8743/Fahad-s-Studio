/** Return the next occurrence of an HH:mm wall-clock time in the current local timezone. */
export function nextLocalOccurrence(time: string, now = new Date()): string {
  const match = /^(?:([01]\d|2[0-3])):([0-5]\d)$/.exec(String(time || ''));
  if (!match) throw new Error('Scheduled time must use HH:mm (24-hour local time)');
  const candidate = new Date(now);
  candidate.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (candidate.getTime() <= now.getTime()) candidate.setDate(candidate.getDate() + 1);
  return candidate.toISOString();
}
