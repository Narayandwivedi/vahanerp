// Same list as backend/models/Breakdown.js
export const BREAKDOWN_CATEGORIES = [
  { value: 'engine', label: 'Engine' },
  { value: 'tyre', label: 'Tyre / Puncture' },
  { value: 'brake', label: 'Brake' },
  { value: 'clutch_gearbox', label: 'Clutch / Gearbox' },
  { value: 'electrical', label: 'Electrical / Battery' },
  { value: 'suspension', label: 'Suspension / Spring' },
  { value: 'cooling', label: 'Radiator / Cooling' },
  { value: 'fuel_system', label: 'Fuel System' },
  { value: 'hydraulic', label: 'Hydraulic' },
  { value: 'accident', label: 'Accident' },
  { value: 'other', label: 'Other' },
];

export const getBreakdownCategory = (value) => BREAKDOWN_CATEGORIES.find((row) => row.value === value)?.label || 'Other';

// Count, trips and the most common cause of a list of breakdowns
export const summarizeBreakdowns = (rows) => {
  const list = rows || [];
  const byCategory = {};
  list.forEach((row) => {
    const key = row.category || 'other';
    byCategory[key] = (byCategory[key] || 0) + 1;
  });
  const causes = Object.entries(byCategory).sort((a, b) => b[1] - a[1]);
  return {
    count: list.length,
    onTrip: list.filter((row) => row.onTrip).length,
    vehicles: new Set(list.map((row) => row.vehicleId?._id || row.vehicleId).filter(Boolean)).size,
    topCause: causes[0] ? getBreakdownCategory(causes[0][0]) : '',
    causes: causes.map(([key, count]) => ({ key, label: getBreakdownCategory(key), count })),
  };
};
