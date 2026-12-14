import { drawLine, needsImage, renderTextImage, wrapImageText } from './pdfExport';

// A party statement as a printable A4 PDF: the business letterhead, who the statement is for and the period,
// a summary of opening, debit, credit and closing, the entries month by month and the closing balance in words.

const INK = [15, 23, 42];
const MUTED = [100, 116, 139];
const BRAND = [30, 41, 59];
const LINE = [203, 213, 225];
const ZEBRA = [248, 250, 252];
const MONTH_FILL = [224, 242, 254];
const MONTH_TOTAL_FILL = [241, 245, 249];
const OPENING_FILL = [254, 249, 195];
const GREEN = [21, 128, 61];
const RED = [185, 28, 28];
const MARGIN = 10;

const money = (value) => Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const toCellText = (column, value) => {
  if (value === null || value === undefined || value === '') return '';
  if (column.type === 'number') {
    const number = Number(value);
    return Number.isFinite(number) && number !== 0 ? money(number) : '';
  }
  if (column.type === 'date') {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }
  return String(value);
};

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
  'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const belowHundred = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const belowThousand = (n) => {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  return [hundreds ? `${ONES[hundreds]} Hundred` : '', rest ? belowHundred(rest) : ''].filter(Boolean).join(' ');
};

// Indian numbering: 12,34,567 is "Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven"
const integerInWords = (value) => {
  if (value === 0) return 'Zero';
  const parts = [];
  let n = value;
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  if (crore) parts.push(`${integerInWords(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (n) parts.push(belowThousand(n));
  return parts.join(' ');
};

export const rupeesInWords = (value) => {
  const amount = Math.round(Math.abs(Number(value || 0)) * 100);
  const rupees = Math.floor(amount / 100);
  const paise = amount % 100;
  return `Rupees ${integerInWords(rupees)}${paise ? ` and ${belowHundred(paise)} Paise` : ''} Only`;
};

// What a balance means for the business: the party owes it (Dr) or it owes the party (Cr)
const balanceMeaning = (value) => {
  const amount = Number(value || 0);
  if (amount > 0) return { text: 'Party will pay you', color: GREEN, suffix: 'Dr' };
  if (amount < 0) return { text: 'You have to pay', color: RED, suffix: 'Cr' };
  return { text: 'Settled', color: MUTED, suffix: '' };
};

const rgbCss = (rgb) => `rgb(${rgb.join(',')})`;

// One line of text, fitted into widthMm by shrinking the font when it is too long
const fitText = (doc, text, x, y, sizePt, bold, widthMm, options = {}) => {
  if (!text) return;
  doc.setFont('helvetica', bold ? 'bold' : 'normal');
  let size = sizePt;
  if (!needsImage(text)) {
    doc.setFontSize(size);
    while (size > 6 && doc.getTextWidth(text) > widthMm) {
      size -= 0.5;
      doc.setFontSize(size);
    }
  } else {
    while (size > 6 && renderTextImage(text, size, bold).width > widthMm) size -= 0.5;
  }
  doc.setFontSize(size);
  drawLine(doc, text, x, y, size, bold, options);
};

const BODY_PT = 7.6;
const SMALL_PT = 6.5;
const HEAD_PT = 7.4;
const FOOT_PT = 8.2;
const PAD_X = 1.6;
const PAD_Y = 1.25;
const PT_MM = 25.4 / 72;
// The particulars get at least this much of the page; past it the statement turns landscape
const MIN_PARTICULARS = 72;

// Colours of the particulars: the text, and the light fill of a tag
const TONES = {
  ink: { text: INK, fill: [241, 245, 249] },
  muted: { text: MUTED, fill: [241, 245, 249] },
  green: { text: GREEN, fill: [220, 252, 231] },
  amber: { text: [180, 83, 9], fill: [254, 243, 199] },
  blue: { text: [29, 78, 216], fill: [219, 234, 254] },
  violet: { text: [109, 40, 217], fill: [237, 233, 254] }
};
const RICH_SIZES = { main: BODY_PT, small: 6.6 };
const RICH_GAP = 1.8;
const TAG_PAD = 0.9;
// Every line of every column sits on one grid, so the lines of a row line up across its columns and the gaps
// are even: the first baseline where the table puts its own text, then one fixed step per line, small or not.
const BODY_MM = BODY_PT * PT_MM;
const LINE_STEP = BODY_MM * 1.2;
const baselineAt = (top, index) => top + BODY_MM * 0.85 + index * LINE_STEP;
// The content height of n lines: a single line is exactly as tall as the table's own one-line cells
const linesHeight = (count) => BODY_MM * 1.15 + Math.max(0, count - 1) * LINE_STEP;

const partWidth = (doc, part, sizePt) => {
  if (needsImage(part.text)) return renderTextImage(part.text, sizePt, part.bold).width + (part.tag ? TAG_PAD * 2 : 0);
  doc.setFont('helvetica', part.bold ? 'bold' : 'normal');
  doc.setFontSize(sizePt);
  return doc.getTextWidth(part.text) + (part.tag ? TAG_PAD * 2 : 0);
};

// Lays the particulars out for a column width: a line of one part wraps, a line of several shrinks to fit.
// Gives back the lines to draw and their height.
const layoutRich = (doc, lines, width) => {
  const laid = [];
  lines.forEach((line) => {
    const parts = line.parts.filter((part) => part.text);
    if (parts.length === 0) return;
    let size = RICH_SIZES[line.size] || BODY_PT;
    if (parts.length === 1 && !needsImage(parts[0].text)) {
      doc.setFont('helvetica', parts[0].bold ? 'bold' : 'normal');
      doc.setFontSize(size);
      doc.splitTextToSize(parts[0].text, width).forEach((text) => laid.push({ size, parts: [{ ...parts[0], text }] }));
      return;
    }
    const total = (pt) => parts.reduce((sum, part) => sum + partWidth(doc, part, pt), 0) + RICH_GAP * (parts.length - 1);
    while (size > 5.5 && total(size) > width) size -= 0.3;
    laid.push({ size, parts });
  });
  return { lines: laid, height: linesHeight(laid.length) };
};

const drawRich = (doc, laid, x, top) => {
  laid.forEach((line, index) => {
    const baseline = baselineAt(top, index);
    let cx = x;
    line.parts.forEach((part) => {
      const tone = TONES[part.tone] || TONES.ink;
      const width = partWidth(doc, part, line.size);
      if (part.tag) {
        doc.setFillColor(...tone.fill);
        doc.roundedRect(cx, baseline - line.size * PT_MM * 0.82, width, line.size * PT_MM * 1.08, 0.8, 0.8, 'F');
      }
      doc.setFont('helvetica', part.bold ? 'bold' : 'normal');
      doc.setFontSize(line.size);
      doc.setTextColor(...tone.text);
      drawLine(doc, part.text, cx + (part.tag ? TAG_PAD : 0), baseline, line.size, part.bold, { color: rgbCss(tone.text) });
      cx += width + RICH_GAP;
    });
  });
};

const numberLike = (column) => column.type === 'number' || column.align === 'right';

// The crusher's name and details on the left, the title and period on the right, in one slim band
const drawLetterhead = (doc, { business, periodLabel, generatedOn, pageWidth }) => {
  const bandHeight = 20;
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, pageWidth, bandHeight, 'F');
  doc.setFillColor(14, 165, 233);
  doc.rect(0, bandHeight, pageWidth, 0.9, 'F');

  const rightWidth = 78;
  const leftWidth = pageWidth - MARGIN * 2 - rightWidth - 4;
  doc.setTextColor(255, 255, 255);
  fitText(doc, business.name || 'Party Statement', MARGIN, 8.6, 15, true, leftWidth, { color: '#ffffff' });
  doc.setTextColor(203, 213, 225);
  const contact = [business.gstin ? `GSTIN: ${business.gstin}` : '', business.mobile ? `Mob: ${business.mobile}` : ''].filter(Boolean).join('  |  ');
  [business.address, contact].filter(Boolean)
    .forEach((line, index) => fitText(doc, line, MARGIN, 13.2 + index * 3.7, 7.8, false, leftWidth, { color: '#cbd5e1' }));

  const right = pageWidth - MARGIN;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('STATEMENT OF ACCOUNT', right, 8.2, { align: 'right' });
  doc.setTextColor(186, 230, 253);
  fitText(doc, periodLabel, right, 13.2, 8.6, true, rightWidth, { align: 'right', color: '#bae6fd' });
  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7);
  doc.text(`Generated ${generatedOn}`, right, 16.9, { align: 'right' });
  return bandHeight + 0.9;
};

// Who the statement is for, on one strip: name on the left, contact on the right, the Dr / Cr key under it
const drawPartyStrip = (doc, { party, startY, pageWidth }) => {
  const width = pageWidth - MARGIN * 2;
  const height = 12.5;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.25);
  doc.roundedRect(MARGIN, startY, width, height, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(6.4);
  doc.setTextColor(...MUTED);
  doc.text('STATEMENT FOR', MARGIN + 3, startY + 4.2);
  doc.setTextColor(...INK);
  fitText(doc, party.name || '-', MARGIN + 3, startY + 9.4, 11, true, width * 0.48);

  const details = [
    [party.mobile ? `Mob: ${party.mobile}` : '', party.gstin ? `GSTIN: ${party.gstin}` : ''].filter(Boolean).join('  |  '),
    party.address || ''
  ].filter(Boolean);
  doc.setTextColor(...MUTED);
  details.forEach((line, index) => fitText(doc, line, pageWidth - MARGIN - 3, startY + 4.6 + index * 3.6, 7.6, false, width * 0.48, { align: 'right', color: rgbCss(MUTED) }));
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.4);
  doc.text('Dr = party has to pay you  |  Cr = you have to pay the party', pageWidth - MARGIN - 3, startY + 11.4, { align: 'right' });
  return startY + height;
};

// summary.opening is null when the statement leaves the opening balance out: then there is no opening tile
// and the closing balance is only the period's own balance.
const withoutOpening = (summary) => summary.opening === null || summary.opening === undefined;

const drawSummary = (doc, { summary, startY, pageWidth }) => {
  const gap = 2.5;
  const tiles = [
    ...(withoutOpening(summary) ? [] : [{ label: 'OPENING BALANCE', value: summary.opening, balance: true }]),
    { label: 'TOTAL DEBIT', value: summary.debit, note: 'Trips, rent and payments made' },
    { label: 'TOTAL CREDIT', value: summary.credit, note: 'Received, hire and purchases' },
    { label: withoutOpening(summary) ? 'BALANCE OF THIS PERIOD' : 'CLOSING BALANCE', value: summary.closing, balance: true, strong: true }
  ];
  const width = (pageWidth - MARGIN * 2 - gap * (tiles.length - 1)) / tiles.length;
  const height = 13.5;
  tiles.forEach((tile, index) => {
    const x = MARGIN + index * (width + gap);
    const meaning = tile.balance ? balanceMeaning(tile.value) : null;
    if (tile.strong) {
      doc.setFillColor(...(meaning.color === GREEN ? [220, 252, 231] : meaning.color === RED ? [254, 226, 226] : [241, 245, 249]));
      doc.setDrawColor(...meaning.color);
    } else {
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(...LINE);
    }
    doc.setLineWidth(0.25);
    doc.roundedRect(x, startY, width, height, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(...MUTED);
    doc.text(tile.label, x + 3, startY + 4);
    doc.setTextColor(...(meaning && tile.strong ? meaning.color : INK));
    const amount = `Rs ${money(Math.abs(tile.value))}${meaning?.suffix ? ` ${meaning.suffix}` : ''}`;
    fitText(doc, amount, x + 3, startY + 8.8, 10, true, width - 6);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(...(meaning ? meaning.color : MUTED));
    doc.text(meaning ? meaning.text : tile.note, x + 3, startY + 12);
  });
  return startY + height;
};

// In the PDF the date and the invoice number share the first column: the date on top, the number under it.
// A month heading and its total become one row.
const shapeForPdf = (columns, rows) => {
  const dateColumn = columns.find((column) => column.key === 'date');
  const voucherColumn = columns.find((column) => column.key === 'voucher');
  let pdfColumns = columns;
  if (dateColumn && voucherColumn) {
    pdfColumns = [
      {
        key: 'date',
        header: 'Date / Inv No',
        stacked: true,
        value: (row) => ({ date: toCellText(dateColumn, dateColumn.value(row)), sub: String(voucherColumn.value(row) || '') })
      },
      ...columns.filter((column) => column !== dateColumn && column !== voucherColumn)
    ];
  }

  const pdfRows = [];
  rows.forEach((row, index) => {
    if (row.kind === 'monthTotal' && rows[index - 1]?.kind === 'month') return;
    if (row.kind === 'month' && rows[index + 1]?.kind === 'monthTotal') {
      pdfRows.push({ ...rows[index + 1], heading: row.label });
      return;
    }
    pdfRows.push(row);
  });
  return { pdfColumns, pdfRows };
};

const cellValue = (column, row) => {
  const value = column.value(row);
  if (column.stacked) return value;
  return toCellText(column, value);
};

// How wide each column must be for its longest text, the particulars too (its longest line)
const measureColumns = (measure, { columns, rows, totals }) => {
  const fixed = {};
  let particularsNeed = 0;
  const textWidth = (text, size, bold) => {
    measure.setFont('helvetica', bold ? 'bold' : 'normal');
    measure.setFontSize(size);
    return measure.getTextWidth(String(text || ''));
  };
  columns.forEach((column) => {
    if (column.key === 'particulars') {
      rows.forEach((row) => {
        if (row.kind === 'month' || row.heading) return;
        const lines = column.rich?.(row);
        if (lines) {
          lines.forEach((line) => {
            const parts = line.parts.filter((part) => part.text);
            const size = RICH_SIZES[line.size] || BODY_PT;
            const width = parts.reduce((sum, part) => sum + partWidth(measure, part, size), 0) + RICH_GAP * Math.max(0, parts.length - 1);
            particularsNeed = Math.max(particularsNeed, width);
          });
        } else {
          particularsNeed = Math.max(particularsNeed, textWidth(cellValue(column, row), BODY_PT, true));
        }
      });
      particularsNeed += PAD_X * 2 + 0.6;
      return;
    }
    const headerWidth = Math.max(...String(column.header).split(' ').map((word) => textWidth(word, HEAD_PT, true)));
    let width = headerWidth;
    rows.forEach((row) => {
      if ((row.kind === 'month' || row.heading) && !numberLike(column)) return;
      // A column drawn line by line (vehicle on top, location under it) is as wide as its longest line
      if (column.rich) {
        (column.rich(row) || []).forEach((line) => line.parts.forEach((part) => {
          width = Math.max(width, textWidth(part.text, RICH_SIZES[line.size] || BODY_PT, part.bold));
        }));
        return;
      }
      const value = cellValue(column, row);
      if (column.stacked) width = Math.max(width, textWidth(value.date, BODY_PT, false), textWidth(value.sub, SMALL_PT, true));
      else width = Math.max(width, textWidth(value, BODY_PT, column.key === 'balance' || row.kind !== 'entry'));
    });
    if (totals && numberLike(column)) {
      const total = totals[column.key];
      width = Math.max(width, textWidth(typeof total === 'string' ? total : toCellText(column, total), FOOT_PT, true));
    }
    width += PAD_X * 2 + 0.6;
    // A long location wraps instead of widening its column
    if (column.maxPdfWidth) width = Math.min(width, column.maxPdfWidth);
    if (column.key === 'notes') width = Math.min(width, 52);
    fixed[column.key] = width;
  });
  return { fixed, particularsNeed };
};

// The final widths on the page. The particulars get what their longest line needs (or what is left, and
// wrap); any room past that is shared equally by all the columns, so the gaps between them stay even
// instead of one wide empty gap after the particulars.
const fitWidths = (columns, { fixed, particularsNeed }, usable) => {
  const fixedTotal = Object.values(fixed).reduce((sum, width) => sum + width, 0);
  const rest = usable - fixedTotal;
  const widths = { ...fixed };
  const hasParticulars = columns.some((column) => column.key === 'particulars');
  if (hasParticulars) widths.particulars = Math.min(Math.max(rest, 30), particularsNeed);
  const spare = usable - Object.values(widths).reduce((sum, width) => sum + width, 0);
  if (spare > 0) columns.forEach((column) => { widths[column.key] += spare / columns.length; });
  return widths;
};

const drawEntries = (doc, autoTable, { columns, rows, totals, widths, startY }) => {
  const usable = doc.internal.pageSize.getWidth() - MARGIN * 2;
  const widthOf = (column) => widths[column.key] ?? 30;
  const firstAmount = columns.findIndex(numberLike);
  const labelSpan = firstAmount > 0 ? firstAmount : 1;
  const balanceIndex = columns.findIndex((column) => column.key === 'balance');

  const foot = totals
    ? [[
      { content: String(totals.date || 'Total'), colSpan: labelSpan },
      ...columns.slice(labelSpan).map((column) => {
        const value = totals[column.key];
        return typeof value === 'string' ? value : toCellText(column, value);
      })
    ]]
    : undefined;

  const body = rows.map((row) => {
    // A month heading with its total carries the month's amounts; one without spans the whole row
    if (row.kind === 'month') return [{ content: String(row.label).toUpperCase(), colSpan: columns.length }];
    if (row.heading) {
      const label = `${String(row.heading).toUpperCase()}   ·   ${row.count} entr${row.count === 1 ? 'y' : 'ies'}, balance at month end`;
      return [{ content: label, colSpan: labelSpan }, ...columns.slice(labelSpan).map((column) => toCellText(column, column.value(row)))];
    }
    return columns.map((column) => {
      const value = cellValue(column, row);
      return column.stacked ? value.date : value;
    });
  });

  autoTable(doc, {
    head: [columns.map((column) => column.header)],
    body,
    foot,
    showHead: 'everyPage',
    showFoot: 'lastPage',
    // A row (date with its invoice number) never splits across pages
    rowPageBreak: 'avoid',
    startY,
    margin: { top: 13, right: MARGIN, bottom: 15, left: MARGIN },
    theme: 'plain',
    tableWidth: usable,
    columnStyles: Object.fromEntries(columns.map((column, index) => [index, {
      cellWidth: widthOf(column),
      ...(numberLike(column) ? { halign: 'right' } : {})
    }])),
    styles: { font: 'helvetica', fontSize: BODY_PT, cellPadding: { top: PAD_Y, bottom: PAD_Y, left: PAD_X, right: PAD_X }, textColor: INK, lineColor: LINE, lineWidth: { bottom: 0.12 }, overflow: 'linebreak', valign: 'top' },
    headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold', fontSize: HEAD_PT, lineWidth: 0, valign: 'middle' },
    footStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold', fontSize: FOOT_PT, lineWidth: 0, valign: 'middle' },
    didParseCell: ({ cell, column, row, section }) => {
      if (section !== 'body') {
        if (numberLike(columns[column.index] || {}) || (section === 'foot' && column.index > 0)) cell.styles.halign = 'right';
        return;
      }
      const source = rows[row.index];
      if (source?.kind === 'month' || source?.heading) {
        cell.styles.fillColor = MONTH_FILL;
        cell.styles.textColor = [3, 105, 161];
        cell.styles.fontStyle = 'bold';
        cell.styles.valign = 'middle';
        if (column.index === 0) cell.styles.halign = 'left';
      } else if (source?.kind === 'monthTotal') {
        cell.styles.fillColor = MONTH_TOTAL_FILL;
        cell.styles.fontStyle = 'bold';
      } else if (source?.kind === 'opening') {
        cell.styles.fillColor = OPENING_FILL;
        cell.styles.fontStyle = 'bold';
      } else if (row.index % 2 === 1) {
        cell.styles.fillColor = ZEBRA;
      }
      if (column.index === balanceIndex && source?.kind === 'entry') {
        cell.styles.fontStyle = 'bold';
        const text = cell.text.join(' ');
        if (/Dr$/.test(text)) cell.styles.textColor = GREEN;
        else if (/Cr$/.test(text)) cell.styles.textColor = RED;
      }
      // A sale's particulars, line by line; drawn in didDrawCell
      const rich = columns[column.index]?.rich?.(source);
      if (rich) {
        const laid = layoutRich(doc, rich, widthOf(columns[column.index]) - cell.padding('horizontal'));
        cell.rich = laid.lines;
        // Exactly as tall as its lines
        cell.text = [' '];
        cell.styles.minCellHeight = laid.height + cell.padding('vertical');
        return;
      }
      // Date on top, the invoice number in small grey under it; both drawn in didDrawCell
      if (columns[column.index]?.stacked && source?.kind !== 'month' && !source?.heading) {
        const value = cellValue(columns[column.index], source);
        cell.stacked = value;
        cell.text = [' '];
        cell.styles.minCellHeight = linesHeight(value.sub ? 2 : 1) + cell.padding('vertical');
        return;
      }
      const text = cell.text.join(' ');
      if (needsImage(text)) {
        const width = widthOf(columns[column.index] || {});
        cell.imageLines = wrapImageText(text, cell.styles.fontSize, cell.styles.fontStyle === 'bold', width - cell.padding('horizontal'));
        cell.text = cell.imageLines.length > 1 ? Array(Math.ceil(cell.imageLines.length * 1.3)).fill(' ') : [' '];
      }
    },
    didDrawCell: ({ cell }) => {
      if (cell.rich) {
        drawRich(doc, cell.rich, cell.x + cell.padding('left'), cell.y + cell.padding('top'));
        return;
      }
      if (cell.stacked) {
        const x = cell.x + cell.padding('left');
        const top = cell.y + cell.padding('top');
        doc.setFont('helvetica', cell.styles.fontStyle === 'bold' ? 'bold' : 'normal');
        doc.setFontSize(BODY_PT);
        doc.setTextColor(...INK);
        doc.text(cell.stacked.date, x, baselineAt(top, 0));
        if (cell.stacked.sub) {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(SMALL_PT);
          doc.setTextColor(...MUTED);
          fitText(doc, cell.stacked.sub, x, baselineAt(top, 1), SMALL_PT, true, cell.width - cell.padding('horizontal'), { color: rgbCss(MUTED) });
        }
        return;
      }
      if (!cell.imageLines) return;
      const lineHeight = (cell.height - cell.padding('vertical')) / cell.imageLines.length;
      cell.imageLines.forEach((line, index) => {
        const image = renderTextImage(line, cell.styles.fontSize, cell.styles.fontStyle === 'bold');
        const scale = Math.min(1, (cell.width - cell.padding('horizontal')) / image.width);
        const width = image.width * scale;
        const height = image.height * scale;
        const x = cell.styles.halign === 'right' ? cell.x + cell.width - cell.padding('right') - width : cell.x + cell.padding('left');
        doc.addImage(image.dataUrl, 'PNG', x, cell.y + cell.padding('top') + lineHeight * index + (lineHeight - height) / 2, width, height);
      });
    }
  });
  return doc.lastAutoTable.finalY;
};

// The party's trips in the period, one row a vehicle: trips, km, tons, cft and amount.
// analytics is [{ material (the vehicle), trips, km, tons, cft, amount }]; a KM, Ton or Cft column is left out when no row has any.
const qty = (value) => (value ? Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '-');

const drawAnalytics = (doc, autoTable, { analytics, startY }) => {
  const hasKm = analytics.some((item) => item.km > 0);
  const hasTons = analytics.some((item) => item.tons > 0);
  const hasCft = analytics.some((item) => item.cft > 0);
  const total = (key) => analytics.reduce((sum, item) => sum + Number(item[key] || 0), 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...BRAND);
  doc.text('TRIPS BY VEHICLE IN THIS PERIOD', MARGIN, startY + 3);

  const head = [['Vehicle', 'Trips', ...(hasKm ? ['KM'] : []), ...(hasTons ? ['Quantity (Ton)'] : []), ...(hasCft ? ['Quantity (Cft)'] : []), 'Amount (Rs)']];
  const body = analytics.map((item) => [
    item.material,
    String(item.trips),
    ...(hasKm ? [qty(item.km)] : []),
    ...(hasTons ? [qty(item.tons)] : []),
    ...(hasCft ? [qty(item.cft)] : []),
    money(item.amount)
  ]);
  const foot = analytics.length > 1
    ? [['Total', String(total('trips')), ...(hasKm ? [qty(total('km'))] : []), ...(hasTons ? [qty(total('tons'))] : []), ...(hasCft ? [qty(total('cft'))] : []), money(total('amount'))]]
    : undefined;
  const last = head[0].length - 1;

  autoTable(doc, {
    startY: startY + 4.5,
    head,
    body,
    foot,
    showFoot: 'lastPage',
    margin: { left: MARGIN, right: MARGIN },
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: BODY_PT, textColor: INK, cellPadding: { top: 1.3, bottom: 1.3, left: 2, right: 2 }, lineColor: LINE, lineWidth: 0.2 },
    headStyles: { fillColor: BRAND, textColor: 255, fontStyle: 'bold', fontSize: HEAD_PT },
    footStyles: { fillColor: MONTH_TOTAL_FILL, textColor: INK, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: ZEBRA },
    columnStyles: { 0: { fontStyle: 'bold' } },
    didParseCell: (data) => {
      if (data.column.index > 0) data.cell.styles.halign = 'right';
      if (data.section === 'body' && data.column.index === last) data.cell.styles.fontStyle = 'bold';
    }
  });
  return doc.lastAutoTable.finalY;
};

const drawClosing = (doc, tableEnd, { summary, pageWidth, pageHeight }) => {
  let y = tableEnd + 4;
  const height = 13;
  if (y + height > pageHeight - 15) {
    doc.addPage();
    y = 14;
  }
  const meaning = balanceMeaning(summary.closing);
  const width = pageWidth - MARGIN * 2;
  doc.setDrawColor(...meaning.color);
  doc.setLineWidth(0.35);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(MARGIN, y, width, height, 1.5, 1.5, 'FD');
  doc.setFillColor(...meaning.color);
  doc.rect(MARGIN, y + 0.2, 1.4, height - 0.4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...meaning.color);
  const label = withoutOpening(summary) ? 'Balance of this period' : 'Closing Balance';
  const amount = `${label}: Rs ${money(Math.abs(summary.closing))}${meaning.suffix ? ` ${meaning.suffix}` : ''}`;
  doc.text(amount, MARGIN + 5, y + 5.6);
  doc.setFontSize(8.5);
  doc.text(meaning.text, pageWidth - MARGIN - 4, y + 5.6, { align: 'right' });
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.6);
  doc.setTextColor(...INK);
  doc.text(rupeesInWords(summary.closing), MARGIN + 5, y + 10.2);
  return y + height;
};

const drawPageFooters = (doc, { business, party, pageWidth, pageHeight }) => {
  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.25);
    doc.line(MARGIN, pageHeight - 10, pageWidth - MARGIN, pageHeight - 10);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text('Computer generated statement, no signature needed.', MARGIN, pageHeight - 6);
    doc.text(`Page ${page} of ${pageCount}`, pageWidth - MARGIN, pageHeight - 6, { align: 'right' });
    // From the second page a slim heading says whose statement it is
    if (page > 1) {
      const title = [business.name, party.name].filter(Boolean).join('  ·  ');
      doc.setTextColor(...BRAND);
      fitText(doc, `${title}  ·  Statement`, MARGIN, 9, 7.6, true, pageWidth - MARGIN * 2, { color: rgbCss(BRAND) });
    }
  }
};

/**
 * Build a party statement and give back the jsPDF document, to save, open or share.
 * Rows come oldest first: the opening balance on top and the latest entry at the bottom. columns, rows and
 * totals are the ones the Excel export takes; rows carry a kind ('opening', 'month', 'entry', 'monthTotal').
 * summary is { opening, debit, credit, closing }; opening null leaves the opening balance out. analytics, when given,
 * is the party's trips by vehicle ([{ material, trips, km, tons, cft, amount }]), shown at the end after the closing balance. Columns are as wide as their text, and the page turns
 * landscape by itself when they leave the particulars too little room on a portrait page.
 */
export const createStatementPdf = async ({ business = {}, party = {}, periodLabel, columns, rows, totals, summary, analytics = null }) => {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const { pdfColumns, pdfRows } = shapeForPdf(columns.filter((column) => column.pdf !== false), rows);

  const measure = new jsPDF({ unit: 'mm', format: 'a4' });
  const measured = measureColumns(measure, { columns: pdfColumns, rows: pdfRows, totals });
  const needed = Object.values(measured.fixed).reduce((sum, width) => sum + width, 0) + Math.min(measured.particularsNeed, MIN_PARTICULARS);
  const orientation = needed > measure.internal.pageSize.getWidth() - MARGIN * 2 ? 'landscape' : 'portrait';

  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const generatedOn = new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  let y = drawLetterhead(doc, { business, periodLabel, generatedOn, pageWidth });
  y = drawPartyStrip(doc, { party, startY: y + 3.5, pageWidth });
  y = drawSummary(doc, { summary, startY: y + 2.5, pageWidth });
  const widths = fitWidths(pdfColumns, measured, pageWidth - MARGIN * 2);
  const tableEnd = drawEntries(doc, autoTable, { columns: pdfColumns, rows: pdfRows, totals, widths, startY: y + 3.5 });
  const closingEnd = drawClosing(doc, tableEnd, { summary, pageWidth, pageHeight });
  // The trips by vehicle come last, after the whole ledger and the closing balance
  if (Array.isArray(analytics)) {
    let start = closingEnd + 5;
    // The heading and at least a couple of rows together, or all of it on a new page
    if (start + 22 > pageHeight - 15) {
      doc.addPage();
      start = 14;
    }
    if (analytics.length > 0) drawAnalytics(doc, autoTable, { analytics, startY: start });
    else {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.6);
      doc.setTextColor(...MUTED);
      doc.text('No trips in this period.', MARGIN, start + 3);
    }
  }
  drawPageFooters(doc, { business, party, pageWidth, pageHeight });
  return doc;
};
