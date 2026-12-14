import { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  DollarSign,
  PiggyBank,
  Plus,
  Receipt as ReceiptIcon,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { CategorySummary, MonthlySummary, Receipt } from '../types/receipt';
import { formatCurrency } from '../lib/exportReports';
import { MonthlySummaryChart } from './MonthlySummaryChart';
import { CategoryDonutChart } from './CategoryDonutChart';

interface DashboardViewProps {
  year: number;
  currency: string;
  taxRatePercent: number;
  receipts: Receipt[];
  allReceiptsCount: number;
  monthlySummaries: MonthlySummary[];
  categorySummaries: CategorySummary[];
  selectedMonth: number | null;
  seededSample: boolean;
  isLoading: boolean;
  isSeeding: boolean;
  onSelectMonth: (month: number | null) => void;
  onOpenScanModal: () => void;
  onSelectReceipt: (receipt: Receipt) => void;
  onNavigateTab: (tab: 'dashboard' | 'receipts' | 'tax-summary' | 'exports') => void;
  onSeedSamples: () => Promise<void>;
}

const MONTH_LABELS = [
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

export function DashboardView({
  year,
  currency,
  taxRatePercent,
  receipts,
  allReceiptsCount,
  monthlySummaries,
  categorySummaries,
  selectedMonth,
  seededSample,
  isLoading,
  isSeeding,
  onSelectMonth,
  onOpenScanModal,
  onSelectReceipt,
  onNavigateTab,
  onSeedSamples,
}: DashboardViewProps) {
  const scopedReceipts = useMemo(
    () => (selectedMonth !== null ? receipts.filter((r) => r.month === selectedMonth) : receipts),
    [receipts, selectedMonth]
  );

  const grossTotal = scopedReceipts.reduce((sum, r) => sum + r.amount, 0);
  const deductibleTotal = scopedReceipts.reduce((sum, r) => sum + r.deductibleAmount, 0);
  const estimatedSavings = deductibleTotal * (Math.max(0, Math.min(100, taxRatePercent)) / 100);
  const needsReviewCount = scopedReceipts.filter((r) => r.status === 'needs_review').length;
  const verifiedCount = scopedReceipts.filter((r) => r.status === 'verified').length;
  const averageReceipt = scopedReceipts.length > 0 ? grossTotal / scopedReceipts.length : 0;

  const peakMonth = useMemo(() => {
    const active = monthlySummaries.filter((m) => m.deductibleAmount > 0);
    if (active.length === 0) return null;
    return active.reduce((best, m) => (m.deductibleAmount > best.deductibleAmount ? m : best));
  }, [monthlySummaries]);

  const quarterlyTotals = useMemo(() => {
    const quarters = [
      { label: 'Q1', range: 'Jan – Mar', months: [1, 2, 3] },
      { label: 'Q2', range: 'Apr – Jun', months: [4, 5, 6] },
      { label: 'Q3', range: 'Jul – Sep', months: [7, 8, 9] },
      { label: 'Q4', range: 'Oct – Dec', months: [10, 11, 12] },
    ];
    return quarters.map((q) => {
      const items = monthlySummaries.filter((m) => q.months.includes(m.month));
      const gross = items.reduce((s, m) => s + m.grossAmount, 0);
      const deductible = items.reduce((s, m) => s + m.deductibleAmount, 0);
      const count = items.reduce((s, m) => s + m.receiptCount, 0);
      return {
        ...q,
        gross,
        deductible,
        count,
        savings: deductible * (Math.max(0, Math.min(100, taxRatePercent)) / 100),
      };
    });
  }, [monthlySummaries, taxRatePercent]);

  const recentReceipts = scopedReceipts.slice(0, 6);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-white border border-slate-200 rounded-xl p-5 h-28 animate-pulse">
              <div className="h-3 w-24 bg-slate-200 rounded mb-4" />
              <div className="h-7 w-28 bg-slate-200 rounded" />
            </div>
          ))}
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-6 h-80 animate-pulse" />
      </div>
    );
  }

  if (allReceiptsCount === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center max-w-2xl mx-auto my-6">
        <h2 className="text-xl font-semibold text-slate-900">
          Start tracking your {year} tax receipts
        </h2>
        <p className="text-sm text-slate-600 mt-2 max-w-md mx-auto leading-relaxed">
          Upload or snap photos of receipts for automatic OCR extraction of vendors, dates, and
          amounts, or load a sample year to explore monthly summaries and tax exports.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-6">
          <button
            type="button"
            onClick={onOpenScanModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Scan First Receipt
          </button>
          {!seededSample && (
            <button
              type="button"
              onClick={onSeedSamples}
              disabled={isSeeding}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4 text-slate-500" />
              {isSeeding ? 'Loading Sample Year...' : 'Load 10 Sample Receipts'}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Needs Review Alert Banner */}
      {needsReviewCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong className="font-semibold font-mono tabular-nums">{needsReviewCount}</strong>{' '}
              {needsReviewCount === 1 ? 'receipt needs' : 'receipts need'} review before finalizing
              your {year} tax report.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('receipts')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 hover:text-amber-700 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            Review in Ledger
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4-Column Executive KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">
              Tax-Deductible {selectedMonth ? `· ${MONTH_LABELS[selectedMonth - 1].slice(0, 3)}` : `· ${year}`}
            </div>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
            {formatCurrency(deductibleTotal, currency)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {grossTotal > 0 ? `${Math.round((deductibleTotal / grossTotal) * 100)}%` : '0%'} of gross spend
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">
              Est. Tax Savings ({taxRatePercent}%)
            </div>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <PiggyBank className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-blue-700 mt-1">
            {formatCurrency(estimatedSavings, currency)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            {peakMonth ? `Peak: ${peakMonth.shortLabel} (${formatCurrency(peakMonth.deductibleAmount, currency)})` : 'Modeled write-off value'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">Gross Expenses</div>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
              <ReceiptIcon className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {formatCurrency(grossTotal, currency)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 font-mono tabular-nums">
            Avg {formatCurrency(averageReceipt, currency)} / receipt
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">Receipts Verified</div>
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                needsReviewCount === 0
                  ? 'bg-teal-50 text-teal-700'
                  : 'bg-amber-50 text-amber-700'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
            {verifiedCount}
            <span className="text-sm font-normal text-slate-400"> / {scopedReceipts.length}</span>
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1">
            {needsReviewCount === 0 ? 'Audit-ready status' : `${needsReviewCount} pending check`}
          </div>
        </div>
      </div>

      {/* Primary Analytics Split: Recharts Monthly Cashflow + Recharts Category Donut */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-stretch">
        <div className="xl:col-span-8">
          <MonthlySummaryChart
            months={monthlySummaries}
            currency={currency}
            selectedMonth={selectedMonth}
            onSelectMonth={onSelectMonth}
          />
        </div>

        <div className="xl:col-span-4">
          <CategoryDonutChart
            year={year}
            currency={currency}
            categories={categorySummaries}
            onViewAll={() => onNavigateTab('tax-summary')}
          />
        </div>
      </div>

      {/* Quarterly Tax Readiness Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">{year} Quarterly Tax Rollup</h2>
          <span className="text-xs text-slate-500">Estimated deductions by quarter</span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 pt-4">
          {quarterlyTotals.map((q, idx) => {
            const quarterAccents = [
              'bg-blue-50/60 border-blue-100',
              'bg-teal-50/60 border-teal-100',
              'bg-indigo-50/60 border-indigo-100',
              'bg-emerald-50/60 border-emerald-100',
            ];
            return (
              <div
                key={q.label}
                className={`rounded-lg border p-3.5 space-y-1 ${quarterAccents[idx % 4]}`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">{q.label}</span>
                  <span className="text-slate-500">{q.range}</span>
                </div>
                <div className="text-base font-semibold font-mono tabular-nums text-emerald-700">
                  {formatCurrency(q.deductible, currency)}
                </div>
                <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                  {q.count} {q.count === 1 ? 'receipt' : 'receipts'} · Saves{' '}
                  {formatCurrency(q.savings, currency)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Receipts */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-200">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Recent Receipts {selectedMonth ? `· ${MONTH_LABELS[selectedMonth - 1]}` : ''}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Tap any entry to inspect OCR details or adjust deductibility.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('receipts')}
            className="text-xs font-medium text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0 cursor-pointer"
          >
            All Receipts
          </button>
        </div>

        {recentReceipts.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No receipts recorded for this period.
          </div>
        ) : (
          <>
            {/* Mobile Card List (< sm) */}
            <div className="sm:hidden divide-y divide-slate-100">
              {recentReceipts.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => onSelectReceipt(r)}
                  className="w-full text-left px-5 py-3.5 hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">{r.vendor}</div>
                    <div className="text-xs text-slate-500 mt-0.5 truncate">
                      <span className="font-mono tabular-nums">{r.date}</span> · {r.category}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                      {formatCurrency(r.deductibleAmount, r.currency)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      {r.deductiblePercent}% ded.
                    </div>
                  </div>
                </button>
              ))}
            </div>

            {/* Desktop Table (>= sm) */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                    <th className="py-2.5 px-6">Date</th>
                    <th className="py-2.5 px-4">Vendor</th>
                    <th className="py-2.5 px-4">Category</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4 text-right">Amount</th>
                    <th className="py-2.5 px-6 text-right">Deductible</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {recentReceipts.map((r) => (
                    <tr
                      key={r.id}
                      onClick={() => onSelectReceipt(r)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-6 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                        {r.date}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 max-w-56 truncate">
                        {r.vendor}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {r.category}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {r.status === 'verified' ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Verified
                          </span>
                        ) : r.status === 'needs_review' ? (
                          <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
                            <Clock className="w-3.5 h-3.5" />
                            Needs Review
                          </span>
                        ) : (
                          <span className="text-slate-500">Non-deductible</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatCurrency(r.amount, r.currency)}
                      </td>
                      <td className="py-2.5 px-6 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {formatCurrency(r.deductibleAmount, r.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
