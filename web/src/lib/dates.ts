export const todayStr = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (day: string, n: number) => { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const daysUntil = (day?: string | null) => (day ? Math.round((Date.parse(day + 'T12:00:00') - Date.parse(todayStr() + 'T12:00:00')) / 86400000) : null);
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(undefined, o);
export const niceDate = (day?: string | null, withYear = false) => (day ? fmt({ day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), weekday: undefined }).format(new Date(day + 'T12:00:00')) : '');
export const longDate = (day: string) => fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(day + 'T12:00:00'));
export const monthName = (m: string) => fmt({ month: 'long', year: 'numeric' }).format(new Date(m + '-15T12:00:00'));
export function whenLabel(day?: string | null) {
  const n = daysUntil(day);
  if (n === null) return '';
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  if (n < 0) return `${-n} days ago`;
  if (n < 7) return `in ${n} days`;
  return niceDate(day);
}
export const dueClass = (day?: string | null) => { const n = daysUntil(day); return n === null ? '' : n < 0 ? 'due-late' : n <= 3 ? 'due-soon' : n <= 7 ? 'due-week' : ''; };
