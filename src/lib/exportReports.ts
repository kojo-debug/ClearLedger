import {
  CATEGORY_META,
  TAX_CATEGORIES,
  type CategorySummary,
  type MonthlySummary,
  type Receipt,
  type UserProfile,
} from '../types/receipt';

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

export function computeMonthlySummaries(
  receipts: Receipt[],
  taxRatePercent: number
): MonthlySummary[] {
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;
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
    const idx = Math.max(0, Math.min(11, (r.month || 1) - 1));
    const m = months[idx];
    m.receiptCount += 1;
    m.grossAmount += r.amount;
    m.deductibleAmount += r.deductibleAmount;
    m.nonDeductibleAmount += Math.max(0, r.amount - r.deductibleAmount);
    m.taxPaid += r.taxAmount;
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
  taxRatePercent: number
): CategorySummary[] {
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;
  const map = new Map<string, CategorySummary>();

  for (const cat of TAX_CATEGORIES) {
    map.set(cat, {
      category: cat,
      taxLineCode: CATEGORY_META[cat].taxLineCode,
      receiptCount: 0,
      grossAmount: 0,
      deductibleAmount: 0,
      estimatedSavings: 0,
      shareOfDeductible: 0,
    });
  }

  let totalDeductible = 0;

  for (const r of receipts) {
    const entry = map.get(r.category) ?? map.get('Other Business Expense')!;
    entry.receiptCount += 1;
    entry.grossAmount += r.amount;
    entry.deductibleAmount += r.deductibleAmount;
    totalDeductible += r.deductibleAmount;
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

function triggerDownload(filename: string, content: string, mimeType: string) {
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
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;
  const headers = [
    'Date',
    'Month',
    'Vendor',
    'Category',
    'Tax Line Reference',
    'Status',
    'Payment Method',
    'Receipt Number',
    'Currency',
    'Total Amount',
    'Sales Tax',
    'Deductible %',
    'Deductible Amount',
    'Est. Tax Savings',
    'Line Items',
    'Business Notes',
  ];

  const rows = receipts.map((r) => {
    const lineCode = CATEGORY_META[r.category]?.taxLineCode ?? 'Schedule C · Line 27a';
    const estSavings = Math.round(r.deductibleAmount * rate * 100) / 100;
    return [
      r.date,
      MONTH_NAMES[(r.month || 1) - 1] ?? '',
      r.vendor,
      r.category,
      lineCode,
      r.status,
      r.paymentMethod,
      r.receiptNumber,
      r.currency,
      r.amount.toFixed(2),
      r.taxAmount.toFixed(2),
      `${r.deductiblePercent}%`,
      r.deductibleAmount.toFixed(2),
      estSavings.toFixed(2),
      r.lineItemsSummary,
      r.notes,
    ].map(escapeCsvCell);
  });

  const grossSum = receipts.reduce((s, r) => s + r.amount, 0);
  const taxSum = receipts.reduce((s, r) => s + r.taxAmount, 0);
  const dedSum = receipts.reduce((s, r) => s + r.deductibleAmount, 0);
  const savSum = Math.round(dedSum * rate * 100) / 100;

  rows.push(
    [
      'TOTAL',
      '',
      `${receipts.length} receipts`,
      '',
      '',
      '',
      '',
      '',
      '',
      grossSum.toFixed(2),
      taxSum.toFixed(2),
      '',
      dedSum.toFixed(2),
      savSum.toFixed(2),
      '',
      '',
    ].map(escapeCsvCell)
  );

  const csv = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerDownload(`ClearLedger_${year}_Receipts_Ledger.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportCategorySummaryCsv(
  categories: CategorySummary[],
  year: number
) {
  const headers = [
    'Category',
    'Tax Line Reference',
    'Receipt Count',
    'Gross Amount',
    'Deductible Amount',
    'Share of Deductions %',
    'Estimated Tax Savings',
  ];

  const active = categories.filter((c) => c.receiptCount > 0);
  const rows = active.map((c) =>
    [
      c.category,
      c.taxLineCode,
      c.receiptCount,
      c.grossAmount.toFixed(2),
      c.deductibleAmount.toFixed(2),
      `${c.shareOfDeductible.toFixed(1)}%`,
      c.estimatedSavings.toFixed(2),
    ].map(escapeCsvCell)
  );

  const csv = [headers.map(escapeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerDownload(`ClearLedger_${year}_Tax_Category_Summary.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportMonthlySummaryCsv(
  monthly: MonthlySummary[],
  year: number
) {
  const headers = [
    'Month',
    'Receipt Count',
    'Gross Spend',
    'Deductible Amount',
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
  triggerDownload(`ClearLedger_${year}_Monthly_Summary.csv`, csv, 'text/csv;charset=utf-8;');
}

export function exportJsonBackup(
  receipts: Receipt[],
  profile: UserProfile | null,
  year: number
) {
  const payload = {
    exportedAt: new Date().toISOString(),
    taxYear: year,
    businessName: profile?.businessName || profile?.displayName || '',
    defaultTaxRatePercent: profile?.defaultTaxRate ?? 25,
    currency: profile?.currency ?? 'USD',
    receiptCount: receipts.length,
    receipts: receipts.map((r) => ({
      id: r.id,
      date: r.date,
      vendor: r.vendor,
      category: r.category,
      amount: r.amount,
      taxAmount: r.taxAmount,
      currency: r.currency,
      deductiblePercent: r.deductiblePercent,
      deductibleAmount: r.deductibleAmount,
      status: r.status,
      paymentMethod: r.paymentMethod,
      receiptNumber: r.receiptNumber,
      lineItemsSummary: r.lineItemsSummary,
      notes: r.notes,
      ocrConfidence: r.ocrConfidence,
    })),
  };

  triggerDownload(
    `ClearLedger_${year}_Cloud_Backup.json`,
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8;'
  );
}
