import {
  TAX_CATEGORIES,
  normalizeTaxCategory,
  type CategorySummary,
  type MileageLogEntry,
  type MonthlySummary,
  type Receipt,
  type UserProfile,
} from '../types/receipt';
import { getCategoryTaxLine, getCountryTaxConfig, normalizeCountryCode } from './countryTaxRules';
import { reportingCategory } from './taxRules';

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export interface ExportPeriodOptions {
  month?: number | null;
  country?: string;
}

export function isValidExportMonth(month?: number | null): month is number {
  return typeof month === 'number' && Number.isInteger(month) && month >= 1 && month <= 12;
}

export function formatExportPeriodSlug(year: number, month?: number | null): string {
  return isValidExportMonth(month) ? `${year}-${String(month).padStart(2, '0')}` : String(year);
}

export function formatExportPeriodLabel(year: number, month?: number | null): string {
  return isValidExportMonth(month) ? `${MONTH_NAMES[month - 1]} ${year}` : `${year} (Full year)`;
}

export function filterReceiptsByPeriod(receipts: Receipt[], month?: number | null): Receipt[] {
  if (!isValidExportMonth(month)) return receipts;
  return receipts.filter((r) => r.month === month);
}

export function filterMileageByPeriod(logs: MileageLogEntry[], month?: number | null): MileageLogEntry[] {
  if (!isValidExportMonth(month)) return logs;
  return logs.filter((m) => m.month === month);
}

export function formatCurrency(amount: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `$${amount.toFixed(2)}`;
  }
}

export function getReceiptHomeGross(r: Receipt): number {
  if (typeof r.convertedAmount === 'number' && Number.isFinite(r.convertedAmount)) {
    return r.convertedAmount;
  }
  return r.amount;
}

/**
 * Fix #2 & #7:
 * Never export sample receipts (`isSample === true`) and never include unconfirmed
 * (`needs_review`) receipts in export totals.
 */
export function getNonSampleReceipts(receipts: Receipt[]): Receipt[] {
  return receipts.filter((r) => !r.isSample);
}

export function getExportableVerifiedReceipts(receipts: Receipt[]): Receipt[] {
  return receipts.filter((r) => !r.isSample && r.status === 'verified');
}

export function getNonSampleMileageLogs(logs: MileageLogEntry[]): MileageLogEntry[] {
  return logs.filter((l) => !l.isSample);
}

export function computeMonthlySummaries(
  receipts: Receipt[],
  taxRatePercent: number,
  options: {
    mileageLogs?: MileageLogEntry[];
    excludeUnconfirmed?: boolean;
    excludeSamples?: boolean;
  } = {}
): MonthlySummary[] {
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;
  const { mileageLogs = [], excludeUnconfirmed = false, excludeSamples = false } = options;

  const months: MonthlySummary[] = MONTH_NAMES.map((label, idx) => ({
    month: idx + 1,
    label,
    shortLabel: SHORT_MONTH_NAMES[idx],
    receiptCount: 0,
    grossAmount: 0,
    deductibleAmount: 0,
    nonDeductibleAmount: 0,
    taxPaid: 0,
    estimatedSavings: 0,
  }));

  for (const r of receipts) {
    if (excludeSamples && r.isSample) continue;
    if (excludeUnconfirmed && r.status === 'needs_review') continue;

    const idx = Math.max(0, Math.min(11, (r.month || 1) - 1));
    const m = months[idx];
    const homeGross = getReceiptHomeGross(r);
    const ded = r.status === 'needs_review' && excludeUnconfirmed ? 0 : r.deductibleAmount;

    m.receiptCount += 1;
    m.grossAmount += homeGross;
    m.deductibleAmount += ded;
    m.nonDeductibleAmount += Math.max(0, homeGross - ded);
    m.taxPaid += r.taxAmount || 0;
  }

  for (const log of mileageLogs) {
    if (excludeSamples && log.isSample) continue;
    const idx = Math.max(0, Math.min(11, (log.month || 1) - 1));
    const m = months[idx];
    m.grossAmount += log.deductibleAmount;
    m.deductibleAmount += log.deductibleAmount;
  }

  for (const m of months) {
    m.grossAmount = Math.round(m.grossAmount * 100) / 100;
    m.deductibleAmount = Math.round(m.deductibleAmount * 100) / 100;
    m.nonDeductibleAmount = Math.round(m.nonDeductibleAmount * 100) / 100;
    m.taxPaid = Math.round(m.taxPaid * 100) / 100;
    m.estimatedSavings = Math.round(m.deductibleAmount * rate * 100) / 100;
  }

  return months;
}

export function computeCategorySummaries(
  receipts: Receipt[],
  taxRatePercent: number,
  options: {
    mileageLogs?: MileageLogEntry[];
    excludeUnconfirmed?: boolean;
    excludeSamples?: boolean;
    country?: string;
  } = {}
): CategorySummary[] {
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;
  const { mileageLogs = [], excludeUnconfirmed = false, excludeSamples = false, country } = options;
  const map = new Map<string, CategorySummary>();

  for (const cat of TAX_CATEGORIES) {
    const line = getCategoryTaxLine(cat, country);
    map.set(cat, {
      category: cat,
      taxLineCode: line.code,
      taxLineNumber: line.num,
      receiptCount: 0,
      grossAmount: 0,
      deductibleAmount: 0,
      estimatedSavings: 0,
      shareOfDeductible: 0,
    });
  }

  let totalDeductible = 0;

  for (const r of receipts) {
    if (excludeSamples && r.isSample) continue;
    if (excludeUnconfirmed && r.status !== 'verified') continue;

    const normalized = reportingCategory({ ...r, category: normalizeTaxCategory(r.category) });
    const entry = map.get(normalized) ?? map.get('Other Business Expense')!;
    const homeGross = getReceiptHomeGross(r);
    entry.receiptCount += 1;
    entry.grossAmount += homeGross;
    entry.deductibleAmount += r.deductibleAmount;
    totalDeductible += r.deductibleAmount;
  }

  for (const log of mileageLogs) {
    if (excludeSamples && log.isSample) continue;
    const entry = map.get('Vehicle & Mileage')!;
    entry.receiptCount += 1;
    entry.grossAmount += log.deductibleAmount;
    entry.deductibleAmount += log.deductibleAmount;
    totalDeductible += log.deductibleAmount;
  }

  const list = Array.from(map.values()).map((item) => ({
    ...item,
    grossAmount: Math.round(item.grossAmount * 100) / 100,
    deductibleAmount: Math.round(item.deductibleAmount * 100) / 100,
    estimatedSavings: Math.round(item.deductibleAmount * rate * 100) / 100,
    shareOfDeductible:
      totalDeductible > 0 ? Math.round((item.deductibleAmount / totalDeductible) * 1000) / 10 : 0,
  }));

  return list.sort((a, b) => b.deductibleAmount - a.deductibleAmount);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function triggerFileDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportDetailedReceiptsCsv(
  receipts: Receipt[],
  year: number,
  taxRatePercent: number,
  options: ExportPeriodOptions = {}
) {
  // Fix #2 & #7: exclude samples AND unconfirmed receipts from exported ledger totals
  const scoped = filterReceiptsByPeriod(receipts, options.month);
  const exportable = getExportableVerifiedReceipts(scoped);
  const countryCfg = getCountryTaxConfig(options.country);
  const slug = formatExportPeriodSlug(year, options.month);
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;

  const headers = [
    'Date',
    'Month',
    'Vendor',
    'Category',
    `${countryCfg.formShortName} Line`,
    'Status',
    'Payment Method',
    'Receipt Number',
    'Original Currency',
    'Original Amount',
    'FX Rate',
    'Home Currency',
    'Home Gross Amount',
    'Sales Tax',
    'Tip Amount',
    'Business Use %',
    'Deductible %',
    'Deductible Amount',
    'Est. Tax Savings',
    'Business Purpose',
    'Meal Attendees',
    `Contractor Payee (${countryCfg.contractorFormName})`,
    'Equipment Treatment',
    'In-Service Date',
    'Cloud Receipt URL',
    'Line Items',
    'Notes',
  ];

  const rows = exportable.map((r) => {
    const normalized = normalizeTaxCategory(r.category);
    const lineCode = getCategoryTaxLine(
      reportingCategory({ ...r, category: normalized }),
      options.country,
      r.equipmentTreatment
    ).code;
    const homeGross = getReceiptHomeGross(r);
    const estSavings = Math.round(r.deductibleAmount * rate * 100) / 100;
    return [
      r.date,
      MONTH_NAMES[(r.month || 1) - 1] ?? '',
      r.vendor,
      normalized,
      lineCode,
      r.status,
      r.paymentMethod,
      r.receiptNumber,
      r.currency || countryCfg.defaultCurrency,
      r.amount.toFixed(2),
      (r.exchangeRate ?? 1).toFixed(4),
      r.homeCurrency || countryCfg.defaultCurrency,
      homeGross.toFixed(2),
      (r.taxAmount || 0).toFixed(2),
      (r.tipAmount || 0).toFixed(2),
      `${r.businessUsePercent ?? 100}%`,
      `${r.deductiblePercent}%`,
      r.deductibleAmount.toFixed(2),
      estSavings.toFixed(2),
      r.businessPurpose || '',
      r.mealAttendees || '',
      r.contractorName || '',
      r.equipmentTreatment && r.equipmentTreatment !== 'none' ? r.equipmentTreatment : '',
      r.inServiceDate || '',
      r.cloudImageUrl || '',
      r.lineItemsSummary,
      r.notes,
    ].map(escapeCsvCell);
  });

  const grossSum = exportable.reduce((s, r) => s + getReceiptHomeGross(r), 0);
  const taxSum = exportable.reduce((s, r) => s + (r.taxAmount || 0), 0);
  const tipSum = exportable.reduce((s, r) => s + (r.tipAmount || 0), 0);
  const dedSum = exportable.reduce((s, r) => s + r.deductibleAmount, 0);
  const savSum = Math.round(dedSum * rate * 100) / 100;

  rows.push(
    [
      `TOTAL (${formatExportPeriodLabel(year, options.month).toUpperCase()} · VERIFIED ONLY)`,
      '',
      `${exportable.length} confirmed receipts`,
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      grossSum.toFixed(2),
      taxSum.toFixed(2),
      tipSum.toFixed(2),
      '',
      '',
      dedSum.toFixed(2),
      savSum.toFixed(2),
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      'Estimated savings only; not tax advice.',
    ].map(escapeCsvCell)
  );

  const csv = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerFileDownload(`KepThat_${slug}_Receipts_Ledger.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportCategorySummaryCsv(
  receipts: Receipt[],
  mileageLogs: MileageLogEntry[],
  taxRatePercent: number,
  year: number,
  options: ExportPeriodOptions = {}
) {
  const scopedReceipts = filterReceiptsByPeriod(receipts, options.month);
  const scopedMileage = filterMileageByPeriod(mileageLogs, options.month);
  const countryCfg = getCountryTaxConfig(options.country);
  const slug = formatExportPeriodSlug(year, options.month);

  const categories = computeCategorySummaries(scopedReceipts, taxRatePercent, {
    mileageLogs: scopedMileage,
    excludeUnconfirmed: true,
    excludeSamples: true,
    country: options.country,
  });

  const headers = [
    'Period',
    'Category',
    `${countryCfg.formShortName} Line`,
    'Line Number',
    'Confirmed Entries',
    'Gross Amount (Home Currency)',
    'Deductible Amount',
    'Share of Deductions %',
    'Estimated Tax Savings',
  ];

  const periodLabel = formatExportPeriodLabel(year, options.month);
  const active = categories.filter((c) => c.receiptCount > 0);
  const rows = active.map((c) =>
    [
      periodLabel,
      c.category,
      c.taxLineCode,
      c.taxLineNumber,
      c.receiptCount,
      c.grossAmount.toFixed(2),
      c.deductibleAmount.toFixed(2),
      `${c.shareOfDeductible.toFixed(1)}%`,
      c.estimatedSavings.toFixed(2),
    ].map(escapeCsvCell)
  );

  const csv = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerFileDownload(`KepThat_${slug}_Tax_Summary.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportMonthlySummaryCsv(
  receipts: Receipt[],
  mileageLogs: MileageLogEntry[],
  taxRatePercent: number,
  year: number,
  options: Pick<ExportPeriodOptions, 'month'> = {}
) {
  const monthly = computeMonthlySummaries(receipts, taxRatePercent, {
    mileageLogs,
    excludeUnconfirmed: true,
    excludeSamples: true,
  });
  const rowsToExport = isValidExportMonth(options.month)
    ? monthly.filter((m) => m.month === options.month)
    : monthly;
  const slug = formatExportPeriodSlug(year, options.month);

  const headers = [
    'Month',
    'Confirmed Receipt Count',
    'Gross Spend',
    'Deductible Amount (incl. Mileage)',
    'Non-Deductible Amount',
    'Sales Tax Paid',
    'Estimated Tax Savings',
  ];

  const rows = rowsToExport.map((m) =>
    [
      m.label,
      m.receiptCount,
      m.grossAmount.toFixed(2),
      m.deductibleAmount.toFixed(2),
      m.nonDeductibleAmount.toFixed(2),
      m.taxPaid.toFixed(2),
      m.estimatedSavings.toFixed(2),
    ].map(escapeCsvCell)
  );

  const csv = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerFileDownload(`KepThat_${slug}_Monthly_Summary.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportJsonBackup(
  receipts: Receipt[],
  mileageLogs: MileageLogEntry[],
  profile: UserProfile | null,
  year: number,
  options: Pick<ExportPeriodOptions, 'month'> = {}
) {
  const scopedReceipts = filterReceiptsByPeriod(receipts, options.month);
  const scopedMileage = filterMileageByPeriod(mileageLogs, options.month);
  const exportable = getExportableVerifiedReceipts(scopedReceipts);
  const nonSampleMileage = getNonSampleMileageLogs(scopedMileage);
  const country = normalizeCountryCode(profile?.country);
  const countryCfg = getCountryTaxConfig(country);
  const slug = formatExportPeriodSlug(year, options.month);

  const payload = {
    exportedAt: new Date().toISOString(),
    taxYear: year,
    exportScope: isValidExportMonth(options.month) ? 'monthly' : 'yearly',
    month: isValidExportMonth(options.month) ? options.month : null,
    periodLabel: formatExportPeriodLabel(year, options.month),
    country,
    taxFormName: countryCfg.formName,
    businessName: profile?.businessName || profile?.displayName || '',
    defaultTaxRatePercent: profile?.defaultTaxRate ?? countryCfg.defaultTaxRate,
    currency: profile?.currency ?? countryCfg.defaultCurrency,
    vehicleDeductionMethod: profile?.vehicleDeductionMethod ?? 'unset',
    disclaimer:
      'KepThat estimates potential tax deductions and savings for recordkeeping purposes only and does not provide tax, legal, or accounting advice.',
    confirmedReceiptCount: exportable.length,
    excludedUnconfirmedCount: scopedReceipts.filter((r) => !r.isSample && r.status === 'needs_review').length,
    excludedSampleCount: scopedReceipts.filter((r) => r.isSample).length,
    receipts: exportable.map((r) => {
      const normalized = normalizeTaxCategory(r.category);
      const taxLine = getCategoryTaxLine(
        reportingCategory({ ...r, category: normalized }),
        country,
        r.equipmentTreatment
      ).code;
      return {
        id: r.id,
        date: r.date,
        vendor: r.vendor,
        category: normalized,
        taxLine,
        scheduleCLine: taxLine,
        amount: r.amount,
        currency: r.currency,
        exchangeRate: r.exchangeRate ?? 1,
        homeCurrency: r.homeCurrency || countryCfg.defaultCurrency,
        convertedAmount: getReceiptHomeGross(r),
        taxAmount: r.taxAmount,
        tipAmount: r.tipAmount ?? 0,
        businessUsePercent: r.businessUsePercent ?? 100,
        deductiblePercent: r.deductiblePercent,
        deductibleAmount: r.deductibleAmount,
        status: r.status,
        paymentMethod: r.paymentMethod,
        receiptNumber: r.receiptNumber,
        businessPurpose: r.businessPurpose || '',
        mealAttendees: r.mealAttendees || '',
        contractorName: r.contractorName || '',
        equipmentTreatment: r.equipmentTreatment || 'none',
        inServiceDate: r.inServiceDate || '',
        cloudImageUrl: r.cloudImageUrl || '',
        lineItemsSummary: r.lineItemsSummary,
        notes: r.notes,
        ocrConfidence: r.ocrConfidence,
      };
    }),
    mileageLogs: nonSampleMileage,
  };

  triggerFileDownload(
    `KepThat_${slug}_Cloud_Backup.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;'
  );
}

function escapeHtmlReport(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a standalone printable Monthly or Yearly Tax Report (.html) for any period.
 * Samples and unconfirmed ("needs_review") receipts are excluded from all report totals.
 */
export function exportPeriodSummaryReportHtml(
  receipts: Receipt[],
  mileageLogs: MileageLogEntry[],
  profile: UserProfile | null,
  year: number,
  options: ExportPeriodOptions = {}
) {
  const activeMonth = isValidExportMonth(options.month) ? options.month : null;
  const country = normalizeCountryCode(options.country ?? profile?.country);
  const countryCfg = getCountryTaxConfig(country);
  const currency = profile?.currency || countryCfg.defaultCurrency;
  const taxRate = profile?.defaultTaxRate ?? countryCfg.defaultTaxRate;
  const periodLabel = formatExportPeriodLabel(year, activeMonth);
  const slug = formatExportPeriodSlug(year, activeMonth);

  const scopedReceipts = filterReceiptsByPeriod(receipts, activeMonth);
  const scopedMileage = filterMileageByPeriod(mileageLogs, activeMonth);
  const exportable = getExportableVerifiedReceipts(scopedReceipts);
  const nonSampleMileage = getNonSampleMileageLogs(scopedMileage);

  const unconfirmedCount = scopedReceipts.filter((r) => !r.isSample && r.status === 'needs_review').length;
  const categoryLines = computeCategorySummaries(exportable, taxRate, {
    mileageLogs: nonSampleMileage,
    excludeUnconfirmed: true,
    excludeSamples: true,
    country,
  }).filter((l) => l.receiptCount > 0);

  const mileageDeductible = nonSampleMileage.reduce((s, m) => s + m.deductibleAmount, 0);
  const totalGross = exportable.reduce((s, r) => s + getReceiptHomeGross(r), 0) + mileageDeductible;
  const totalDeductible = exportable.reduce((s, r) => s + r.deductibleAmount, 0) + mileageDeductible;
  const totalTax = exportable.reduce((s, r) => s + (r.taxAmount || 0), 0);
  const totalSavings = Math.round(totalDeductible * (Math.max(0, Math.min(100, taxRate)) / 100) * 100) / 100;

  const lineRowsHtml = categoryLines
    .map(
      (l) => `<tr>
      <td><strong>${escapeHtmlReport(l.taxLineCode)}</strong></td>
      <td>${escapeHtmlReport(l.category)}</td>
      <td class="num">${l.receiptCount}</td>
      <td class="num">${escapeHtmlReport(formatCurrency(l.grossAmount, currency))}</td>
      <td class="num"><strong>${escapeHtmlReport(formatCurrency(l.deductibleAmount, currency))}</strong></td>
      <td class="num">${escapeHtmlReport(formatCurrency(l.estimatedSavings, currency))}</td>
    </tr>`
    )
    .join('');

  let detailSectionHtml = '';
  if (activeMonth === null) {
    const monthly = computeMonthlySummaries(receipts, taxRate, {
      mileageLogs,
      excludeUnconfirmed: true,
      excludeSamples: true,
    });
    const monthRows = monthly
      .map(
        (m) => `<tr>
        <td>${escapeHtmlReport(m.label)}</td>
        <td class="num">${m.receiptCount}</td>
        <td class="num">${escapeHtmlReport(formatCurrency(m.grossAmount, currency))}</td>
        <td class="num"><strong>${escapeHtmlReport(formatCurrency(m.deductibleAmount, currency))}</strong></td>
        <td class="num">${escapeHtmlReport(formatCurrency(m.nonDeductibleAmount, currency))}</td>
        <td class="num">${escapeHtmlReport(formatCurrency(m.estimatedSavings, currency))}</td>
      </tr>`
      )
      .join('');
    detailSectionHtml = `
      <h2>Month-by-Month Rollup (${year})</h2>
      <table>
        <thead><tr><th>Month</th><th class="num">Confirmed</th><th class="num">Gross</th><th class="num">Deductible</th><th class="num">Non-Deductible</th><th class="num">Est. Savings</th></tr></thead>
        <tbody>${monthRows}</tbody>
      </table>`;
  } else {
    const receiptRows = exportable
      .map((r) => {
        const cat = normalizeTaxCategory(r.category);
        const line = getCategoryTaxLine(reportingCategory({ ...r, category: cat }), country, r.equipmentTreatment).code;
        return `<tr>
          <td>${escapeHtmlReport(r.date)}</td>
          <td>${escapeHtmlReport(r.vendor)}</td>
          <td>${escapeHtmlReport(cat)} <span class="muted">(${escapeHtmlReport(line)})</span></td>
          <td>${escapeHtmlReport(r.businessPurpose || '—')}</td>
          <td class="num">${escapeHtmlReport(formatCurrency(getReceiptHomeGross(r), currency))}</td>
          <td class="num"><strong>${escapeHtmlReport(formatCurrency(r.deductibleAmount, currency))}</strong></td>
        </tr>`;
      })
      .join('');
    detailSectionHtml = `
      <h2>Confirmed Receipts (${escapeHtmlReport(periodLabel)})</h2>
      <table>
        <thead><tr><th>Date</th><th>Vendor</th><th>Category</th><th>Business Purpose</th><th class="num">Gross</th><th class="num">Deductible</th></tr></thead>
        <tbody>${receiptRows || '<tr><td colspan="6" class="muted">No confirmed receipts for this month yet.</td></tr>'}</tbody>
      </table>`;
  }

  const distanceTotal = nonSampleMileage.reduce((s, m) => s + m.miles, 0);
  const mileageBlock =
    nonSampleMileage.length > 0
      ? `<p class="muted">Business distance logged: <strong>${distanceTotal.toFixed(1)} ${countryCfg.distanceUnit}</strong> (${nonSampleMileage.length} trip(s)) &rarr; <strong>${escapeHtmlReport(formatCurrency(mileageDeductible, currency))}</strong>.</p>`
      : '';

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>KepThat ${escapeHtmlReport(periodLabel)} Tax Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #141830; max-width: 920px; margin: 32px auto; padding: 0 20px; line-height: 1.5; }
    .head { border-bottom: 2px solid #141830; padding-bottom: 14px; display: flex; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 22px; }
    h2 { margin-top: 26px; font-size: 16px; }
    .muted { color: #646a8c; font-size: 12px; }
    .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; margin: 18px 0; }
    .kpi { border: 1px solid #dce0ec; border-radius: 10px; padding: 12px 14px; background: #f7f8fc; }
    .kpi-label { font-size: 11px; color: #5d6384; font-weight: 600; }
    .kpi-val { font-size: 20px; font-weight: 700; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .sage { color: #047857; }
    table { width: 100%; border-collapse: collapse; margin: 10px 0 22px; font-size: 13px; }
    th, td { border-bottom: 1px solid #dce0ec; padding: 8px 10px; text-align: left; }
    th { background: #eef0f7; font-size: 11px; color: #464b6b; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .disclaimer { margin-top: 26px; padding: 12px 14px; background: #f7f8fc; border: 1px solid #dce0ec; border-radius: 8px; font-size: 12px; color: #464b6b; }
  </style>
</head>
<body>
  <div class="head">
    <div>
      <h1>KepThat ${activeMonth ? 'Monthly' : 'Yearly'} Tax Report &mdash; ${escapeHtmlReport(periodLabel)}</h1>
      <div class="muted">${escapeHtmlReport(profile?.businessName || profile?.displayName || 'Business Owner')} &middot; ${escapeHtmlReport(countryCfg.name)} (${escapeHtmlReport(countryCfg.formName)})</div>
    </div>
    <div class="muted">Generated ${new Date().toISOString().slice(0, 10)} &middot; Currency ${escapeHtmlReport(currency)}</div>
  </div>
  <div class="kpis">
    <div class="kpi"><div class="kpi-label">Confirmed Gross</div><div class="kpi-val">${escapeHtmlReport(formatCurrency(totalGross, currency))}</div></div>
    <div class="kpi"><div class="kpi-label">Confirmed Deductible</div><div class="kpi-val sage">${escapeHtmlReport(formatCurrency(totalDeductible, currency))}</div></div>
    <div class="kpi"><div class="kpi-label">Sales Tax / VAT</div><div class="kpi-val">${escapeHtmlReport(formatCurrency(totalTax, currency))}</div></div>
    <div class="kpi"><div class="kpi-label">Est. Savings (${taxRate}%)</div><div class="kpi-val sage">${escapeHtmlReport(formatCurrency(totalSavings, currency))}</div></div>
  </div>
  ${unconfirmedCount > 0 ? `<p class="muted">Note: ${unconfirmedCount} unconfirmed receipt(s) marked Needs Review are excluded from totals.</p>` : ''}
  ${mileageBlock}
  <h2>${escapeHtmlReport(countryCfg.formShortName)} Totals by Line</h2>
  <table>
    <thead><tr><th>Tax Line</th><th>Category</th><th class="num">Entries</th><th class="num">Gross</th><th class="num">Deductible</th><th class="num">Est. Savings</th></tr></thead>
    <tbody>${lineRowsHtml || '<tr><td colspan="6" class="muted">No confirmed entries for this period yet.</td></tr>'}</tbody>
  </table>
  ${detailSectionHtml}
  <div class="disclaimer">KepThat estimates potential tax deductions and savings for recordkeeping only and does not provide tax, legal, or accounting advice.</div>
</body>
</html>`;

  triggerFileDownload(
    `KepThat_${slug}_${activeMonth ? 'Monthly' : 'Yearly'}_Report.html`,
    html,
    'text/html;charset=utf-8;'
  );
}

