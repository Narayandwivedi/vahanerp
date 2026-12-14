import apiClient from './api';
import { downloadExcel, getExportFileName } from './excelExport';
import { createStatementPdf } from './partyStatementPdf';
import { formatRangeLabel, toLocalDateInput } from './statementDates';

/**
 * Party statement (as in CrusherBook): the party ledger of a month, your own dates or the whole lifetime,
 * oldest first, with the balance brought forward, month-wise totals, a closing balance and, when asked,
 * the trips by vehicle. As PDF (download, view or share on WhatsApp) or Excel.
 */

const UNITS = { per_trip: 'trip', per_km: 'km', per_ton: 'ton', per_cft: 'cft', per_hour: 'hour', per_day: 'day' };

// Rs 200 or Rs 1,150.50: the PDF font cannot print the rupee sign
const formatRs = (value) => `Rs ${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const qty = (value, digits = 3) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: digits });
const formatPlainAmount = (value) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// "12,000.00 Dr" (they owe me) / "8,000.00 Cr" (I owe them)
const formatStatementBalance = (value) => {
  const amount = Number(value || 0);
  const text = formatPlainAmount(Math.abs(amount));
  return amount === 0 ? text : `${text} ${amount > 0 ? 'Dr' : 'Cr'}`;
};

const describeBalance = (value) => {
  const amount = Number(value || 0);
  const text = `Rs ${formatPlainAmount(Math.abs(amount))}`;
  if (amount > 0) return `${text} Receivable`;
  if (amount < 0) return `${text} Payable`;
  return `${text} (Settled)`;
};

// "30 ton × 100 km @ Rs 4" / "120 km @ Rs 50/km" / "Fixed Rs 5,000"
const chargeText = (trip) => {
  const rate = Number(trip.rate || 0);
  if (trip.billingBasis === 'fixed') return rate ? `Fixed ${formatRs(rate)}` : '';
  if (trip.billingBasis === 'per_ton_km') return `${qty(trip.quantity)} ton x ${qty(trip.distanceKm, 2)} km${rate ? ` @ ${formatRs(rate)}/ton/km` : ''}`;
  const unit = UNITS[trip.billingBasis] || '';
  const amount = Number(trip.quantity || 0);
  if (trip.billingBasis === 'per_trip' && amount === 1) return rate ? `1 trip @ ${formatRs(rate)}` : '';
  return `${qty(amount)} ${unit}${rate ? ` @ ${formatRs(rate)}/${unit}` : ''}`;
};

// What a trip carried and how far, when it was charged some other way (per trip): "100 km · 30 ton"
const loadText = (trip) => {
  const parts = [];
  if (!['per_km', 'per_ton_km'].includes(trip.billingBasis) && Number(trip.tripKm) > 0) parts.push(`${qty(trip.tripKm, 2)} km`);
  if (!['per_ton', 'per_cft', 'per_ton_km'].includes(trip.billingBasis) && Number(trip.loadQuantity) > 0) parts.push(`${qty(trip.loadQuantity)} ${trip.loadUnit || 'ton'}`);
  return parts.join('  ·  ');
};

const statementVehicle = (row) => String(row.trip?.vehicleNo || row.vehicleNo || '').trim();

// The particulars of an entry, line by line, for the PDF: { size: 'main' | 'small', parts: [{ text, tone, bold, tag }] }
const statementParticulars = (row) => {
  const trip = row.trip;
  if (!trip) {
    const detail = String(row.details || '').trim();
    return [
      { size: 'main', parts: [{ text: row.kind, bold: true, tone: row.credit > 0 && row.kind === 'Received' ? 'green' : 'ink' }] },
      ...(detail ? [{ size: 'small', parts: [{ text: detail, tone: 'muted' }] }] : []),
    ];
  }
  const route = [trip.from, trip.to].filter(Boolean).join(' -> ');
  const lines = [{
    size: 'main',
    parts: [
      { text: 'Trip', bold: true },
      ...(route ? [{ text: route, bold: true }] : []),
      ...(trip.material ? [{ text: trip.material, tone: 'blue', bold: true, tag: true }] : []),
    ],
  }];
  const charge = chargeText(trip);
  if (charge) lines.push({ size: 'main', parts: [{ text: charge, bold: true }] });
  else lines.push({ size: 'main', parts: [{ text: 'No rate yet', tone: 'amber', bold: true }] });
  const extra = [loadText(trip)];
  if (Number(trip.materialAmount) > 0) {
    const material = `${trip.material || 'Material'}${Number(trip.materialQuantity) > 0 ? ` ${qty(trip.materialQuantity)} ${trip.materialUnit || ''}` : ''}`.trim();
    extra.push(`Freight ${formatRs(trip.freightAmount)} + ${material} ${formatRs(trip.materialAmount)}`);
  }
  const small = extra.filter(Boolean).join('  ·  ');
  if (small) lines.push({ size: 'small', parts: [{ text: small, tone: 'muted' }] });
  return lines;
};

// The same particulars on one line, for Excel
const describeStatementEntry = (row) => statementParticulars(row)
  .flatMap((line) => line.parts.map((part) => part.text))
  .filter(Boolean)
  .join(' · ');

// The party's trips in the period by vehicle: trips, km, tons, cft and the amount billed
const buildVehicleAnalytics = (entries) => {
  const byVehicle = new Map();
  entries.filter((row) => row.trip).forEach((row) => {
    const name = row.trip.vehicleNo || 'Vehicle';
    if (!byVehicle.has(name)) byVehicle.set(name, { material: name, trips: 0, km: 0, tons: 0, cft: 0, amount: 0 });
    const item = byVehicle.get(name);
    item.trips += 1;
    item.km += Number(row.trip.tripKm || 0);
    if (row.trip.loadUnit === 'cft') item.cft += Number(row.trip.loadQuantity || 0);
    else if ((row.trip.loadUnit || 'ton') === 'ton') item.tons += Number(row.trip.loadQuantity || 0);
    item.amount += Number(row.debit || 0);
  });
  return [...byVehicle.values()]
    .map((item) => ({ ...item, km: Math.round(item.km * 100) / 100, tons: Math.round(item.tons * 1000) / 1000, cft: Math.round(item.cft * 100) / 100 }))
    .sort((a, b) => b.trips - a.trips || a.material.localeCompare(b.material));
};

const describeVehicleAnalytics = (item) => `${item.material}: ${[
  `${item.trips} trip${item.trips === 1 ? '' : 's'}`,
  item.km ? `${qty(item.km, 2)} km` : '',
  item.tons ? `${qty(item.tons)} ton` : '',
  item.cft ? `${qty(item.cft, 2)} cft` : '',
  formatRs(item.amount),
].filter(Boolean).join(' · ')}`;

// Opens, downloads or shares the PDF. Sharing sends the file itself (WhatsApp, Gmail, ...) where the device can;
// elsewhere the PDF is downloaded and the party's WhatsApp chat opened to attach it.
const deliverStatementPdf = async (doc, { format, fileName, viewTab, party, closingBalance, companyName }) => {
  if (format === 'view') {
    const url = URL.createObjectURL(doc.output('blob'));
    if (viewTab) viewTab.location.href = url;
    else window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'view';
  }
  if (format !== 'share') {
    doc.save(fileName);
    return 'download';
  }
  const dues = Number(closingBalance || 0);
  const text = [
    `Dear ${party.name},`,
    `Please find attached your account statement${companyName ? ` from ${companyName}` : ''}.`,
    dues > 0 ? `Balance due: Rs ${formatPlainAmount(dues)}` : dues < 0 ? `Balance payable to you: Rs ${formatPlainAmount(-dues)}` : 'Your account is settled.',
    dues > 0 ? 'Kindly clear the pending dues at the earliest.' : '',
  ].filter(Boolean).join('\n');
  const file = new File([doc.output('blob')], fileName, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName.replace(/\.pdf$/i, ''), text });
      return 'shared';
    } catch (shareError) {
      if (shareError?.name === 'AbortError') return 'cancelled';
      // Not allowed (the click was too long ago): fall through to download and WhatsApp
    }
  }
  doc.save(fileName);
  let mobile = String(party.mobile || '').replace(/\D/g, '');
  if (!mobile) return 'download';
  if (mobile.length === 10) mobile = `91${mobile}`;
  window.location.href = `whatsapp://send?phone=${mobile}&text=${encodeURIComponent(text)}`;
  return 'whatsapp';
};

const dayOf = (value) => toLocalDateInput(new Date(value));

/**
 * Build and deliver the statement. format: 'excel', 'pdf' (download), 'view' or 'share'.
 * fromDay / toDay are yyyy-mm-dd; lifetime runs from the first entry to today.
 * withOpening off: only the period's own entries, the balance counted from zero.
 * Returns what happened: 'view', 'shared', 'whatsapp', 'download', 'cancelled' or 'excel'; and whether notes were found.
 */
export const exportPartyStatement = async ({ partyId, format, fromDay, toDay, viewTab, lifetime = false, withNotes = false, withOpening = true, withAnalytics = false }) => {
  const ledger = await apiClient.get(`/reports/party-ledger/${partyId}`);
  const party = ledger.party || {};
  const all = Array.isArray(ledger.rows) ? ledger.rows : [];
  const entries = all.filter((row) => (lifetime || dayOf(row.date) >= fromDay) && dayOf(row.date) <= toDay);
  // The balance brought forward: the party's opening balance and every entry before the period
  const before = lifetime ? [] : all.filter((row) => dayOf(row.date) < fromDay);
  const broughtForward = before.length ? Number(before[before.length - 1].balance || 0) : Number(ledger.openingBalance || 0);
  const leftOut = withOpening ? 0 : broughtForward;
  const openingBalance = withOpening ? broughtForward : 0;
  const closingBalance = (entries.length ? Number(entries[entries.length - 1].balance || 0) : broughtForward) - leftOut;
  const partyName = party.name || 'Party';

  // A lifetime statement runs from the party's first entry (or the day it was added) to today
  let periodFrom = fromDay;
  if (lifetime) periodFrom = [entries[0]?.date, party.createdAt].filter(Boolean).map(dayOf).sort()[0] || toDay;

  // Longer than a month: month by month, each with a heading and a total
  const monthKey = (value) => dayOf(value).slice(0, 7);
  const monthWise = lifetime || periodFrom.slice(0, 7) !== toDay.slice(0, 7);
  const rows = withOpening ? [{ kind: 'opening', date: `${periodFrom}T00:00:00`, balance: openingBalance }] : [];
  let month = null;
  const closeMonth = () => { if (month) rows.push(month.total); };
  entries.forEach((row) => {
    const entry = { kind: 'entry', row, debit: Number(row.debit || 0), credit: Number(row.credit || 0), balance: Number(row.balance || 0) - leftOut };
    if (monthWise && (!month || month.key !== monthKey(row.date))) {
      closeMonth();
      const label = new Date(row.date).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
      rows.push({ kind: 'month', label, emphasis: true });
      month = { key: monthKey(row.date), total: { kind: 'monthTotal', label, count: 0, debit: 0, credit: 0, balance: 0, emphasis: true } };
    }
    if (month) {
      month.total.count += 1;
      month.total.debit += entry.debit;
      month.total.credit += entry.credit;
      month.total.balance = entry.balance;
    }
    rows.push(entry);
  });
  closeMonth();

  const entryRows = rows.filter((row) => row.kind === 'entry');
  const sum = (key) => entryRows.reduce((total, row) => total + Number(row[key] || 0), 0);
  const noteOf = (row) => (row.kind === 'entry' ? String(row.row.trip?.notes || '').replace(/\s+/g, ' ').trim() : '');
  const hasNotes = withNotes && entryRows.some(noteOf);
  const vehicleOf = (row) => (row.kind === 'entry' ? statementVehicle(row.row) : '');
  const hasVehicle = entryRows.some(vehicleOf);
  const describeRow = (row) => {
    if (row.kind === 'opening') return 'Opening Balance';
    if (row.kind === 'month') return row.label;
    if (row.kind === 'monthTotal') return `Total ${row.label} (${row.count} entr${row.count === 1 ? 'y' : 'ies'}) · balance at month end`;
    return describeStatementEntry(row.row);
  };

  const columns = [
    { key: 'date', header: 'Date', type: 'date', width: 12, pdfWidth: 17, value: (row) => (row.kind === 'opening' ? row.date : row.kind === 'entry' ? row.row.date : '') },
    { key: 'voucher', header: 'Voucher No', width: 14, pdfWidth: 21, value: (row) => (row.kind === 'entry' ? row.row.ref || '' : '') },
    { key: 'particulars', header: 'Particulars', width: 52, value: describeRow, rich: (row) => (row.kind === 'entry' ? statementParticulars(row.row) : null) },
    ...(hasVehicle ? [{ key: 'vehicle', header: 'Vehicle No', width: 14, maxPdfWidth: 28, value: vehicleOf }] : []),
    ...(hasNotes ? [{ key: 'notes', header: 'Notes', width: 36, pdfWidth: 55, value: noteOf }] : []),
    { key: 'debit', header: 'Debit', type: 'number', format: '#,##0.00', width: 14, pdfWidth: 21, value: (row) => row.debit || '' },
    { key: 'credit', header: 'Credit', type: 'number', format: '#,##0.00', width: 14, pdfWidth: 21, value: (row) => row.credit || '' },
    { key: 'balance', header: 'Balance', width: 18, pdfWidth: 25, align: 'right', value: (row) => (row.kind === 'month' ? '' : formatStatementBalance(row.balance)) },
  ];
  const totals = {
    date: withOpening ? 'Total / Closing Balance' : 'Total / Balance',
    debit: sum('debit'),
    credit: sum('credit'),
    balance: formatStatementBalance(closingBalance),
  };

  const business = ledger.business || {};
  const companyName = String(business.name || '').trim();
  const contact = [party.mobile, party.address].filter(Boolean).join(' · ');
  const periodText = lifetime
    ? `Lifetime (${formatRangeLabel(periodFrom, toDay)})`
    : `${formatRangeLabel(fromDay, toDay)}${monthWise ? ', month-wise' : ''}`;
  const titleLines = [
    `Party Statement: ${partyName}`,
    contact,
    `Period: ${periodText}`,
    withOpening
      ? `Opening: ${describeBalance(openingBalance)}  |  Closing: ${describeBalance(closingBalance)}`
      : `Balance of this period: ${describeBalance(closingBalance)}`,
    'Dr = receivable from the party, Cr = payable to the party',
  ].filter(Boolean);
  const analytics = withAnalytics ? buildVehicleAnalytics(entries) : null;
  const baseName = `${partyName.replace(/[\\/:*?"<>|]/g, '-')} ${lifetime ? 'Lifetime ' : ''}Statement`;

  if (format === 'excel') {
    await downloadExcel({
      fileName: getExportFileName(baseName, periodFrom, toDay),
      sheet: 'Statement',
      titleLines: companyName ? [companyName, ...titleLines] : titleLines,
      endLines: analytics ? ['Trips by vehicle in this period', ...(analytics.length ? analytics.map(describeVehicleAnalytics) : ['No trips'])] : [],
      columns,
      rows,
      totals,
    });
    return { done: 'excel', notesMissing: withNotes && !hasNotes };
  }

  const doc = await createStatementPdf({
    business,
    party: { ...party, name: partyName },
    periodLabel: periodText,
    columns,
    rows,
    totals,
    summary: { opening: withOpening ? openingBalance : null, debit: totals.debit, credit: totals.credit, closing: closingBalance },
    analytics,
  });
  const fileName = getExportFileName(baseName, periodFrom, toDay, 'pdf');
  const done = await deliverStatementPdf(doc, { format, fileName, viewTab, party: { ...party, name: partyName }, closingBalance, companyName });
  return { done, notesMissing: false };
};
