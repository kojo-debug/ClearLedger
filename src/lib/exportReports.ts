import {
  CATEGORY_META,
  TAX_CATEGORIES,
  normalizeTaxCategory,
  type CategorySummary,
  type MileageLogEntry,
  type MonthlySummary,
  type Receipt,
  type UserProfile,
} from '../types/receipt';
import { reportingCategory } from './taxRules';

const MONTH_NAMES = [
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
  } = {}
): CategorySummary[] {
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;
  const { mileageLogs = [], excludeUnconfirmed = false, excludeSamples = false } = options;
  const map = new Map<string, CategorySummary>();

  for (const cat of TAX_CATEGORIES) {
    map.set(cat, {
      category: cat,
      taxLineCode: CATEGORY_META[cat].taxLineCode,
      taxLineNumber: CATEGORY_META[cat].taxLineNumber,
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
  taxRatePercent: number
) {
  // Fix #2 & #7: exclude samples AND unconfirmed receipts from exported ledger totals
  const exportable = getExportableVerifiedReceipts(receipts);
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;

  const headers = [
    'Date',
    'Month',
    'Vendor',
    'Category',
    'Schedule C Line',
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
    'Contractor Payee (1099)',
    'Equipment Treatment',
    'In-Service Date',
    'Cloud Receipt URL',
    'Line Items',
    'Notes',
  ];

  const rows = exportable.map((r) => {
    const normalized = normalizeTaxCategory(r.category);
    const lineCode =
      CATEGORY_META[reportingCategory({ ...r, category: normalized })]?.taxLineCode ?? 'Schedule C · Part V / Line 27b';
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
      r.currency || 'USD',
      r.amount.toFixed(2),
      (r.exchangeRate ?? 1).toFixed(4),
      r.homeCurrency || 'USD',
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
      'TOTAL (VERIFIED ONLY · SAMPLES EXCLUDED)',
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
  triggerFileDownload(`KepThat_${year}_Receipts_Ledger.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportCategorySummaryCsv(
  receipts: Receipt[],
  mileageLogs: MileageLogEntry[],
  taxRatePercent: number,
  year: number
) {
  const categories = computeCategorySummaries(receipts, taxRatePercent, {
    mileageLogs,
    excludeUnconfirmed: true,
    excludeSamples: true,
  });

  const headers = [
    'Category',
    'Schedule C Line',
    'Line Number',
    'Confirmed Entries',
    'Gross Amount (Home Currency)',
    'Deductible Amount',
    'Share of Deductions %',
    'Estimated Tax Savings',
  ];

  const active = categories.filter((c) => c.receiptCount > 0);
  const rows = active.map((c) =>
    [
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
  triggerFileDownload(`KepThat_${year}_Schedule_C_Summary.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportMonthlySummaryCsv(
  receipts: Receipt[],
  mileageLogs: MileageLogEntry[],
  taxRatePercent: number,
  year: number
) {
  const monthly = computeMonthlySummaries(receipts, taxRatePercent, {
    mileageLogs,
    excludeUnconfirmed: true,
    excludeSamples: true,
  });

  const headers = [
    'Month',
    'Confirmed Receipt Count',
    'Gross Spend',
    'Deductible Amount (incl. Mileage)',
    'Non-Deductible Amount',
    'Sales Tax Paid',
    'Estimated Tax Savings',
  ];

  const rows = monthly.map((m) =>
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
  triggerFileDownload(`KepThat_${year}_Monthly_Summary.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportJsonBackup(
  receipts: Receipt[],
  mileageLogs: MileageLogEntry[],
  profile: UserProfile | null,
  year: number
) {
  const exportable = getExportableVerifiedReceipts(receipts);
  const nonSampleMileage = getNonSampleMileageLogs(mileageLogs);

  const payload = {
    exportedAt: new Date().toISOString(),
    taxYear: year,
    businessName: profile?.businessName || profile?.displayName || '',
    defaultTaxRatePercent: profile?.defaultTaxRate ?? 25,
    currency: profile?.currency ?? 'USD',
    vehicleDeductionMethod: profile?.vehicleDeductionMethod ?? 'unset',
    disclaimer:
      'KepThat estimates potential tax deductions and savings for recordkeeping purposes only and does not provide tax, legal, or accounting advice.',
    confirmedReceiptCount: exportable.length,
    excludedUnconfirmedCount: receipts.filter((r) => !r.isSample && r.status === 'needs_review').length,
    excludedSampleCount: receipts.filter((r) => r.isSample).length,
    receipts: exportable.map((r) => ({
      id: r.id,
      date: r.date,
      vendor: r.vendor,
      category: normalizeTaxCategory(r.category),
      scheduleCLine:
        CATEGORY_META[reportingCategory({ ...r, category: normalizeTaxCategory(r.category) })].taxLineCode,
      amount: r.amount,
      currency: r.currency,
      exchangeRate: r.exchangeRate ?? 1,
      homeCurrency: r.homeCurrency || 'USD',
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
    })),
    mileageLogs: nonSampleMileage,
  };

  triggerFileDownload(
    `KepThat_${year}_Cloud_Backup.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;'
  );
}
