import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  DollarSign,
  PiggyBank,
  Receipt as ReceiptIcon,
  ShieldCheck,
} from 'lucide-react';
import { buildSampleReceipts } from '../lib/sampleReceipts';
import {
  computeCategorySummaries,
  computeMonthlySummaries,
  formatCurrency,
  getReceiptHomeGross,
} from '../lib/exportReports';
import { KEPTHAT_DISCLAIMER } from '../lib/cpaPackage';
import { sanitizeReceiptPayload, type Receipt } from '../types/receipt';
import { MonthlySummaryChart } from './MonthlySummaryChart';
import { CategoryDonutChart } from './CategoryDonutChart';

interface LandingDashboardPreviewProps {
  year: number;
  onSignInPrompt: () => void;
}

export function LandingDashboardPreview({
  year,
  onSignInPrompt,
}: LandingDashboardPreviewProps) {
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const taxRatePercent = 25;
  const currency = 'USD';

  const sampleReceipts = useMemo<Receipt[]>(() => {
    return buildSampleReceipts(year).map((item, idx) => ({
      id: `preview-${idx}`,
      ...sanitizeReceiptPayload('preview-user', item),
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
  }, [year]);

  const monthlySummaries = useMemo(
    () => computeMonthlySummaries(sampleReceipts, taxRatePercent),
    [sampleReceipts]
  );

  const categorySummaries = useMemo(
    () => computeCategorySummaries(sampleReceipts, taxRatePercent),
    [sampleReceipts]
  );

  const scopedReceipts = useMemo(
    () =>
      selectedMonth !== null
        ? sampleReceipts.filter((r) => r.month === selectedMonth)
        : sampleReceipts,
    [sampleReceipts, selectedMonth]
  );

  const grossTotal = scopedReceipts.reduce((sum, r) => sum + getReceiptHomeGross(r), 0);
  const deductibleTotal = scopedReceipts
    .filter((r) => r.status === 'verified')
    .reduce((sum, r) => sum + r.deductibleAmount, 0);
  const estimatedSavings = deductibleTotal * (taxRatePercent / 100);
  const verifiedCount = scopedReceipts.filter((r) => r.status === 'verified').length;
  const needsReviewCount = scopedReceipts.filter((r) => r.status === 'needs_review').length;

  return (
    <section
      id="dashboard-preview"
      className="bg-[#eef2f7] text-slate-900 border-t border-slate-200 py-14 lg:py-16"
    >
      <div className="max-w-7xl mx-auto px-6 lg:px-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-emerald-700 tracking-wide uppercase">
              Interactive Dashboard Preview · {year} Sample Ledger
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900 mt-1 [text-wrap:balance]">
              Track Monthly Deductions, Category Mix, and CPA Exports
            </h2>
            <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
              Click any month bar below to filter receipts and metrics live, or toggle between
              monthly cashflow and cumulative year-to-date deductions.
            </p>
          </div>
          <button
            type="button"
            onClick={onSignInPrompt}
            className="inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            Sign In to Save Your Receipts
          </button>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-medium text-slate-500">Tax-Deductible</div>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
              {formatCurrency(deductibleTotal, currency)}
            </div>
            <div className="text-[11px] sm:text-xs text-slate-500 mt-1 font-mono tabular-nums">
              {grossTotal > 0 ? `${Math.round((deductibleTotal / grossTotal) * 100)}%` : '0%'} of
              gross spend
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
            <div className="text-[11px] sm:text-xs text-slate-500 mt-1">
              Estimated write-off impact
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
              {scopedReceipts.length} sample entries
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-medium text-slate-500">Receipts Confirmed</div>
              <div className="w-8 h-8 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
            </div>
            <div className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
              {verifiedCount}
              <span className="text-sm font-normal text-slate-400"> / {scopedReceipts.length}</span>
            </div>
            <div className="text-[11px] sm:text-xs text-slate-500 mt-1">
              {needsReviewCount === 0 ? 'All items confirmed' : `${needsReviewCount} pending check`}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6 items-stretch">
          <div className="xl:col-span-8">
            <MonthlySummaryChart
              months={monthlySummaries}
              currency={currency}
              selectedMonth={selectedMonth}
              onSelectMonth={setSelectedMonth}
            />
          </div>
          <div className="xl:col-span-4">
            <CategoryDonutChart
              year={year}
              currency={currency}
              categories={categorySummaries}
              onViewAll={onSignInPrompt}
            />
          </div>
        </div>

        {/* Preview Receipt List: Mobile Cards + Desktop Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Sample Scanned Receipts</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mapped one-to-one to Schedule C lines with Needs Review gating before export.
              </p>
            </div>
            {selectedMonth !== null && (
              <button
                type="button"
                onClick={() => setSelectedMonth(null)}
                className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Show Full Year
              </button>
            )}
          </div>

          <div className="sm:hidden divide-y divide-slate-100">
            {scopedReceipts.slice(0, 6).map((r) => (
              <div key={r.id} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 truncate">{r.vendor}</div>
                  <div className="text-xs text-slate-500 truncate">
                    {r.date} · {r.category}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-mono tabular-nums font-semibold text-emerald-700">
                    {formatCurrency(r.deductibleAmount, r.currency)}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {r.status === 'verified' ? 'Confirmed' : r.status === 'needs_review' ? 'Needs Review' : '0% Deductible'}
                  </div>
                </div>
              </div>
            ))}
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
                {scopedReceipts.slice(0, 6).map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-6 font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                      {r.date}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {r.vendor}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {r.category}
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
                        <span className="text-slate-500">Non-Deductible</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatCurrency(r.amount, r.currency)}
                    </td>
                    <td className="py-2.5 px-6 text-right font-mono tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                      {formatCurrency(r.deductibleAmount, r.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 text-center">{KEPTHAT_DISCLAIMER}</p>
      </div>
    </section>
  );
}
