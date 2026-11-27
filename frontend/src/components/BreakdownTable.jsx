import { Pencil, Trash2 } from 'lucide-react';
import { formatDate } from '../utils/format';
import { getBreakdownCategory } from '../utils/breakdown';
import { RowAction, TD, TH } from './ui';

// The breakdown ledger rows: one line per breakdown, newest first
export default function BreakdownTable({ rows, showVehicle = true, onEdit, onDelete }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left">
        <thead>
          <tr>
            <th className={TH}>No / Date</th>
            {showVehicle && <th className={TH}>Vehicle</th>}
            <th className={TH}>Cause</th>
            <th className={TH}>On Trip</th>
            <th className={TH}>Location</th>
            <th className={TH} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row._id} className="tbl-row cursor-pointer" onClick={() => onEdit?.(row)}>
              <td className={`${TD} whitespace-nowrap`}>
                <p className="font-mono text-xs font-semibold">{row.breakdownNo}</p>
                <p className="text-xs text-slate-500">{formatDate(row.date)}{row.time ? ` · ${row.time}` : ''}</p>
              </td>
              {showVehicle && <td className={`${TD} whitespace-nowrap font-mono font-semibold`}>{row.vehicleId?.vehicleNo || '—'}</td>}
              <td className={TD}>
                <p className="font-semibold text-slate-800">
                  {getBreakdownCategory(row.category)}
                  {row.severity === 'major' && <span className="badge-red ml-1">Major</span>}
                </p>
                <p className="max-w-[300px] truncate text-xs text-slate-500" title={row.reason}>{row.reason}</p>
              </td>
              <td className={`${TD} whitespace-nowrap`}>
                {row.onTrip
                  ? <span className="badge-blue">{row.tripId?.tripNo || 'On trip'}</span>
                  : <span className="text-xs text-slate-400">No</span>}
                {row.driverId?.name && <p className="text-xs text-slate-500">{row.driverId.name}</p>}
              </td>
              <td className={TD}>{row.location || '—'}</td>
              <td className={TD} onClick={(event) => event.stopPropagation()}>
                <div className="flex justify-end">
                  <RowAction title="Edit" icon={Pencil} onClick={() => onEdit?.(row)} />
                  {onDelete && <RowAction title="Delete" icon={Trash2} tone="rose" onClick={() => onDelete(row)} />}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
