import { formatDisplayDate } from './statementDates';

const HEADER_STYLE = { fontWeight: 'bold', backgroundColor: '#E2E8F0' };
const TOTAL_STYLE = { fontWeight: 'bold', backgroundColor: '#F1F5F9' };

// Excel keeps dates without a time zone, so the local calendar day is written as is
// (a sale at 00:30 IST would otherwise land on the previous day)
const toExcelDay = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
};

const toCell = (column, value, style = {}) => {
  if (value === null || value === undefined || value === '') return null;
  if (column.type === 'number') {
    const number = Number(value);
    return Number.isFinite(number) ? { value: number, type: Number, format: column.format || '#,##0.00', ...style } : null;
  }
  if (column.type === 'date') {
    const day = toExcelDay(value);
    return day ? { value: day, type: Date, format: 'dd/mm/yyyy', ...style } : null;
  }
  return { value: String(value), type: String, ...style };
};

// One sheet of the workbook; takes what downloadExcel takes
const buildSheet = ({ sheet, columns, rows, totals, titleLines = [], endLines = [] }) => {
  const titleRows = titleLines.length > 0
    ? [...titleLines.map((line, index) => [{ value: line, type: String, ...(index === 0 ? { fontWeight: 'bold' } : {}) }]), [null]]
    : [];
  const data = [
    ...titleRows,
    columns.map((column) => ({ value: column.header, ...HEADER_STYLE })),
    // A row with emphasis (a group heading or subtotal) is written bold on a shaded background
    ...rows.map((row) => columns.map((column) => toCell(column, column.value(row), row?.emphasis ? TOTAL_STYLE : undefined)))
  ];
  if (totals) {
    data.push(columns.map((column, index) => {
      const value = totals[column.key];
      if (index === 0 && value === undefined) return { value: 'Total', type: String, ...TOTAL_STYLE };
      return toCell(column, value, TOTAL_STYLE);
    }));
  }
  // Lines under the table, after a blank row (the first in bold)
  if (endLines.length > 0) {
    data.push([null], ...endLines.map((line, index) => [{ value: line, type: String, ...(index === 0 ? { fontWeight: 'bold' } : {}) }]));
  }
  return {
    data,
    sheet,
    columns: columns.map((column) => ({ width: column.width || 14 })),
    stickyRowsCount: titleRows.length + 1
  };
};

/** Download several tables as one .xlsx file, a sheet each. */
export const downloadExcelSheets = async ({ fileName, sheets }) => {
  // Loaded only when someone exports, so it stays out of the app's first load
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  await writeExcelFile(sheets.map(buildSheet)).toFile(fileName);
};

/**
 * Download rows as an .xlsx file.
 * columns: [{ key, header, width, type: 'text' | 'number' | 'date', format, value: (row) => any }]
 * totals: { [column key]: value } for a bold last row; the first column reads "Total" unless given
 * titleLines: lines written above the table (the first in bold), e.g. the party and the period
 * endLines: lines written under the table after a blank row (the first in bold)
 * A row with emphasis: true (a group heading or subtotal) is bold on a shaded background
 */
export const downloadExcel = ({ fileName, ...table }) => downloadExcelSheets({ fileName, sheets: [table] });

// "Sales 01 Apr 2026 to 20 Oct 2026.xlsx" (or .pdf)
export const getExportFileName = (name, from, to, extension = 'xlsx') => (
  `${name} ${from === to ? formatDisplayDate(from) : `${formatDisplayDate(from)} to ${formatDisplayDate(to)}`}.${extension}`
);
