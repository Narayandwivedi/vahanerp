import { useState } from 'react';
import { ArrowRight, Check, CheckCheck, Clock, Eye, History, ListChecks, Pencil, RefreshCw, UserRound, X } from 'lucide-react';
import { toast } from 'react-toastify';
import apiClient from '../utils/api';
import useFetch from '../utils/useFetch';
import { useAlerts } from '../context/AlertsContext';
import { formatDate, formatRupees } from '../utils/format';
import { entityLook, groupByDay, timeOf } from '../utils/staff';
import Segmented from '../components/Segmented';
import EntryDetailPopup from '../components/EntryDetailPopup';
import TripPopup from '../components/TripPopup';
import DieselPopup from '../components/DieselPopup';
import PaymentPopup from '../components/PaymentPopup';
import ExpensePopup from '../components/ExpensePopup';
import BreakdownPopup from '../components/BreakdownPopup';
import { ReadingPopup } from './MeterReadings';
import { EmptyState, ErrorBox, Loading, Page, PageHeader } from '../components/ui';
import { OptionSelect } from '../components/Pickers';

const PERIODS = [
  { days: 1, label: 'Today' },
  { days: 7, label: '7 Days' },
  { days: 30, label: '30 Days' },
];

const EntryIcon = ({ entity, title }) => {
  const { icon: Icon, tone } = entityLook(entity, title);
  return <span className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${tone}`}><Icon size={17} /></span>;
};

// Opens the entry's full details
const ViewButton = ({ onClick }) => (
  <button type="button" className="btn-secondary btn-sm" onClick={onClick}><Eye size={15} /> View</button>
);

const ByChip = ({ by }) => (by?.kind === 'staff'
  ? <span className="badge-blue inline-flex items-center gap-1"><UserRound size={11} /> {by.name}</span>
  : <span className="badge-gray">Owner</span>);

function DayChips({ value, onChange }) {
  return (
    <div className="flex rounded-lg bg-slate-100 p-0.5">
      {PERIODS.map((period) => (
        <button
          key={period.days}
          type="button"
          onClick={() => onChange(period.days)}
          aria-pressed={value === period.days}
          className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${value === period.days ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
        >
          {period.label}
        </button>
      ))}
    </div>
  );
}

// The basic lines each card shows; "All details" opens every line
const KEY_LINES = {
  trip: ['Date', 'Vehicle', 'Route', 'Transport', 'Balance Due'],
  diesel: ['Date', 'Vehicle', 'Litres', 'Rate', 'Due to Pump'],
  payment: ['Date', 'Party', 'Mode', 'Reference'],
  reading: ['Date', 'Vehicle', 'Opening', 'Closing', 'Run'],
  expense: ['Date', 'Vehicle', 'Expense Type', 'Paid To', 'Mode'],
};
// Shorter labels on the card
const SHORT = { 'Paid Now': 'Paid', 'Balance Due': 'Balance', 'Due to Pump': 'Balance', 'Expense Type': 'Type' };
const rupeeValue = (text) => Number(String(text).replace(/[^0-9.]/g, '')) || 0;

// The basic lines of an entry, leaving out what the card already shows on top (the total)
const basicLines = (entity, details = [], amount = 0) => (KEY_LINES[entity] || [])
  .map((label) => details.find((row) => row.label === label))
  .filter((row) => row && !(row.label === 'Transport' && rupeeValue(row.value) === Number(amount)));

// What was paid, shown under the total: "₹5,000", "" for credit, null when the entry has no Paid line
const paidOf = (details = []) => {
  const row = details.find((line) => line.label === 'Paid Now');
  if (!row) return null;
  const amount = row.value.split(' by ')[0];
  return rupeeValue(amount) > 0 ? amount : '';
};

const isDue = (row) => ['Balance Due', 'Due to Pump'].includes(row.label) && rupeeValue(row.value) > 0;

const Fact = ({ row }) => (
  <div className="min-w-0">
    <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{SHORT[row.label] || row.label}</dt>
    <dd className={`break-words text-[13px] leading-snug ${isDue(row) ? 'font-semibold text-rose-700' : 'font-medium text-slate-800'}`}>{row.value}</dd>
  </div>
);

/** The basic facts of an entry as small label-over-value cells, in one row on a wide screen. */
const FactGrid = ({ rows }) => (rows.length > 0 && (
  <dl className="hidden grid-cols-6 gap-x-4 gap-y-2 sm:grid">
    {rows.map((row) => <Fact key={row.label} row={row} />)}
  </dl>
));

// Money lines; on a phone these become small pills instead of cells
const MONEY_LINES = ['Transport', 'Rate', 'Paid Now', 'Balance Due', 'Due to Pump'];

/**
 * Phone view of the same facts: one line of what and where, then the Balance pill,
 * with the card's button(s) on the right of the pills.
 */
function MobileFacts({ rows, children }) {
  const info = rows.filter((row) => row.label !== 'Date' && !MONEY_LINES.includes(row.label)).map((row) => row.value);
  const due = rows.find((row) => ['Balance Due', 'Due to Pump'].includes(row.label));
  return (
    <div className="space-y-1.5 sm:hidden">
      {info.length > 0 && <p className="line-clamp-2 text-[11px] font-medium leading-snug text-slate-600">{info.join(' · ')}</p>}
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {due && (isDue(due)
            ? <span className="rounded-md bg-rose-50 px-1.5 py-px text-[10.5px] font-semibold text-rose-700">Due {due.value}</span>
            : <span className="rounded-md bg-emerald-50 px-1.5 py-px text-[10.5px] font-semibold text-emerald-700">Fully paid</span>)}
        </div>
        {children}
      </div>
    </div>
  );
}

/** "Added by Ravi · 2:45 pm" in one line; staff names in blue, the owner in grey. */
const WhoWhen = ({ verb, by, when }) => (
  <span className="block truncate">
    {verb} <span className={`font-semibold ${by?.kind === 'staff' ? 'text-blue-700' : 'text-slate-700'}`}>{by?.kind === 'staff' ? by.name : 'Owner'}</span> · {when}
  </span>
);

/**
 * Card shell. Two lines on top: title and total, then who/when and paid, each line split left and right
 * so nothing wraps on a phone. Body and footer from the caller; `action` sits on the right on wide screens.
 */
function EntryCard({ entity, title, tags, meta, amount, amountLabel = 'Amount', paid = null, action, children, footer }) {
  const { icon: Icon, tone } = entityLook(entity, title);
  return (
    <article className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
      <header className="flex items-start gap-2.5 px-3 pt-2.5 pb-1.5 sm:gap-3 sm:px-4 sm:pt-3 sm:pb-2">
        <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset sm:mt-0.5 sm:h-9 sm:w-9 ${tone}`}>
          <Icon size={15} className="sm:h-[17px] sm:w-[17px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <h3 className="truncate text-xs font-bold text-slate-900 sm:text-[15px]">{title}</h3>
              {tags}
            </div>
            {amount > 0 && (
              <p className="shrink-0 text-right text-[13px] font-bold text-slate-900 sm:text-base">
                <span className="mr-1.5 hidden text-[10px] font-medium uppercase tracking-wide text-slate-400 sm:inline">{amountLabel}</span>
                {formatRupees(amount)}
              </p>
            )}
          </div>
          <div className="mt-0.5 flex items-baseline justify-between gap-2 text-[10.5px] text-slate-500 sm:text-xs">
            <div className="min-w-0 flex-1">{meta}</div>
            {amount > 0 && paid !== null && (paid
              ? <span className="shrink-0 font-semibold text-emerald-700">Paid {paid}</span>
              : <span className="shrink-0 font-semibold text-amber-700">Credit</span>)}
          </div>
        </div>
        {action && <div className="shrink-0 self-center">{action}</div>}
      </header>
      {children && <div className="px-3 pb-2.5 pl-[46px] sm:px-4 sm:pb-3 sm:pl-16">{children}</div>}
      {footer && <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-3 py-2 sm:px-4">{footer}</footer>}
    </article>
  );
}

const DetailsLink = ({ onClick }) => (
  <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900" onClick={onClick}>
    <Eye size={14} /> All details
  </button>
);

/** One waiting entry: what it is, its main facts (or for a change, only what changed), and the buttons. */
function WaitingCard({ change, busy, onView, onReject, onApprove, onEdit }) {
  const isEdit = change.action === 'update';
  const details = change.details || [];
  const facts = basicLines(change.entity, details, change.summary?.amount);

  const beforeOf = new Map((change.beforeDetails || []).map((row) => [row.label, row.value]));
  const changed = isEdit && change.beforeDetails
    ? [
      ...details.filter((row) => beforeOf.get(row.label) !== row.value).map((row) => ({ label: row.label, before: beforeOf.get(row.label) || '', after: row.value })),
      ...(change.beforeDetails || []).filter((row) => !details.some((d) => d.label === row.label)).map((row) => ({ label: row.label, before: row.value, after: '' })),
    ]
    : [];

  return (
    <EntryCard
      entity={change.entity}
      title={change.summary?.title}
      tags={<span className={isEdit ? 'badge-orange' : 'badge-green'}>{isEdit ? 'Change' : 'New'}</span>}
      meta={<WhoWhen verb="Sent by" by={{ kind: 'staff', name: change.staffName }} when={`${formatDate(change.createdAt)}, ${timeOf(change.createdAt)}`} />}
      amount={change.summary?.amount}
      amountLabel={change.entity === 'trip' ? 'Total Bill' : 'Amount'}
      paid={isEdit ? null : paidOf(details)}
      footer={(
        <>
          <span className="hidden sm:inline"><DetailsLink onClick={onView} /></span>
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <button type="button" className="btn-secondary btn-sm justify-center sm:hidden" onClick={onView}><Eye size={15} /> View</button>
            <button type="button" className="btn-secondary btn-sm justify-center text-rose-700" onClick={onReject} disabled={Boolean(busy)}><X size={15} /> Reject</button>
            {/* Change it first, then it saves as approved */}
            {!change.targetMissing && <button type="button" className="btn-secondary btn-sm justify-center" onClick={onEdit} disabled={Boolean(busy)}><Pencil size={15} /> Edit</button>}
            <button type="button" className="btn-primary btn-sm justify-center" onClick={onApprove} disabled={Boolean(busy)}><Check size={15} /> {busy === change.id ? 'Saving…' : 'Approve'}</button>
          </div>
        </>
      )}
    >
      {change.targetMissing ? (
        <p className="text-sm text-amber-700">The entry this change was for has been deleted.</p>
      ) : isEdit && change.beforeDetails ? (
        changed.length === 0 ? <p className="text-sm text-slate-500">No visible changes.</p> : (
          <div className="space-y-2">
            {changed.map((row) => (
              <div key={row.label} className="grid grid-cols-[7rem_1fr] items-baseline gap-3 text-sm">
                <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{row.label}</span>
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                  <span className="break-words text-slate-400 line-through">{row.before || '—'}</span>
                  <ArrowRight size={13} className="shrink-0 self-center text-amber-600" />
                  <span className="break-words font-semibold text-slate-900">{row.after || '—'}</span>
                </span>
              </div>
            ))}
          </div>
        )
      ) : facts.length ? (
        <>
          <FactGrid rows={facts} />
          <MobileFacts rows={facts} />
        </>
      ) : (
        change.summary?.detail && <p className="text-sm text-slate-600">{change.summary.detail}</p>
      )}
    </EntryCard>
  );
}

/** Staff entries waiting for approval: approve to save them, reject with a reason. */
function Waiting({ onChanged }) {
  const { data, loading, error, reload } = useFetch('/activity/pending', {}, null);
  const [busy, setBusy] = useState('');
  const [viewing, setViewing] = useState(null);
  const rows = data || [];

  const after = () => {
    setViewing(null);
    reload();
    onChanged();
  };

  // A waiting entry opened in its own form; saving it approves it with the owner's changes
  const [editingChange, setEditingChange] = useState(null);
  const approveEdited = async (payload) => {
    const change = editingChange;
    await apiClient.post(`/activity/pending/${change.id}/approve`, { data: payload });
    toast.success(`${change.summary?.title || 'Entry'} changed, approved and saved`);
    after();
    return { approved: true };
  };
  // The form data as the staff sent it, shaped like a saved entry so the form opens filled in
  const editRecord = (change) => ({ ...(change.data || {}), ...(change.targetId ? { _id: change.targetId } : {}) });

  const approve = async (change) => {
    setBusy(change.id);
    try {
      await apiClient.post(`/activity/pending/${change.id}/approve`);
      toast.success(`${change.summary?.title || 'Entry'} approved and saved`);
      after();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  const reject = async (change) => {
    const note = window.prompt(`Reject "${change.summary?.title}"? You can tell ${change.staffName} why (optional):`, '');
    if (note === null) return;
    setBusy(change.id);
    try {
      await apiClient.post(`/activity/pending/${change.id}/reject`, { note });
      toast.success('Rejected');
      after();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  const approveAll = async () => {
    if (!window.confirm(`Approve and save all ${rows.length} waiting entries?`)) return;
    setBusy('all');
    try {
      const result = await apiClient.post('/activity/pending/approve-all');
      if (result.approved) toast.success(`${result.approved} approved and saved`);
      result.failed.forEach((row) => toast.error(`${row.title || 'Entry'}: ${row.message}`));
      after();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="panel">
      <div className="panel-header flex flex-wrap items-center justify-between gap-2 py-2.5">
        <h2 className="text-sm font-bold text-slate-800">Waiting for Approval <span className="ml-1 text-slate-400">{rows.length}</span></h2>
        <div className="flex items-center gap-2">
          {rows.length > 1 && (
            <button type="button" className="btn-primary btn-sm" onClick={approveAll} disabled={Boolean(busy)}><CheckCheck size={15} /> Approve All</button>
          )}
          <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" onClick={reload} aria-label="Refresh" title="Refresh">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
      <ErrorBox message={error} />
      {loading && !data ? <Loading /> : rows.length === 0 ? (
        <EmptyState icon={ListChecks} title="Nothing waiting" hint="Entries your staff add with “save on approval” show here until you approve them." />
      ) : (
        <div className="space-y-3 bg-slate-50/60 p-3 sm:p-4">
          {rows.map((change) => (
            <WaitingCard
              key={change.id}
              change={change}
              busy={busy}
              onView={() => setViewing(change)}
              onReject={() => reject(change)}
              onApprove={() => approve(change)}
              onEdit={() => setEditingChange(change)}
            />
          ))}
        </div>
      )}
      {editingChange?.entity === 'trip' && <TripPopup trip={editRecord(editingChange)} approve={approveEdited} onClose={() => setEditingChange(null)} />}
      {editingChange?.entity === 'diesel' && <DieselPopup entry={editRecord(editingChange)} approve={approveEdited} onClose={() => setEditingChange(null)} />}
      {editingChange?.entity === 'payment' && <PaymentPopup payment={editRecord(editingChange)} approve={approveEdited} onClose={() => setEditingChange(null)} />}
      {editingChange?.entity === 'expense' && <ExpensePopup expense={editRecord(editingChange)} approve={approveEdited} onClose={() => setEditingChange(null)} />}
      {editingChange?.entity === 'reading' && <ReadingPopup reading={editRecord(editingChange)} approve={approveEdited} onClose={() => setEditingChange(null)} />}
      {editingChange?.entity === 'breakdown' && <BreakdownPopup breakdown={editRecord(editingChange)} approve={approveEdited} onClose={() => setEditingChange(null)} />}
      {viewing && (
        <EntryDetailPopup
          changeId={viewing.id}
          busy={busy === viewing.id}
          onApprove={() => approve(viewing)}
          onReject={() => reject(viewing)}
          onClose={() => setViewing(null)}
        />
      )}
    </section>
  );
}

// Lines that have their own column in the table, so the Details column leaves them out
const TABLE_OWN = ['Date', 'Vehicle', 'Party', 'Transport', 'Paid Now', 'Balance Due', 'Due to Pump'];
const lineOf = (details, ...labels) => details.find((row) => labels.includes(row.label))?.value || '';

/** All Entries on wide screens: one row per entry, grouped by the day it was added. */
function EntriesTable({ groups, onView, onEdit }) {
  const th = 'px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500';
  return (
    <div className="hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 bg-slate-50">
          <tr>
            <th className={`${th} pl-4`}>Entry</th>
            <th className={th}>Date / Time</th>
            <th className={th}>Vehicle / Party</th>
            <th className={th}>Details</th>
            <th className={th}>Added by</th>
            <th className={`${th} text-right`}>Total / Paid</th>
            <th className={`${th} text-right`}>Balance</th>
            <th className={`${th} pr-4`}><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.label} className="divide-y divide-slate-100">
            <tr className="bg-slate-50/70">
              <td colSpan={8} className="px-4 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">{group.label}</td>
            </tr>
            {group.rows.map((row) => {
              const details = row.details || [];
              const { icon: Icon, tone } = entityLook(row.entity, row.title);
              const paid = paidOf(details);
              const due = details.find((line) => ['Balance Due', 'Due to Pump'].includes(line.label));
              const info = basicLines(row.entity, details, row.amount).filter((line) => !TABLE_OWN.includes(line.label)).map((line) => line.value).join(' · ');
              return (
                <tr key={`${row.entity}-${row.id}`} className="align-middle hover:bg-slate-50/80">
                  <td className="py-2.5 pr-3 pl-4">
                    <div className="flex items-center gap-2.5">
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${tone}`}><Icon size={14} /></span>
                      <span className="whitespace-nowrap font-semibold text-slate-900">{row.title}</span>
                      {row.edited && <span className="badge-gray">Edited</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 leading-tight">
                    <span className="block text-slate-800">{lineOf(details, 'Date') || (row.date ? formatDate(row.date) : '—')}</span>
                    <span className="block text-[11px] text-slate-400">{timeOf(row.createdAt)}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-medium text-slate-800">{lineOf(details, 'Vehicle', 'Party') || '—'}</td>
                  <td className="max-w-[16rem] truncate px-3 py-2.5 text-slate-600" title={info || row.detail}>{info || row.detail || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-500">
                    <span className={`font-semibold ${row.by?.kind === 'staff' ? 'text-blue-700' : 'text-slate-700'}`}>{row.by?.kind === 'staff' ? row.by.name : 'Owner'}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right leading-tight">
                    <span className="block font-bold text-slate-900">{row.amount > 0 ? formatRupees(row.amount) : '—'}</span>
                    {paid !== null && (paid
                      ? <span className="block text-[11px] font-semibold text-emerald-700">Paid {paid}</span>
                      : <span className="block text-[11px] font-semibold text-amber-700">Credit</span>)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    {!due ? <span className="text-slate-300">—</span> : isDue(due)
                      ? <span className="font-semibold text-rose-700">{due.value}</span>
                      : <span className="text-slate-400">₹0</span>}
                  </td>
                  <td className="py-2.5 pr-4 pl-3">
                    <div className="flex justify-end gap-1.5">
                      <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-blue-700 ring-1 ring-inset ring-blue-200 hover:bg-blue-50" onClick={() => onView(row)}><Eye size={13} /> View</button>
                      {row.doc && <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-100" onClick={() => onEdit(row)}><Pencil size={13} /> Edit</button>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </div>
  );
}

/** Every entry saved in the period, with who added it. */
function AllEntries() {
  const [days, setDays] = useState(1);
  const [by, setBy] = useState('');
  const [viewing, setViewing] = useState(null);
  const [editing, setEditing] = useState(null);
  const { data, loading, error, reload } = useFetch('/activity/feed', { days, by }, null);
  const closeEdit = () => setEditing(null);
  const groups = groupByDay(data?.rows || []);

  return (
    <section className="panel">
      <div className="panel-header flex flex-wrap items-center justify-between gap-2 py-2.5">
        <h2 className="text-sm font-bold text-slate-800">All Entries <span className="ml-1 text-slate-400">{data?.rows?.length || 0}</span></h2>
        <div className="flex flex-wrap items-center gap-2">
          <OptionSelect
            options={[{ value: 'owner', label: 'Owner' }, ...(data?.staff || []).map((person) => ({ value: person.id, label: person.name }))]}
            value={by}
            onChange={setBy}
            allowEmpty
            emptyLabel="Everyone"
            ariaLabel="Added by"
            triggerClassName="h-9 min-h-0 w-auto py-0 text-xs md:text-sm"
            menuAlign="right"
          />
          <DayChips value={days} onChange={setDays} />
          <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" onClick={reload} aria-label="Refresh" title="Refresh">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
      <ErrorBox message={error} />
      {loading && !data ? <Loading /> : groups.length === 0 ? (
        <EmptyState icon={History} title="No entries in this period" hint="Trips, diesel, payments, meter readings and expenses show here as they are added." />
      ) : (
        <>
          <EntriesTable groups={groups} onView={setViewing} onEdit={setEditing} />
          <div className="md:hidden">{groups.map((group) => (
        <div key={group.label}>
          <p className="bg-slate-50 px-4 py-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">{group.label}</p>
          <div className="space-y-3 p-3 sm:p-4">
            {group.rows.map((row) => {
              const details = row.details || [];
              return (
                <EntryCard
                  key={`${row.entity}-${row.id}`}
                  entity={row.entity}
                  title={row.title}
                  tags={row.edited && <span className="badge-gray">Edited</span>}
                  meta={<WhoWhen verb="Added by" by={row.by} when={timeOf(row.createdAt)} />}
                  amount={row.amount}
                  amountLabel={row.entity === 'trip' ? 'Total Bill' : 'Amount'}
                  paid={paidOf(details)}
                  action={(
                    <span className="hidden items-center gap-3 sm:inline-flex">
                      <DetailsLink onClick={() => setViewing(row)} />
                      {row.doc && <button type="button" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900" onClick={() => setEditing(row)}><Pencil size={14} /> Edit</button>}
                    </span>
                  )}
                >
                  {details.length ? (
                    <>
                      <FactGrid rows={basicLines(row.entity, details, row.amount)} />
                      <MobileFacts rows={basicLines(row.entity, details, row.amount)}>
                        <div className="flex shrink-0 gap-1.5">
                          <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-blue-700 ring-1 ring-inset ring-blue-200 active:bg-blue-50" onClick={() => setViewing(row)}><Eye size={13} /> View</button>
                          {row.doc && <button type="button" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 active:bg-slate-100" onClick={() => setEditing(row)}><Pencil size={13} /> Edit</button>}
                        </div>
                      </MobileFacts>
                    </>
                  ) : (
                    row.detail && <p className="text-sm text-slate-600">{row.detail}</p>
                  )}
                </EntryCard>
              );
            })}
          </div>
        </div>
      ))}</div>
        </>
      )}
      {viewing && <EntryDetailPopup entity={viewing.entity} id={viewing.id} onClose={() => setViewing(null)} />}
      {/* The same edit forms as the entry pages */}
      {editing?.entity === 'trip' && <TripPopup trip={editing.doc} onClose={closeEdit} onSaved={reload} />}
      {editing?.entity === 'diesel' && <DieselPopup entry={editing.doc} onClose={closeEdit} onSaved={reload} />}
      {editing?.entity === 'payment' && <PaymentPopup payment={editing.doc} onClose={closeEdit} onSaved={reload} />}
      {editing?.entity === 'expense' && <ExpensePopup expense={editing.doc} onClose={closeEdit} onSaved={reload} />}
      {editing?.entity === 'reading' && <ReadingPopup reading={editing.doc} onClose={closeEdit} onSaved={reload} />}
      {editing?.entity === 'breakdown' && <BreakdownPopup breakdown={editing.doc} onClose={closeEdit} onSaved={reload} />}
    </section>
  );
}

/** What was approved or rejected. */
function Reviewed() {
  const [days, setDays] = useState(7);
  const [viewing, setViewing] = useState(null);
  const { data, loading, error, reload } = useFetch('/activity/reviewed', { days }, null);
  const rows = data || [];
  return (
    <section className="panel">
      <div className="panel-header flex flex-wrap items-center justify-between gap-2 py-2.5">
        <h2 className="text-sm font-bold text-slate-800">Reviewed <span className="ml-1 text-slate-400">{rows.length}</span></h2>
        <div className="flex items-center gap-2">
          <DayChips value={days} onChange={setDays} />
          <button type="button" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" onClick={reload} aria-label="Refresh" title="Refresh">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>
      <ErrorBox message={error} />
      {loading && !data ? <Loading /> : rows.length === 0 ? (
        <EmptyState icon={History} title="Nothing reviewed in this period" />
      ) : (
        <div className="divide-y divide-slate-100">
          {rows.map((change) => (
            <div key={change.id} className="flex items-start gap-3 px-4 py-3">
              <EntryIcon entity={change.entity} title={change.summary?.title} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={change.status === 'approved' ? 'badge-green' : 'badge-red'}>{change.status === 'approved' ? 'Approved' : 'Rejected'}</span>
                  <p className="text-sm font-semibold text-slate-900">{change.action === 'update' ? 'Change: ' : ''}{change.summary?.title}</p>
                  {change.summary?.amount > 0 && <p className="text-sm font-bold text-slate-900">{formatRupees(change.summary.amount)}</p>}
                </div>
                {change.summary?.detail && <p className="text-xs text-slate-500">{change.summary.detail}</p>}
                {change.reviewNote && <p className="mt-0.5 text-xs text-rose-700">Reason: {change.reviewNote}</p>}
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                  <ByChip by={{ kind: 'staff', name: change.staffName }} />
                  <span>reviewed {formatDate(change.reviewedAt)} {timeOf(change.reviewedAt)}</span>
                </p>
              </div>
              <ViewButton onClick={() => setViewing(change)} />
            </div>
          ))}
        </div>
      )}
      {viewing && <EntryDetailPopup changeId={viewing.id} onClose={() => setViewing(null)} />}
    </section>
  );
}

/** Activity Center: approve staff entries, and see every entry with who added it. */
export default function ActivityCenter() {
  const { alerts, reload: reloadAlerts } = useAlerts();
  const waitingCount = alerts?.pendingApprovals || 0;
  const [tab, setTab] = useState('waiting');

  return (
    <Page>
      <PageHeader title="Activity Center" subtitle="Approve what your staff add, and see every entry with who added it" />
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { key: 'waiting', label: waitingCount ? `Waiting (${waitingCount})` : 'Waiting', icon: Clock },
          { key: 'all', label: 'All Entries', icon: History },
          { key: 'reviewed', label: 'Reviewed', icon: ListChecks },
        ]}
      />
      {tab === 'waiting' && <Waiting onChanged={reloadAlerts} />}
      {tab === 'all' && <AllEntries />}
      {tab === 'reviewed' && <Reviewed />}
    </Page>
  );
}
