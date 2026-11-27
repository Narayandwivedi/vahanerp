import { useState } from 'react';
import { AlertTriangle, MapPin, Plus, Truck, Wrench } from 'lucide-react';
import { toast } from 'react-toastify';
import apiClient from '../utils/api';
import useFetch from '../utils/useFetch';
import useMasters from '../utils/useMasters';
import { currentMonthInput, monthBounds } from '../utils/format';
import { BREAKDOWN_CATEGORIES, summarizeBreakdowns } from '../utils/breakdown';
import StatCard from '../components/StatCard';
import MonthFilter from '../components/MonthFilter';
import Segmented from '../components/Segmented';
import BreakdownPopup from '../components/BreakdownPopup';
import BreakdownTable from '../components/BreakdownTable';
import { OptionSelect, VehicleSelect } from '../components/Pickers';
import { EmptyState, ErrorBox, Loading, Page, PageHeader, PanelHeader } from '../components/ui';

// Breakdown ledger: which vehicle broke down, when, why and on which trip
export default function Breakdowns() {
  const [period, setPeriod] = useState('month');
  const [month, setMonth] = useState(currentMonthInput());
  const [vehicleId, setVehicleId] = useState('');
  const [category, setCategory] = useState('');
  const [onTrip, setOnTrip] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const { vehicles } = useMasters();
  const params = { ...(period === 'month' ? monthBounds(month) : {}), vehicleId, category, onTrip, search };
  const { data, loading, error, reload } = useFetch('/breakdowns', params, []);

  const list = data || [];
  const summary = summarizeBreakdowns(list);

  // Which vehicles break down most
  const byVehicle = Object.values(list.reduce((acc, row) => {
    const key = row.vehicleId?._id || 'none';
    acc[key] = acc[key] || { id: row.vehicleId?._id || '', vehicleNo: row.vehicleId?.vehicleNo || '—', count: 0 };
    acc[key].count += 1;
    return acc;
  }, {})).sort((a, b) => b.count - a.count);

  const handleDelete = async (row) => {
    if (!window.confirm(`Delete breakdown ${row.breakdownNo}? `)) return;
    try {
      await apiClient.delete(`/breakdowns/${row._id}`);
      toast.success('Breakdown deleted');
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <Page>
      <PageHeader title="Breakdowns" subtitle="Which vehicle broke down, when, and why">
        <button type="button" className="btn-primary" onClick={() => setEditing({})}><Plus size={18} /> Add Breakdown</button>
      </PageHeader>
      <ErrorBox message={error} />

      <section className="grid grid-cols-2 gap-2 md:gap-3 lg:grid-cols-4">
        <StatCard compact icon={Wrench} tone="amber" label="Breakdowns" value={summary.count} />
        <StatCard compact icon={Truck} tone="indigo" label="Vehicles" value={summary.vehicles} hint={byVehicle[0]?.count > 1 ? `Most: ${byVehicle[0].vehicleNo}` : ''} />
        <StatCard compact icon={MapPin} tone="rose" label="On a Trip" value={summary.onTrip} />
        <StatCard compact icon={AlertTriangle} tone="slate" label="Most Common" value={summary.topCause || '—'} />
      </section>

      {(summary.causes.length > 0 || byVehicle.length > 1) && (
        <div className="space-y-2">
          {summary.causes.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {summary.causes.map((cause) => (
                <button
                  key={cause.key}
                  type="button"
                  onClick={() => setCategory(category === cause.key ? '' : cause.key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${category === cause.key ? 'bg-primary-600 text-white ring-primary-600' : 'bg-white text-slate-700 ring-slate-200'}`}
                >
                  {cause.label} × {cause.count}
                </button>
              ))}
            </div>
          )}
          {byVehicle.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {byVehicle.slice(0, 8).map((row) => (
                <button
                  key={row.vehicleNo}
                  type="button"
                  onClick={() => setVehicleId(vehicleId === row.id ? '' : row.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${vehicleId === row.id ? 'bg-primary-600 text-white ring-primary-600' : 'bg-white text-slate-700 ring-slate-200'}`}
                >
                  <span className="font-mono">{row.vehicleNo}</span> × {row.count}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <section className="panel">
        <PanelHeader title="Breakdown Ledger" count={list.length} search={search} onSearch={setSearch} searchPlaceholder="Search no, reason, place" onRefresh={reload} loading={loading}>
          <div className="w-44"><VehicleSelect vehicles={vehicles} value={vehicleId} onChange={setVehicleId} allowEmpty emptyLabel="All vehicles" includeSold /></div>
          <div className="w-40"><OptionSelect options={[{ value: '', label: 'Any cause' }, ...BREAKDOWN_CATEGORIES]} value={category} onChange={setCategory} ariaLabel="Cause" /></div>
          <div className="w-36"><OptionSelect options={[{ value: '', label: 'Trip or not' }, { value: 'true', label: 'On a trip' }, { value: 'false', label: 'Not on a trip' }]} value={onTrip} onChange={setOnTrip} ariaLabel="On a trip" /></div>
          <Segmented value={period} onChange={setPeriod} options={[{ key: 'month', label: 'Month' }, { key: 'all', label: 'All time' }]} />
          {period === 'month' && <MonthFilter value={month} onChange={setMonth} />}
        </PanelHeader>
        {loading && !list.length ? <Loading /> : list.length === 0 ? <EmptyState title="No breakdowns" hint="Record a breakdown when a vehicle stops on the road" /> : (
          <BreakdownTable rows={list} onEdit={setEditing} onDelete={handleDelete} />
        )}
      </section>

      {editing && <BreakdownPopup breakdown={editing._id ? editing : null} onClose={() => setEditing(null)} onSaved={reload} />}
    </Page>
  );
}
