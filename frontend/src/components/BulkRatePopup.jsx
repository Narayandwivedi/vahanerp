import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { toast } from 'react-toastify';
import apiClient from '../utils/api';
import { calcAmount, describeCharge, getBasisLabel, getBasisUnit } from '../utils/constants';
import { currentMonthInput, formatDate, formatNumber, formatRupees, monthBounds, round2, toNumber } from '../utils/format';
import FormPopup from './FormPopup';
import FormSection from './FormSection';
import Segmented from './Segmented';

// How the picked trips are charged: as each is now, or all one way
const BASES = [
  { key: 'keep', label: 'Keep as is', shortLabel: 'As is' },
  { key: 'per_trip', label: 'Per Trip', shortLabel: 'Trip' },
  { key: 'per_km', label: 'Per KM', shortLabel: 'KM' },
  { key: 'per_ton', label: 'Per Ton', shortLabel: 'Ton' },
  { key: 'per_ton_km', label: 'Per Ton per KM', shortLabel: 'Ton·KM' },
  { key: 'per_cft', label: 'Per Cft', shortLabel: 'Cft' },
];

// How far a trip went and what it carried (older trips: from how they were charged), as the server works it out
const measuresOf = (trip) => {
  const basis = trip.billingBasis;
  const quantity = toNumber(trip.quantity);
  const load = toNumber(trip.loadQuantity);
  const km = toNumber(trip.tripKm) || (basis === 'per_km' ? quantity : basis === 'per_ton_km' ? toNumber(trip.distanceKm) : 0);
  const tons = (trip.loadUnit || 'ton') === 'ton' && load ? load : ['per_ton', 'per_ton_km'].includes(basis) ? quantity : 0;
  const cft = trip.loadUnit === 'cft' && load ? load : basis === 'per_cft' ? quantity : 0;
  return { km, tons, cft };
};

// What a trip is charged on in a basis: { basis, quantity, km } or { skip: reason }
const chargeIn = (trip, basis) => {
  if (basis === 'keep') return { basis: trip.billingBasis, quantity: toNumber(trip.quantity), km: toNumber(trip.distanceKm) };
  if (trip.billingBasis === 'per_hour' || trip.billingBasis === 'per_day') return { skip: 'Machine work' };
  const { km, tons, cft } = measuresOf(trip);
  if (basis === 'per_trip') return { basis, quantity: 1, km: 0 };
  if (basis === 'per_km') return km ? { basis, quantity: km, km: 0 } : { skip: 'No km' };
  if (basis === 'per_ton') return tons ? { basis, quantity: tons, km: 0 } : { skip: 'No tons' };
  if (basis === 'per_cft') return cft ? { basis, quantity: cft, km: 0 } : { skip: 'No cft' };
  if (!tons) return { skip: 'No tons' };
  if (!km) return { skip: 'No km' };
  return { basis, quantity: tons, km };
};

// The party's new bill for a trip: transport at the new rate + any material I supplied
const newAmountOf = (trip, charge, rate) => round2(calcAmount(charge.basis, charge.quantity, rate, charge.km) + toNumber(trip.materialAmount));

/**
 * Party page (owner): pick a date range, see the party's trips in it, tick them and put one rate on all of them,
 * per trip / km / ton / ton per km / cft, or keeping each trip's own way. Bill, paid status and ledger follow.
 */
export default function BulkRatePopup({ party, onClose, onSaved }) {
  const month = monthBounds(currentMonthInput());
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const [noRate, setNoRate] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [selected, setSelected] = useState(() => new Set());
  const [basis, setBasis] = useState('per_ton_km');
  const [rate, setRate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    setLoading(true);
    apiClient.get('/trips', { params: { partyId: party._id, from: from || undefined, to: to || undefined } })
      .then((response) => {
        if (!live) return;
        setRows(Array.isArray(response) ? response : []);
        setError('');
      })
      .catch((err) => live && setError(err.message || 'Could not load the trips'))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [party._id, from, to, reloadKey]);

  const shown = rows.filter((row) => !noRate || !(toNumber(row.rate) > 0));
  const picked = shown.filter((row) => selected.has(String(row._id)));
  const allPicked = shown.length > 0 && shown.every((row) => selected.has(String(row._id)));

  const numericRate = rate === '' ? null : Number(rate);
  const rateValid = numericRate !== null && Number.isFinite(numericRate) && numericRate >= 0;
  const usable = picked.filter((row) => !chargeIn(row, basis).skip);
  const missing = picked.length - usable.length;
  const oldTotal = usable.reduce((sum, row) => sum + toNumber(row.amount), 0);
  const newTotal = rateValid ? usable.reduce((sum, row) => sum + newAmountOf(row, chargeIn(row, basis), numericRate), 0) : null;
  const overPaid = rateValid ? usable.filter((row) => toNumber(row.receivedAmount) > newAmountOf(row, chargeIn(row, basis), numericRate)).length : 0;
  const unit = basis === 'keep' ? 'unit' : getBasisUnit(basis);

  const clearPicks = () => setSelected(new Set());
  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const toggleAll = () => setSelected((prev) => {
    const next = new Set(prev);
    shown.forEach((row) => (allPicked ? next.delete(String(row._id)) : next.add(String(row._id))));
    return next;
  });

  const handleSubmit = async () => {
    if (!picked.length) return toast.error('Tick the trips to put the rate on');
    if (!usable.length) return toast.error('None of the picked trips has what this basis needs. Choose another basis.');
    if (!rateValid) return toast.error('Enter the rate');
    const lines = [
      `Set rate ₹${numericRate}${basis === 'keep' ? '' : ` ${getBasisLabel(basis).toLowerCase()}`} on ${usable.length} trip${usable.length === 1 ? '' : 's'}?`,
      `New total ${formatRupees(newTotal)} (now ${formatRupees(oldTotal)}).`,
      missing ? `${missing} skipped: no km / tons / cft for this basis.` : '',
      overPaid ? `${overPaid} already paid more than the new bill and will be skipped.` : '',
    ].filter(Boolean);
    if (!window.confirm(lines.join('\n'))) return;
    setSaving(true);
    try {
      const response = await apiClient.post('/trips/bulk-rate', { ids: usable.map((row) => row._id), basis, rate: numericRate });
      const skipped = response?.skipped || [];
      const total = skipped.length + missing;
      toast.success(`Rate set on ${response?.updated || 0} trip${response?.updated === 1 ? '' : 's'}${total ? `, ${total} skipped` : ''}`);
      if (skipped.length) toast.info(skipped.slice(0, 3).map((row) => `${row.tripNo}: ${row.reason}`).join('\n'));
      clearPicks();
      setRate('');
      setReloadKey((key) => key + 1);
      onSaved?.();
    } catch (err) {
      toast.error(err.message || 'Could not set the rate');
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormPopup
      title={`Bulk Rate · ${party?.name || 'Party'}`}
      subtitle="Choose dates, tick the trips and put one rate on all of them."
      maxWidth="max-w-5xl"
      submitLabel={saving ? 'Saving…' : usable.length ? `Set Rate on ${usable.length}` : 'Set Rate'}
      submitDisabled={saving || !usable.length || !rateValid}
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      <FormSection number={1} title="Find Trips" tone="blue">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label" htmlFor="bulk-from">From</label>
            <input id="bulk-from" type="date" className="input" value={from} max={to || undefined} onChange={(event) => { setFrom(event.target.value); clearPicks(); }} />
          </div>
          <div>
            <label className="label" htmlFor="bulk-to">To</label>
            <input id="bulk-to" type="date" className="input" value={to} min={from || undefined} onChange={(event) => { setTo(event.target.value); clearPicks(); }} />
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700">
            <input type="checkbox" checked={noRate} onChange={(event) => { setNoRate(event.target.checked); clearPicks(); }} className="accent-primary-600" />
            Only trips without a rate
          </label>
        </div>
      </FormSection>

      <FormSection number={2} title="Pick Trips" tone="emerald" hint={shown.length ? `${shown.length} trip${shown.length === 1 ? '' : 's'} shown` : undefined}
        action={(
          <button type="button" className="icon-btn p-1.5 text-slate-500" onClick={() => setReloadKey((key) => key + 1)} aria-label="Refresh" title="Refresh">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
          </button>
        )}
      >
        {error ? (
          <p className="py-6 text-center text-sm text-rose-600">{error}</p>
        ) : loading && !rows.length ? (
          <p className="py-6 text-center text-sm text-slate-400">Loading trips…</p>
        ) : shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">No trips for this party in these dates.</p>
        ) : (
          <div className={`max-h-[45vh] overflow-auto rounded-lg border border-slate-200 bg-white ${loading ? 'opacity-60' : ''}`}>
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-2"><input type="checkbox" aria-label="Tick all" checked={allPicked} onChange={toggleAll} className="accent-primary-600" /></th>
                  <th className="px-2 py-2">Date</th>
                  <th className="px-2 py-2">Trip No</th>
                  <th className="px-2 py-2">Vehicle</th>
                  <th className="px-2 py-2">Route</th>
                  <th className="px-2 py-2 text-right">KM / Load</th>
                  <th className="px-2 py-2 text-right">Charged Now</th>
                  <th className="px-2 py-2 text-right">Amount</th>
                  <th className="px-3 py-2 text-right">New Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map((row) => {
                  const id = String(row._id);
                  const isPicked = selected.has(id);
                  const { km, tons, cft } = measuresOf(row);
                  const charge = chargeIn(row, basis);
                  const next = !charge.skip && rateValid ? newAmountOf(row, charge, numericRate) : null;
                  return (
                    <tr key={id} className={`cursor-pointer hover:bg-slate-50 ${isPicked ? 'bg-primary-50/60' : ''}`} onClick={() => toggle(id)}>
                      <td className="px-3 py-2" onClick={(event) => event.stopPropagation()}>
                        <input type="checkbox" aria-label={`Tick ${row.tripNo || 'trip'}`} checked={isPicked} onChange={() => toggle(id)} className="accent-primary-600" />
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-slate-700">{formatDate(row.date)}</td>
                      <td className="px-2 py-2 font-mono text-xs text-slate-600">{row.tripNo || '-'}</td>
                      <td className="whitespace-nowrap px-2 py-2 font-mono font-semibold text-slate-700">{row.vehicleId?.vehicleNo || '-'}</td>
                      <td className="px-2 py-2 text-slate-700">
                        {[row.from, row.to].filter(Boolean).join(' → ') || '-'}
                        {row.material && <span className="block text-[11px] text-slate-500">{row.material}</span>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right text-slate-700">
                        {km > 0 && <span className="block">{formatNumber(km)} km</span>}
                        {tons > 0 && <span className="block">{formatNumber(tons, 3)} ton</span>}
                        {cft > 0 && <span className="block">{formatNumber(cft, 3)} cft</span>}
                        {!km && !tons && !cft && <span className="text-slate-400">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right">
                        {toNumber(row.rate) > 0
                          ? <span className="text-xs text-slate-600">{describeCharge(row.billingBasis, row.quantity, row.rate, row.distanceKm)}</span>
                          : <span className="badge-orange">No rate</span>}
                      </td>
                      <td className="whitespace-nowrap px-2 py-2 text-right text-slate-700">
                        {formatRupees(row.amount)}
                        {toNumber(row.receivedAmount) > 0 && <span className="block text-[10px] text-emerald-700">Paid {formatRupees(row.receivedAmount)}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold">
                        {isPicked && charge.skip && <span className="text-xs text-rose-600">{charge.skip}</span>}
                        {isPicked && next !== null && (
                          <span className={toNumber(row.receivedAmount) > next ? 'text-rose-600' : 'text-slate-900'}>{formatRupees(next)}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </FormSection>

      <FormSection number={3} title="Charge & Rate" tone="amber" hint="The picked trips are charged this way from now on. Material I supplied stays as it is. The bill, paid status and the party's ledger are worked out again.">
        <div>
          <span className="label">Charge these trips</span>
          <Segmented options={BASES} value={basis} onChange={setBasis} />
        </div>
        <div className="w-44">
          <label className="label" htmlFor="bulk-rate">Rate {basis === 'keep' ? '' : `per ${unit}`}</label>
          <input id="bulk-rate" type="number" inputMode="decimal" min="0" step="any" className="input" value={rate} onChange={(event) => setRate(event.target.value)} placeholder="₹" />
        </div>
        {basis === 'per_ton_km' && <p className="text-xs text-slate-600">Each trip: tons × km × rate.</p>}
        <div className="text-sm text-slate-600">
          {picked.length ? (
            <>
              <p>
                <b className="text-slate-900">{usable.length}</b> to price · now {formatRupees(oldTotal)}
                {newTotal !== null && <> → <b className="text-slate-900">{formatRupees(newTotal)}</b></>}
              </p>
              {missing > 0 && <p className="text-xs text-rose-600">{missing} picked trip{missing === 1 ? ' has' : 's have'} no km / tons / cft for this basis and will be skipped.</p>}
              {overPaid > 0 && <p className="text-xs text-rose-600">{overPaid} trip{overPaid === 1 ? ' was' : 's were'} paid more than the new bill and will be skipped.</p>}
            </>
          ) : <p className="text-slate-400">Tick the trips above.</p>}
        </div>
      </FormSection>
    </FormPopup>
  );
}
