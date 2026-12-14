import { useEffect, useState } from 'react';
import {
  CalendarDays, CalendarRange, ChartColumn, ChevronLeft, ChevronRight, Eye, FileDown, FileSpreadsheet, History, Scale,
  Share2, StickyNote, X
} from 'lucide-react';
import { MONTH_NAMES, formatRangeLabel, getMonthRange, toLocalDateInput } from '../utils/statementDates';

const dateInputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 transition focus:border-sky-500 focus:outline-none focus:ring-4 focus:ring-sky-100';

const MODES = [
  { value: 'month', label: 'Month', icon: CalendarDays },
  { value: 'custom', label: 'Custom', icon: CalendarRange },
  { value: 'lifetime', label: 'Lifetime', icon: History }
];

// One setting of the statement with an on / off switch
function OptionSwitch({ icon: Icon, title, note, checked, disabled, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition ${checked ? 'bg-sky-500 text-white' : 'bg-slate-100 text-slate-500'}`}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-800">{title}</span>
        <span className="block text-xs leading-snug text-slate-500">{note}</span>
      </span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${checked ? 'bg-sky-500' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${checked ? 'left-[1.375rem]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

// The days of a month, up to today for the running month
const monthDays = (month, year) => {
  const range = getMonthRange(String(month), year);
  const today = toLocalDateInput(new Date());
  return { from: range.from, to: range.to > today ? today : range.to };
};

// Pick a month, your own dates or the party's whole lifetime and download its statement as Excel or PDF.
// onExport(format, from, to, { lifetime, withNotes, withOpening, withAnalytics }) gets 'excel', 'pdf' (download), 'view' or 'share' and yyyy-mm-dd days; for the lifetime,
// from is empty and the statement runs from the party's first entry to today, month by month.
export default function PartyStatementPopup({ partyName, busy = false, onExport, onClose }) {
  const now = new Date();
  const currentYear = now.getFullYear();
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(now.getMonth());
  // 'month', 'custom' or 'lifetime'
  const [mode, setMode] = useState('month');
  // Notes are private unless asked for, so they start off every time
  const [withNotes, setWithNotes] = useState(false);
  // Off: only the period's own entries, the balance counted from zero (e.g. a month's statement for the party)
  const [withOpening, setWithOpening] = useState(true);
  // Material analytics (20MM 110 ton, 40MM 60 ton ...) only when turned on; off every time the popup opens
  const [withAnalytics, setWithAnalytics] = useState(false);
  const custom = mode === 'custom';
  const lifetime = mode === 'lifetime';
  const [customFrom, setCustomFrom] = useState(() => monthDays(now.getMonth(), currentYear).from);
  const [customTo, setCustomTo] = useState(() => toLocalDateInput(now));

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopImmediatePropagation();
        if (!busy) onClose();
      }
    };
    // Capture phase so the page's own Escape handler does not also fire
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [busy, onClose]);

  const today = toLocalDateInput(now);
  const range = lifetime ? { from: '', to: today } : custom ? { from: customFrom, to: customTo } : monthDays(month, year);
  const validRange = lifetime || Boolean(range.from && range.to && range.from <= range.to);
  const canExport = validRange && !busy;
  const exportAs = (format) => onExport(format, range.from, range.to, { lifetime, withNotes, withOpening, withAnalytics });

  const rangeText = lifetime
    ? 'Lifetime · month-wise, up to today'
    : validRange ? formatRangeLabel(range.from, range.to) : 'Select both dates';
  const actionBase = 'inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-h-[90vh] sm:max-w-lg sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Party statement"
      >
        {/* Header */}
        <div className="shrink-0 border-b border-slate-100 px-4 pb-3 pt-2 sm:px-6 sm:pt-4">
          <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-600">
                <FileDown className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h3 className="text-base font-black text-slate-800 sm:text-lg">Party Statement</h3>
                <p className="truncate text-xs text-slate-500 sm:text-sm">{partyName || 'Opening balance, entries and closing balance'}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              aria-label="Close"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-2 text-sm font-semibold text-slate-600 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 sm:px-3"
            >
              <X className="h-4 w-4" /> <span className="hidden sm:inline">Close</span>
            </button>
          </div>
        </div>

        {/* Body: scrolls on small screens */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Period</p>
          <div className="mb-4 grid grid-cols-3 gap-1 rounded-2xl bg-slate-100 p-1">
            {MODES.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                onClick={() => setMode(value)}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-sm font-bold transition ${
                  mode === value ? 'bg-white text-sky-600 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>

          {lifetime ? (
            <div className="flex gap-3 rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
              <History className="mt-0.5 h-5 w-5 shrink-0 text-sky-500" />
              <div>
                <p className="font-bold">Every entry of this party, month by month</p>
                <p className="mt-1 text-sky-800">
                  From the opening balance and the first entry up to today. Each month has its own entries and a total
                  with the balance at the month end.
                </p>
              </div>
            </div>
          ) : custom ? (
            <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">From</span>
                <input type="date" value={customFrom} max={customTo || undefined} onChange={(e) => setCustomFrom(e.target.value)} className={dateInputClass} />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-slate-500">To</span>
                <input type="date" value={customTo} min={customFrom || undefined} max={today} onChange={(e) => setCustomTo(e.target.value)} className={dateInputClass} />
              </label>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 p-2">
              <div className="mb-2 flex items-center justify-between">
                <button type="button" onClick={() => setYear((y) => y - 1)} aria-label="Previous year" className="rounded-xl p-2 text-slate-600 transition hover:bg-slate-100">
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <span className="text-lg font-black text-slate-800">{year}</span>
                <button
                  type="button"
                  onClick={() => setYear((y) => y + 1)}
                  disabled={year >= currentYear}
                  aria-label="Next year"
                  className="rounded-xl p-2 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {MONTH_NAMES.map((name, index) => {
                  const isFuture = year === currentYear && index > now.getMonth();
                  const active = month === index;
                  return (
                    <button
                      key={name}
                      type="button"
                      disabled={isFuture}
                      onClick={() => setMonth(index)}
                      className={`rounded-xl py-2.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-30 ${
                        active ? 'bg-sky-500 text-white shadow-md shadow-sky-500/30' : 'text-slate-700 hover:bg-sky-50 disabled:hover:bg-transparent'
                      }`}
                    >
                      {name.slice(0, 3)}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className={`mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${validRange ? 'bg-slate-50 text-slate-700' : 'bg-rose-50 text-rose-600'}`}>
            <CalendarRange className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="truncate">{rangeText}</span>
          </div>

          <p className="mb-2 mt-5 text-[11px] font-bold uppercase tracking-wider text-slate-400">Show on statement</p>
          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
            <OptionSwitch
              icon={Scale}
              title="Opening balance"
              note={withOpening ? 'Balance brought forward is shown and added' : 'Only this period; the balance starts from zero'}
              checked={withOpening}
              disabled={busy}
              onChange={setWithOpening}
            />
            <OptionSwitch
              icon={ChartColumn}
              title="Analytics"
              note={withAnalytics ? 'Each vehicle: trips, km, tons and amount' : 'Off: only the entries'}
              checked={withAnalytics}
              disabled={busy}
              onChange={setWithAnalytics}
            />
            <OptionSwitch
              icon={StickyNote}
              title="Notes"
              note={withNotes ? 'Each entry\'s notes get their own column' : 'Private notes are left out'}
              checked={withNotes}
              disabled={busy}
              onChange={setWithNotes}
            />
          </div>
        </div>

        {/* Actions: always in view */}
        <div className="shrink-0 border-t border-slate-100 bg-slate-50 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-4">
          <button
            type="button"
            disabled={!canExport}
            onClick={() => exportAs('share')}
            title="Send the PDF on WhatsApp or any app"
            className={`${actionBase} mb-2 w-full bg-[#25D366] py-3 text-white shadow-sm hover:bg-[#20bd5a]`}
          >
            <Share2 size={17} /> {busy ? 'Preparing...' : 'Share PDF on WhatsApp'}
          </button>
          <div className="grid grid-cols-3 gap-2">
            <button type="button" disabled={!canExport} onClick={() => exportAs('pdf')} className={`${actionBase} bg-slate-800 text-white hover:bg-slate-900`}>
              <FileDown size={16} /> <span>PDF</span>
            </button>
            <button type="button" disabled={!canExport} onClick={() => exportAs('view')} className={`${actionBase} border border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}>
              <Eye size={16} /> <span>View</span>
            </button>
            <button type="button" disabled={!canExport} onClick={() => exportAs('excel')} className={`${actionBase} border border-slate-300 bg-white text-slate-700 hover:bg-slate-100`}>
              <FileSpreadsheet size={16} /> <span>Excel</span>
            </button>
          </div>
          <p className="mt-2 hidden text-xs text-slate-500 sm:block">Oldest entries first. On a computer, Share downloads the PDF and opens the party's WhatsApp chat.</p>
        </div>
      </div>
    </div>
  );
}
