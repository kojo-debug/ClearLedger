import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Lightbulb,
  PiggyBank,
  Store,
  TrendingUp,
} from 'lucide-react';
import type { MileageLogEntry, MonthlySummary, Receipt, UserProfile } from '../types/receipt';
import { buildExpenseAnalysis } from '../lib/expenseAnalysis';
import { formatCurrency } from '../lib/exportReports';
import { getCountryTaxConfig } from '../lib/countryTaxRules';
import { getCategoryVisual } from '../lib/categoryStyles';

interface ExpenseAnalysisPanelProps {
  year: number;
  selectedMonth: number | null;
  receipts: Receipt[];
  mileageLogs: MileageLogEntry[];
  profile: UserProfile | null;
  onSelectMonth?: (month: number | null) => void;
  onOpenReview: () => void;
  onOpenMileage?: () => void;
  onOpenSettings?: () => void;
}

const CHART_PALETTE = ['#059669', '#2c34c9', '#0891b2', '#d97706', '#6d28d9', '#e11d48'];

export function ExpenseAnalysisPanel({
  year,
  selectedMonth,
  receipts,
  mileageLogs,
  profile,
  onSelectMonth,
  onOpenReview,
  onOpenMileage,
  onOpenSettings,
}: ExpenseAnalysisPanelProps) {
  const analysis = buildExpenseAnalysis({
    receipts,
    mileageLogs,
    profile,
    year,
    month: selectedMonth,
  });
  const countryCfg = getCountryTaxConfig(analysis.country);
  const topCategories = analysis.categories.slice(0, 6);
  const otherDeductible = analysis.categories
    .slice(6)
    .reduce((sum, c) => sum + c.deductibleAmount, 0);

  const hasData =
    analysis.grossTotal > 0 ||
    analysis.pendingCount > 0 ||
    analysis.monthlySeries.some((m) => m.grossAmount > 0);

  if (!hasData) {
    return (
      <div className="mt-4 slip rounded-t-2xl px-5 pt-6 text-center space-y-2">
        <p className="text-[17px] font-bold text-ink">No expenses to analyze for {analysis.periodLabel} yet</p>
        <p className="text-[14px] text-ink-soft max-w-[36ch] mx-auto leading-relaxed">
          Scan and confirm receipts (or log a business trip) to unlock monthly cashflow trends, category breakdowns, and {countryCfg.name} tax insights.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-5">
      {analysis.isSamplePreview && (
        <p className="rounded-xl bg-carbon-wash text-carbon-deep px-3.5 py-2.5 text-[13px] font-medium">
          Previewing analysis with sample receipts. Add and confirm your own receipts to analyze real totals.
        </p>
      )}

      {/* 1. Primary Analysis KPI Strip */}
      <section aria-label="Tax efficiency and savings metrics" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-sage-wash border border-emerald-200 p-3.5">
          <div className="flex items-center justify-between gap-1 text-[12px] font-semibold text-sage-ink">
            <span>Est. Tax Shield</span>
            <PiggyBank className="w-4 h-4 text-sage shrink-0" />
          </div>
          <p className="mt-1.5 amount-wide text-[20px] text-sage-deep truncate">
            {formatCurrency(analysis.estimatedTaxSavings, analysis.currency)}
          </p>
          <p className="text-[11px] text-sage-ink/80 mt-0.5 figures">
            Modeled at {analysis.taxRatePercent}% ({countryCfg.formShortName})
          </p>
        </div>

        <div className="rounded-2xl bg-slip border border-rule p-3.5">
          <div className="flex items-center justify-between gap-1 text-[12px] font-semibold text-ink-soft">
            <span>Deductible Rate</span>
            <TrendingUp className="w-4 h-4 text-carbon shrink-0" />
          </div>
          <p className="mt-1.5 amount-wide text-[20px] text-ink figures">
            {analysis.deductionEfficiencyPercent.toFixed(1)}%
          </p>
          <p className="text-[11px] text-muted mt-0.5 figures truncate">
            {formatCurrency(analysis.deductibleTotal, analysis.currency)} of{' '}
            {formatCurrency(analysis.grossTotal, analysis.currency)}
          </p>
        </div>

        <div className="rounded-2xl bg-slip border border-rule p-3.5">
          <div className="flex items-center justify-between gap-1 text-[12px] font-semibold text-ink-soft">
            <span>Avg. Receipt</span>
            <Compass className="w-4 h-4 text-teal shrink-0" />
          </div>
          <p className="mt-1.5 amount-wide text-[20px] text-ink truncate">
            {formatCurrency(analysis.averageReceipt, analysis.currency)}
          </p>
          <p className="text-[11px] text-muted mt-0.5 figures">
            {analysis.confirmedCount} confirmed · {analysis.nonDeductibleCount} personal
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenReview}
          className={`rounded-2xl p-3.5 text-left border transition-colors cursor-pointer ${
            analysis.pendingCount > 0
              ? 'bg-hi/35 border-amber-300 hover:bg-hi/50'
              : 'bg-slip border-rule hover:bg-carbon-wash/30'
          }`}
        >
          <div className="flex items-center justify-between gap-1 text-[12px] font-semibold text-ink-soft">
            <span>Waiting Savings</span>
            <ArrowRight className="w-3.5 h-3.5 text-ink-soft shrink-0" />
          </div>
          <p className="mt-1.5 amount-wide text-[20px] text-ink truncate">
            {formatCurrency(analysis.pendingSavings, analysis.currency)}
          </p>
          <p className="text-[11px] text-ink-soft mt-0.5 figures">
            {analysis.pendingCount > 0
              ? `${analysis.pendingCount} in Check inbox`
              : 'Inbox clear'}
          </p>
        </button>
      </section>

      {/* 2. Monthly Trend Chart */}
      <section className="rounded-2xl bg-slip border border-rule p-4 space-y-3" aria-labelledby="analysis-trend-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 id="analysis-trend-heading" className="text-[16px] font-bold text-ink">
              {year} Monthly Spend &amp; Deductions
            </h2>
            <p className="text-[12px] text-muted mt-0.5">
              {analysis.peakMonth
                ? `Peak: ${analysis.peakMonth.label} (${formatCurrency(analysis.peakMonth.deductibleAmount, analysis.currency)} deductible) · Avg ${formatCurrency(analysis.monthlyAverageDeductible, analysis.currency)}/active mo`
                : 'Confirmed deductible vs. non-deductible by month'}
            </p>
          </div>
          {analysis.latestMonthChangePercent !== null && (
            <span
              className={`text-[12px] font-semibold figures ${
                analysis.latestMonthChangePercent >= 0 ? 'text-sage-deep' : 'text-carbon'
              }`}
            >
              {analysis.latestMonthChangePercent >= 0 ? '+' : ''}
              {analysis.latestMonthChangePercent}% vs prior active mo
            </span>
          )}
        </div>

        <div className="flex items-center gap-4 text-[12px] text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-sage inline-block" aria-hidden="true" />
            Deductible
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-indigo-200 inline-block" aria-hidden="true" />
            Non-deductible
          </span>
          {selectedMonth !== null && onSelectMonth && (
            <button
              type="button"
              onClick={() => onSelectMonth(null)}
              className="ml-auto text-carbon font-semibold underline underline-offset-2 cursor-pointer"
            >
              Show full year
            </button>
          )}
        </div>

        <div className="w-full h-52">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={analysis.monthlySeries}
              margin={{ top: 6, right: 4, left: -18, bottom: 0 }}
              onClick={(state) => {
                if (!onSelectMonth || !state?.activeLabel) return;
                const found = analysis.monthlySeries.find(
                  (m) => m.shortLabel === String(state.activeLabel)
                );
                if (found) onSelectMonth(selectedMonth === found.month ? null : found.month);
              }}
            >
              <XAxis
                dataKey="shortLabel"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#646a8c', fontSize: 11 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#646a8c', fontSize: 10 }}
                tickFormatter={(v: number) => {
                  const sym = formatCurrency(0, analysis.currency).replace(/[\d.,\s]+$/, '').replace(/[\d.,\s]+/, '');
                  if (v === 0) return `${sym}0`;
                  return v >= 1000 ? `${sym}${(v / 1000).toFixed(0)}k` : `${sym}${v}`;
                }}
              />
              <Tooltip
                cursor={{ fill: '#eef0f7' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const item = payload[0].payload as MonthlySummary;
                  return (
                    <div className="rounded-xl bg-ink text-white px-3 py-2 text-[12px] shadow-lg space-y-1">
                      <p className="font-bold">
                        {item.label} · {item.receiptCount} receipt{item.receiptCount === 1 ? '' : 's'}
                      </p>
                      <p className="figures text-emerald-300">
                        Deductible: {formatCurrency(item.deductibleAmount, analysis.currency)}
                      </p>
                      <p className="figures text-slate-300">
                        Gross: {formatCurrency(item.grossAmount, analysis.currency)}
                      </p>
                    </div>
                  );
                }}
              />
              <Bar dataKey="deductibleAmount" stackId="m" className="cursor-pointer">
                {analysis.monthlySeries.map((entry) => (
                  <Cell
                    key={`d-${entry.month}`}
                    fill="#059669"
                    fillOpacity={selectedMonth !== null && selectedMonth !== entry.month ? 0.28 : 1}
                  />
                ))}
              </Bar>
              <Bar dataKey="nonDeductibleAmount" stackId="m" radius={[4, 4, 0, 0]} className="cursor-pointer">
                {analysis.monthlySeries.map((entry) => (
                  <Cell
                    key={`nd-${entry.month}`}
                    fill="#c7d2fe"
                    fillOpacity={selectedMonth !== null && selectedMonth !== entry.month ? 0.28 : 1}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* 3. Category Mix & Top Vendors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-2xl bg-slip border border-rule p-4 space-y-3" aria-labelledby="analysis-mix-heading">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="analysis-mix-heading" className="text-[16px] font-bold text-ink">
              Category Mix ({analysis.periodLabel})
            </h2>
            <span className="text-[12px] text-muted">{countryCfg.formShortName}</span>
          </div>

          {topCategories.length === 0 ? (
            <p className="text-[13px] text-muted py-4">No confirmed deductions for this period yet.</p>
          ) : (
            <>
              <div className="h-3 w-full rounded-full overflow-hidden flex bg-paper" role="img" aria-label="Category share distribution">
                {topCategories.map((c, idx) => (
                  <div
                    key={c.category}
                    style={{
                      width: `${Math.max(4, c.shareOfDeductible)}%`,
                      backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length],
                    }}
                    title={`${c.category}: ${c.shareOfDeductible.toFixed(1)}%`}
                  />
                ))}
                {otherDeductible > 0 && (
                  <div className="flex-1 bg-slate-400" title="Other categories" />
                )}
              </div>

              <ul className="divide-y divide-rule/70">
                {topCategories.map((c, idx) => {
                  const visual = getCategoryVisual(c.category);
                  const Icon = visual.icon;
                  return (
                    <li key={c.category} className="py-2.5 flex items-center gap-3">
                      <span
                        className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-white"
                        style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                      >
                        <Icon className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-semibold text-ink truncate">{c.category}</p>
                        <p className="text-[12px] text-muted truncate">
                          {c.taxLineCode} · {c.receiptCount} {c.receiptCount === 1 ? 'entry' : 'entries'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[14px] amount-wide text-sage-deep">
                          {formatCurrency(c.deductibleAmount, analysis.currency)}
                        </p>
                        <p className="text-[11px] text-muted figures">{c.shareOfDeductible.toFixed(0)}%</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>

        <section className="rounded-2xl bg-slip border border-rule p-4 space-y-3" aria-labelledby="analysis-vendors-heading">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="analysis-vendors-heading" className="text-[16px] font-bold text-ink inline-flex items-center gap-2">
              <Store className="w-4 h-4 text-carbon" />
              Top Vendors
            </h2>
            <span className="text-[12px] text-muted">{analysis.periodLabel}</span>
          </div>

          {analysis.topVendors.length === 0 ? (
            <p className="text-[13px] text-muted py-4">Confirm receipts to see your top spending vendors.</p>
          ) : (
            <ul className="space-y-3 pt-1">
              {analysis.topVendors.map((v, idx) => (
                <li key={v.vendor} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-[14px]">
                    <span className="font-semibold text-ink truncate">
                      {idx + 1}. {v.vendor}
                    </span>
                    <span className="amount-wide text-ink shrink-0">
                      {formatCurrency(v.grossAmount, analysis.currency)}
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-paper overflow-hidden">
                    <div
                      className="h-full rounded-full bg-carbon"
                      style={{ width: `${Math.max(5, Math.min(100, v.shareOfGross))}%` }}
                    />
                  </div>
                  <p className="text-[12px] text-muted figures">
                    {v.receiptCount} receipt{v.receiptCount === 1 ? '' : 's'} · {v.shareOfGross.toFixed(0)}% of spend ·{' '}
                    {formatCurrency(v.deductibleAmount, analysis.currency)} deductible
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* 4. Country-Specific Tax Insights & Optimization */}
      <section className="space-y-2.5" aria-labelledby="analysis-insights-heading">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="analysis-insights-heading" className="text-[16px] font-bold text-ink">
            IRS Schedule C Tax Insights
          </h2>
          <span className="text-[12px] text-muted">{countryCfg.formShortName}</span>
        </div>

        {analysis.insights.length === 0 ? (
          <div className="rounded-2xl bg-slip border border-rule p-4 text-[14px] text-ink-soft">
            Your confirmed receipts look clean under {countryCfg.name} rules ({countryCfg.formShortName}).
          </div>
        ) : (
          <ul className="space-y-2.5">
            {analysis.insights.map((item) => {
              const boxClass =
                item.tone === 'savings'
                  ? 'bg-sage-wash border-emerald-200'
                  : item.tone === 'review'
                    ? 'bg-hi/30 border-amber-300'
                    : item.tone === 'alert'
                      ? 'bg-dupe border-rose-200'
                      : 'bg-slip border-rule';
              const Icon =
                item.tone === 'alert'
                  ? AlertTriangle
                  : item.tone === 'savings'
                    ? PiggyBank
                    : Lightbulb;
              const iconColor =
                item.tone === 'alert'
                  ? 'text-dupe-ink'
                  : item.tone === 'savings'
                    ? 'text-sage-deep'
                    : item.tone === 'review'
                      ? 'text-hi-deep'
                      : 'text-carbon';

              const runAction = () => {
                if (item.action === 'review') onOpenReview();
                else if (item.action === 'mileage') onOpenMileage?.();
                else if (item.action === 'settings') onOpenSettings?.();
              };

              return (
                <li key={item.id} className={`rounded-2xl border p-3.5 flex items-start gap-3 ${boxClass}`}>
                  <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-[14px] font-bold text-ink">{item.title}</p>
                    <p className="text-[13px] text-ink-soft mt-0.5 leading-snug">{item.detail}</p>
                    {item.action && item.actionLabel && (
                      <button
                        type="button"
                        onClick={runAction}
                        className="mt-2 inline-flex items-center gap-1 min-h-[36px] text-[13px] font-bold text-carbon hover:underline cursor-pointer"
                      >
                        {item.actionLabel}
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
