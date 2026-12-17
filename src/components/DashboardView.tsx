import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  DollarSign,
  PiggyBank,
  Plus,
  Receipt as ReceiptIcon,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  computeCategorySummaries,
  computeMonthlySummaries,
  formatCurrency,
  getReceiptHomeGross,
} from '../lib/exportReports';
import { getCategoryVisual } from '../lib/categoryStyles';
import { buildSampleReceipts } from '../lib/sampleReceipts';
import { KEPTHAT_DISCLAIMER } from '../lib/cpaPackage';
import {
  sanitizeReceiptPayload,
  type CategorySummary,
  type MonthlySummary,
  type Receipt,
} from '../types/receipt';
import { MonthlySummaryChart } from './MonthlySummaryChart';
import { CategoryDonutChart } from './CategoryDonutChart';
import { ReceiptLedger3DScene } from './ReceiptLedger3DScene';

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
  onNavigateTab: (
    tab: 'dashboard' | 'capture' | 'inbox' | 'receipts' | 'mileage' | 'tax-summary' | 'exports'
  ) => void;
  onSeedSamples: () => Promise<void>;
  onClearSamples?: () => Promise<void>;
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
  onClearSamples,
}: DashboardViewProps) {
  const [show3DStudio, setShow3DStudio] = useState(false);

  const scopedReceipts = useMemo(
    () => (selectedMonth !== null ? receipts.filter((r) => r.month === selectedMonth) : receipts),
    [receipts, selectedMonth]
  );

  const samplePreviewData = useMemo(() => {
    if (allReceiptsCount > 0) return null;
    const items: Receipt[] = buildSampleReceipts(year).map((s, idx) => ({
      id: `empty-preview-${idx}`,
      ...sanitizeReceiptPayload('preview', s),
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    return {
      months: computeMonthlySummaries(items, taxRatePercent),
      categories: computeCategorySummaries(items, taxRatePercent),
    };
  }, [allReceiptsCount, year, taxRatePercent]);

  const sampleCountInScope = scopedReceipts.filter((r) => r.isSample).length;
  const confirmedReceipts = scopedReceipts.filter((r) => !r.isSample && r.status === 'verified');
  const needsReviewCount = scopedReceipts.filter((r) => !r.isSample && r.status === 'needs_review').length;

  const grossTotal = scopedReceipts.reduce((sum, r) => sum + getReceiptHomeGross(r), 0);
  const confirmedDeductibleTotal = confirmedReceipts.reduce((sum, r) => sum + r.deductibleAmount, 0);
  const workspaceDeductibleTotal =
    confirmedReceipts.length > 0
      ? confirmedDeductibleTotal
      : scopedReceipts.reduce((sum, r) => sum + r.deductibleAmount, 0);

  const estimatedSavings =
    workspaceDeductibleTotal * (Math.max(0, Math.min(100, taxRatePercent)) / 100);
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

  if (allReceiptsCount === 0 && samplePreviewData) {
    return (
      <div className="space-y-6">
        <div className="rounded-xl kepthat-3d-hero text-white border border-slate-800 p-6 sm:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-4">
              <p className="text-xs font-medium tracking-[0.14em] uppercase text-emerald-400">
                {year} Workspace Ready
              </p>
              <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white [text-wrap:balance]">
                Start tracking your {year} business receipts
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed max-w-lg">
                Capture receipts on mobile or desktop for OCR extraction, cloud photo storage, and
                Schedule C preparation—or load tagged sample receipts to explore first.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onOpenScanModal}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-500 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Scan First Receipt
                </button>
                {!seededSample && (
                  <button
                    type="button"
                    onClick={onSeedSamples}
                    disabled={isSeeding}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] text-sm font-medium text-slate-100 bg-slate-800 border border-slate-700 rounded-lg hover:bg-slate-700 cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-4 h-4 text-blue-400" />
                    {isSeeding ? 'Loading Sample Data...' : 'Load Sample Year (Demo Only)'}
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-6">
              <ReceiptLedger3DScene heightClass="h-[280px] sm:h-[340px]" />
            </div>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Sample {year} Charts Preview</h3>
            <p className="text-xs text-slate-500">
              Sample entries are tagged demo-only and never included in CPA or spreadsheet exports.
            </p>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-stretch">
            <div className="xl:col-span-8">
              <MonthlySummaryChart
                months={samplePreviewData.months}
                currency={currency}
                selectedMonth={null}
                onSelectMonth={() => {}}
              />
            </div>
            <div className="xl:col-span-4">
              <CategoryDonutChart
                year={year}
                currency={currency}
                categories={samplePreviewData.categories}
                onViewAll={() => onNavigateTab('tax-summary')}
              />
            </div>
          </div>
        </div>
        <p className="text-[11px] text-slate-500 text-center">{KEPTHAT_DISCLAIMER}</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Executive Overview */}
      <div className="rounded-xl kepthat-3d-hero text-white border border-slate-800 overflow-hidden">
        <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-emerald-400">
              {year} Deduction Tracker
            </div>
            <div className="text-base sm:text-lg font-semibold text-white mt-0.5">
              {formatCurrency(workspaceDeductibleTotal, currency)} deductible across{' '}
              <span className="font-mono tabular-nums">{scopedReceipts.length}</span>{' '}
              {scopedReceipts.length === 1 ? 'receipt' : 'receipts'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShow3DStudio((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-slate-800/90 hover:bg-slate-700 border border-slate-700 rounded-lg cursor-pointer"
            >
              <Box className="w-3.5 h-3.5 text-blue-400" />
              {show3DStudio ? 'Hide 3D View' : '3D Receipt Studio'}
              {show3DStudio ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('tax-summary')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#3B82F6] hover:bg-[#2563EB] rounded-lg cursor-pointer"
            >
              CPA &amp; Tax Summary
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {show3DStudio && (
          <div className="border-t border-slate-800/80 px-4 sm:px-6 pb-4">
            <ReceiptLedger3DScene heightClass="h-[320px] sm:h-[360px]" />
          </div>
        )}
      </div>

      {/* Sample Tag Notice */}
      {sampleCountInScope > 0 && (
        <div className="bg-slate-100 border border-slate-300 rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700">
          <span>
            <strong>{sampleCountInScope}</strong> tagged sample demo receipt(s) active. Samples are excluded from all CSV, JSON, and CPA exports.
          </span>
          {onClearSamples && (
            <button
              type="button"
              onClick={() => void onClearSamples()}
              className="inline-flex items-center gap-1 font-semibold text-red-700 hover:underline cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Remove Sample Receipts
            </button>
          )}
        </div>
      )}

      {/* Needs Review Inbox Banner */}
      {needsReviewCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-900">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong className="font-semibold font-mono tabular-nums">{needsReviewCount}</strong>{' '}
              {needsReviewCount === 1 ? 'receipt is' : 'receipts are'} marked Needs Review and excluded from export totals.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('inbox')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-900 hover:text-amber-700 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            Open Review Inbox
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">
              Deductible {selectedMonth ? `· ${MONTH_LABELS[selectedMonth - 1].slice(0, 3)}` : `· ${year}`}
            </div>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
            {formatCurrency(workspaceDeductibleTotal, currency)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {grossTotal > 0 ? `${Math.round((workspaceDeductibleTotal / grossTotal) * 100)}%` : '0%'} of gross spend
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">
              Est. Savings ({taxRatePercent}%)
            </div>
            <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <PiggyBank className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-blue-700 mt-1">
            {formatCurrency(estimatedSavings, currency)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1 truncate">
            {peakMonth ? `Peak: ${peakMonth.shortLabel} (${formatCurrency(peakMonth.deductibleAmount, currency)})` : 'Estimated write-off impact'}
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
            Avg {formatCurrency(averageReceipt, currency)} / entry
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-medium text-slate-500">Receipts Confirmed</div>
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
            {needsReviewCount === 0 ? 'All items confirmed' : `${needsReviewCount} pending review`}
          </div>
        </div>
      </div>

      {/* Charts */}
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

      {/* Quarterly Rollup */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100">
          <h2 className="text-sm font-semibold text-slate-900">{year} Quarterly Estimate Rollup</h2>
          <span className="text-xs text-slate-500">Schedule C deductions by quarter</span>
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
              <div key={q.label} className={`rounded-lg border p-3.5 space-y-1 ${quarterAccents[idx % 4]}`}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900">{q.label}</span>
                  <span className="text-slate-500">{q.range}</span>
                </div>
                <div className="text-base font-semibold font-mono tabular-nums text-emerald-700">
                  {formatCurrency(q.deductible, currency)}
                </div>
                <div className="text-[11px] text-slate-600 font-mono tabular-nums">
                  {q.count} entries · Est. saves {formatCurrency(q.savings, currency)}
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
              Tap any entry to view its cloud photo, business purpose, or Schedule C mapping.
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
            <div className="sm:hidden divide-y divide-slate-100">
              {recentReceipts.map((r) => {
                const visual = getCategoryVisual(r.category);
                const CategoryIcon = visual.icon;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => onSelectReceipt(r)}
                    className="w-full text-left px-5 py-3.5 hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-lg ${visual.iconBg} ${visual.iconText} border ${visual.borderTint} inline-flex items-center justify-center shrink-0`}
                      >
                        <CategoryIcon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {r.vendor}
                          {r.isSample ? ' (Sample)' : ''}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 truncate">
                          <span className="font-mono tabular-nums">{r.date}</span>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                          <span className={`font-medium ${visual.accentText}`}>{r.category}</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div
                        className={`text-sm font-mono tabular-nums font-semibold ${
                          r.deductibleAmount > 0 ? 'text-emerald-700' : 'text-slate-400'
                        }`}
                      >
                        {formatCurrency(r.deductibleAmount, currency)}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500">
                        {r.status === 'needs_review' ? 'Needs Review' : `${r.deductiblePercent}% ded.`}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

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
                  {recentReceipts.map((r) => {
                    const visual = getCategoryVisual(r.category);
                    const CategoryIcon = visual.icon;
                    return (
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
                          {r.isSample && (
                            <span className="ml-2 text-[10px] font-semibold text-amber-700">
                              Sample
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span
                              className={`w-6 h-6 rounded-md ${visual.iconBg} ${visual.iconText} border ${visual.borderTint} inline-flex items-center justify-center shrink-0`}
                            >
                              <CategoryIcon className="w-3.5 h-3.5" />
                            </span>
                            <span className={`font-medium ${visual.accentText}`}>{r.category}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                          {r.status === 'verified' ? (
                            <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Confirmed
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
                          {formatCurrency(getReceiptHomeGross(r), currency)}
                        </td>
                        <td
                          className={`py-2.5 px-6 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            r.deductibleAmount > 0 ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {formatCurrency(r.deductibleAmount, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <p className="text-[11px] text-slate-500 text-center">{KEPTHAT_DISCLAIMER}</p>
    </div>
  );
}
