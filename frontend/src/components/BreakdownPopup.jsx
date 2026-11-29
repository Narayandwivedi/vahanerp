import { useState } from 'react';
import { toast } from 'react-toastify';
import apiClient from '../utils/api';
import useFetch from '../utils/useFetch';
import useMasters from '../utils/useMasters';
import { formatDate, idOf, toDayInput, todayInput } from '../utils/format';
import { meterUnitOf } from '../utils/meter';
import { BREAKDOWN_CATEGORIES } from '../utils/breakdown';
import FormPopup from './FormPopup';
import Segmented from './Segmented';
import FormSection, { FieldGrid } from './FormSection';
import { DriverSelect, SearchableSelect, VehicleSelect } from './Pickers';
import { Field, MoneyInput } from './ui';

// A vehicle breakdown: which vehicle, when, where, why, and on a trip or not
// approve(payload): opened from the Activity Center to change a staff entry; Save approves it with these changes
export default function BreakdownPopup({ breakdown = null, preset = {}, onClose, onSaved, approve = null }) {
  const { vehicles } = useMasters();
  const { data: drivers } = useFetch('/payroll/employees', { role: 'driver' }, []);
  const [form, setForm] = useState(() => (breakdown
    ? {
      ...breakdown,
      date: toDayInput(breakdown.date),
      vehicleId: idOf(breakdown.vehicleId),
      tripId: idOf(breakdown.tripId),
      driverId: idOf(breakdown.driverId),
      odometer: breakdown.odometer || '',
    }
    : {
      date: todayInput(), time: '', vehicleId: '', onTrip: false, tripId: '', driverId: '', location: '', odometer: '',
      category: '', reason: '', severity: 'minor', notes: '', ...preset,
    }));
  const [saving, setSaving] = useState(false);
  const set = (field, value) => setForm((prev) => ({ ...prev, [field]: value }));

  const vehicle = vehicles.find((item) => item._id === form.vehicleId);
  // Trips of this vehicle around the breakdown day, to pick the one it broke down on
  const { data: trips } = useFetch(form.vehicleId && form.onTrip ? '/trips' : null, {
    vehicleId: form.vehicleId,
    from: toDayInput(new Date(new Date(form.date || todayInput()).getTime() - 15 * 86400000)),
    to: form.date || todayInput(),
  }, []);
  const tripItems = (trips || []).map((trip) => ({
    value: trip._id,
    label: trip.tripNo,
    tags: [formatDate(trip.date), [trip.from, trip.to].filter(Boolean).join(' → ')].filter(Boolean).join(' · '),
  }));
  // The breakdown's trip may be older than the list above
  if (form.tripId && breakdown?.tripId?._id === form.tripId && !tripItems.some((item) => item.value === form.tripId)) {
    tripItems.unshift({ value: form.tripId, label: breakdown.tripId.tripNo, tags: formatDate(breakdown.tripId.date) });
  }

  const pickVehicle = (value) => setForm((prev) => ({ ...prev, vehicleId: value, tripId: '' }));
  const pickTrip = (value) => {
    const trip = (trips || []).find((item) => item._id === value);
    setForm((prev) => ({
      ...prev,
      tripId: value,
      driverId: prev.driverId || idOf(trip?.driverId),
      location: prev.location || [trip?.from, trip?.to].filter(Boolean).join(' → '),
    }));
  };

  const handleSubmit = async () => {
    setSaving(true);
    try {
      const payload = {
        date: form.date, time: form.time, vehicleId: form.vehicleId, onTrip: form.onTrip, tripId: form.onTrip ? form.tripId : '',
        driverId: form.driverId, location: form.location, odometer: form.odometer, category: form.category || 'other',
        reason: form.reason, severity: form.severity, notes: form.notes,
      };
      const saved = approve ? await approve(payload) : breakdown?._id ? await apiClient.put(`/breakdowns/${breakdown._id}`, payload) : await apiClient.post('/breakdowns', payload);
      // A staff save with "save on approval" waits for the owner
      if (!approve) toast.success(saved?.pendingApproval ? 'Sent to the owner for approval' : 'Breakdown saved');
      onSaved?.();
      onClose();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormPopup
      title={approve ? 'Edit & Approve' : breakdown?._id ? `Edit Breakdown ${breakdown.breakdownNo || ''}` : 'Add Breakdown'}
      submitLabel={approve ? 'Save & Approve' : 'Save'}
      subtitle="Which vehicle broke down, when, and why"
      onClose={onClose}
      onSubmit={handleSubmit}
      submitDisabled={saving}
      maxWidth="max-w-3xl"
    >
      <FormSection number={1} title="Breakdown" tone="rose">
        <FieldGrid cols={2}>
          <Field label="Vehicle" required>
            <VehicleSelect vehicles={vehicles} value={form.vehicleId} onChange={pickVehicle} required includeSold={Boolean(breakdown)} />
          </Field>
          <FieldGrid cols={2}>
            <Field label="Date" required htmlFor="bd-date">
              <input id="bd-date" type="date" className="input" value={form.date} onChange={(event) => set('date', event.target.value)} required />
            </Field>
            <Field label="Time" htmlFor="bd-time">
              <input id="bd-time" type="time" className="input" value={form.time} onChange={(event) => set('time', event.target.value)} />
            </Field>
          </FieldGrid>
          <Field label="Broke down on a trip?">
            <Segmented
              value={form.onTrip ? 'yes' : 'no'}
              onChange={(value) => setForm((prev) => ({ ...prev, onTrip: value === 'yes', tripId: value === 'yes' ? prev.tripId : '' }))}
              options={[{ key: 'no', label: 'No' }, { key: 'yes', label: 'Yes, on a trip' }]}
            />
          </Field>
          {form.onTrip ? (
            <Field label="Trip" hint={form.vehicleId ? 'Trips of this vehicle in the 15 days before' : 'Pick the vehicle first'}>
              <SearchableSelect items={tripItems} value={form.tripId} onChange={pickTrip} allowEmpty emptyLabel="Trip not listed" searchPlaceholder="Search trip no." />
            </Field>
          ) : <div className="hidden sm:block" />}
          <Field label="Location" htmlFor="bd-loc">
            <input id="bd-loc" className="input" value={form.location} onChange={(event) => set('location', event.target.value)} placeholder="Highway, village, site…" />
          </Field>
          <Field label="Meter Reading" hint="Optional, updates the meter">
            <MoneyInput prefix="" suffix={meterUnitOf(vehicle)} value={form.odometer} onChange={(value) => set('odometer', value)} />
          </Field>
          <Field label="Driver">
            <DriverSelect drivers={drivers || []} value={form.driverId} onChange={(value) => set('driverId', value)} emptyLabel="No driver" />
          </Field>
          <Field label="Severity">
            <Segmented value={form.severity} onChange={(value) => set('severity', value)} options={[{ key: 'minor', label: 'Minor (on the spot)' }, { key: 'major', label: 'Major (towed / workshop)' }]} />
          </Field>
        </FieldGrid>
      </FormSection>

      <FormSection number={2} title="Reason" tone="amber">
        <Field label="What broke">
          <div className="flex flex-wrap gap-1.5">
            {BREAKDOWN_CATEGORIES.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => set('category', option.value)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 transition ${form.category === option.value ? 'bg-primary-600 text-white ring-primary-600' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-300'}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Reason / Details" required htmlFor="bd-reason">
          <textarea id="bd-reason" rows={2} className="input resize-none" value={form.reason} onChange={(event) => set('reason', event.target.value)} placeholder="e.g. Clutch plate burnt on the ghat, gearbox jammed" required />
        </Field>
        <Field label="Notes" htmlFor="bd-notes">
          <textarea id="bd-notes" rows={2} className="input resize-none" value={form.notes} onChange={(event) => set('notes', event.target.value)} placeholder="Anything else…" />
        </Field>
      </FormSection>

    </FormPopup>
  );
}
