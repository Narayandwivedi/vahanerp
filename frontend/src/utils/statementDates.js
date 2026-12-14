// Date helpers for the party statement (local yyyy-mm-dd days)
const pad = (value) => String(value).padStart(2, '0');

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const toLocalDateInput = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

// "05 Mar 2026"
export const formatDisplayDate = (value) => {
  const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return '';
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const formatRangeLabel = (from, to) => {
  if (!from || !to) return 'Select dates';
  return from === to ? formatDisplayDate(from) : `${formatDisplayDate(from)} - ${formatDisplayDate(to)}`;
};

// The first and last day of a month (month 0..11)
export const getMonthRange = (month, year) => {
  const y = Number(year);
  const m = Number(month);
  return { from: toLocalDateInput(new Date(y, m, 1)), to: toLocalDateInput(new Date(y, m + 1, 0)) };
};
