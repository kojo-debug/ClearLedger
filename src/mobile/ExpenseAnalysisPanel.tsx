import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowRight, Lightbulb, PiggyBank } from 'lucide-react';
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

// The app's own colours only: emerald, carbon blue, teal, amber, slate. No purple or pink.
const CHART_PALETTE = ['#059669', '#2c34c9', '#0891b2', '#d97706', '#646a8c', '#047857'];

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

  // Round steps for the money scale ($0, $1k, $2k, $3k), never odd ones like $1.7k.
  const chartMax = Math.max(0, ...analysis.monthlySeries.map((m) => m.grossAmount));
  const chartTicks = niceTicks(chartMax);

  const hasData =
    analysis.grossTotal > 0 ||
    analysis.pendingCount > 0 ||
    analysis.monthlySeries.some((m) => m.grossAmount > 0);

  if (!hasData) {
    return (
      <div className="mt-4 slip rounded-t-2xl px-5 pt-6 text-center space-y-2">
        <p className="text-[17px] font-bold text-ink">Nothing spent in {analysis.periodLabel} yet</p>
        <p className="text-[14px] text-ink-soft max-w-[36ch] mx-auto leading-relaxed">
          Confirm a receipt or log a business trip and you’ll see where your money went, month by month.
        </p>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-5">
      {/* The headline numbers, written as plain sentences on a receipt slip like Home. */}
      <section aria-label="Spending summary" className="slip rounded-t-2xl px-5 pt-5">
        <dl className="space-y-3 text-[15px]">
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-soft">Tax you could save</dt>
            <dd className="amount-wide text-[20px] text-sage-deep">{formatCurrency(analysis.estimatedTaxSavings, analysis.currency)}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-soft">You can deduct</dt>
            <dd className="text-right">
              <span className="amount-wide text-[17px] text-ink">{Math.round(analysis.deductionEfficiencyPercent)}%</span>
              <span className="block text-[13px] text-muted figures">
                {formatCurrency(analysis.deductibleTotal, analysis.currency)} of {formatCurrency(analysis.grossTotal, analysis.currency)} spent
              </span>
            </dd>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-soft">Average receipt</dt>
            <dd className="text-right">
              <span className="amount-wide text-[17px] text-ink">{formatCurrency(analysis.averageReceipt, analysis.currency)}</span>
              <span className="block text-[13px] text-muted figures">
                {analysis.confirmedCount} confirmed{analysis.nonDeductibleCount > 0 ? `, ${analysis.nonDeductibleCount} personal` : ''}
              </span>
            </dd>
          </div>
        </dl>
        <p className="text-[12px] text-muted mt-3 figures">Tax saved is an estimate at your {analysis.taxRatePercent}% rate.</p>
        {analysis.pendingCount > 0 && (
          <button type="button" onClick={onOpenReview} className="mt-3 min-h-[44px] w-full text-left text-[14px] leading-snug cursor-pointer">
            <span className="hl font-semibold">
              {analysis.pendingCount} receipt{analysis.pendingCount === 1 ? '' : 's'} to check could save {formatCurrency(analysis.pendingSavings, analysis.currency)} more.
            </span>{' '}
            <span className="text-carbon font-semibold">Check {analysis.pendingCount === 1 ? 'it' : 'them'}</span>
          </button>
        )}
      </section>

      {/* 2. Monthly Trend Chart */}
      <section className="rounded-2xl bg-slip border border-rule p-4 space-y-3" aria-labelledby="analysis-trend-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 id="analysis-trend-heading" className="text-[16px] font-bold text-ink">
              Spending by month
            </h2>
            <p className="text-[13px] text-muted mt-0.5">
              {analysis.peakMonth
                ? `Your biggest month was ${analysis.peakMonth.label}, with ${formatCurrency(analysis.peakMonth.deductibleAmount, analysis.currency)} you can deduct.`
                : 'What you can and can’t deduct, month by month.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-[12px] text-ink-soft">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-sage inline-block" aria-hidden="true" />
            Deductible
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 inline-block" aria-hidden="true" />
            Not deductible
          </span>
          {selectedMonth !== null && onSelectMonth && (
            <button
              type="button"
              onClick={() => onSelectMonth(null)}
              className="ml-auto min-h-[44px] text-carbon font-semibold underline underline-offset-2 cursor-pointer"
            >
              Show all of {year}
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
                tick={{ fill: '#646a8c', fontSize: 10 }}
                interval={0}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#646a8c', fontSize: 10 }}
                ticks={chartTicks}
                domain={[0, chartTicks[chartTicks.length - 1]]}
                tickFormatter={(v: number) => {
                  const sym = formatCurrency(0, analysis.currency).replace(/[\d.,\s]+$/, '').replace(/[\d.,\s]+/, '');
                  if (v === 0) return `${sym}0`;
                  return v >= 1000 ? `${sym}${Number((v / 1000).toFixed(1))}k` : `${sym}${Math.round(v)}`;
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
                        You can deduct {formatCurrency(item.deductibleAmount, analysis.currency)}
                      </p>
                      <p className="figures text-slate-300">
                        Spent {formatCurrency(item.grossAmount, analysis.currency)}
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
                    fill="#c2c6d8"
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
              Where your deductions went
            </h2>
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
                          {c.taxLineCode.replace(/^.*·\s*/, '')}, {c.receiptCount} {c.receiptCount === 1 ? 'item' : 'items'}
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
            <h2 id="analysis-vendors-heading" className="text-[16px] font-bold text-ink">
              Who you paid most
            </h2>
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
                    {v.receiptCount} receipt{v.receiptCount === 1 ? '' : 's'}, {v.shareOfGross.toFixed(0)}% of your spending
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
            Worth checking
          </h2>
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
                        className="mt-1 inline-flex items-center gap-1 min-h-[44px] text-[14px] font-semibold text-carbon hover:underline cursor-pointer"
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

/** Four evenly spaced round values from 0 that cover `max`, e.g. 2,799 gives 0, 1,000, 2,000, 3,000. */
function niceTicks(max: number): number[] {
  if (!(max > 0)) return [0, 1];
  const rough = max / 3;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((v) => v >= rough) ?? 10 * power;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Number(v.toFixed(2)));
  return ticks;
}
