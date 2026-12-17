import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MonthlySummary } from '../types/receipt';
import { formatCurrency } from '../lib/exportReports';

interface MonthlySummaryChartProps {
  months: MonthlySummary[];
  currency: string;
  selectedMonth: number | null;
  onSelectMonth: (month: number | null) => void;
}

type ChartMode = 'monthly' | 'cumulative';

export function MonthlySummaryChart({
  months,
  currency,
  selectedMonth,
  onSelectMonth,
}: MonthlySummaryChartProps) {
  const [chartMode, setChartMode] = useState<ChartMode>('monthly');

  const chartData = useMemo(() => {
    let runningGross = 0;
    let runningDeductible = 0;
    return months.map((m) => {
      runningGross = Math.round((runningGross + m.grossAmount) * 100) / 100;
      runningDeductible = Math.round((runningDeductible + m.deductibleAmount) * 100) / 100;
      return {
        ...m,
        cumulativeGross: runningGross,
        cumulativeDeductible: runningDeductible,
      };
    });
  }, [months]);

  const currencySymbol = useMemo(() => {
    try {
      const parts = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: currency || 'USD',
      }).formatToParts(0);
      return parts.find((p) => p.type === 'currency')?.value ?? '$';
    } catch {
      return '$';
    }
  }, [currency]);

  const formatYAxis = (value: number) => {
    if (value === 0) return `${currencySymbol}0`;
    if (value >= 1000) return `${currencySymbol}${(value / 1000).toFixed(value % 1000 === 0 ? 0 : 1)}k`;
    return `${currencySymbol}${value}`;
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col h-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {chartMode === 'monthly'
              ? 'Monthly Expense & Deduction Cashflow'
              : 'Cumulative Year-to-Date Deductions'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {chartMode === 'monthly'
              ? 'Click any month column to filter KPIs and receipts.'
              : 'Running total of gross expenses versus tax-deductible write-offs.'}
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto">
          {selectedMonth !== null && (
            <button
              type="button"
              onClick={() => onSelectMonth(null)}
              className="text-xs font-medium text-slate-900 underline underline-offset-4 hover:text-slate-600 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset Month
            </button>
          )}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setChartMode('monthly')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartMode === 'monthly'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setChartMode('cumulative')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                chartMode === 'cumulative'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cumulative YTD
            </button>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs text-slate-600">
        <div className="flex items-center gap-5">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" aria-hidden="true" />
            <span>Deductible</span>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-xs inline-block ${
                chartMode === 'monthly' ? 'bg-blue-200' : 'bg-blue-600'
              }`}
              aria-hidden="true"
            />
            <span>
              {chartMode === 'monthly' ? 'Non-deductible' : 'Gross Spend'}
            </span>
          </div>
        </div>
        {selectedMonth !== null && (
          <span className="font-medium text-slate-900">
            Filtered: {months.find((m) => m.month === selectedMonth)?.label}
          </span>
        )}
      </div>

      <div className="w-full h-64 sm:h-72 mt-1">
        <ResponsiveContainer width="100%" height="100%">
          {chartMode === 'monthly' ? (
            <BarChart
              data={chartData}
              margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
              onClick={(state) => {
                if (state?.activeLabel) {
                  const found = chartData.find((m) => m.shortLabel === String(state.activeLabel));
                  if (found) {
                    onSelectMonth(selectedMonth === found.month ? null : found.month);
                  }
                }
              }}
            >
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="shortLabel"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#64748b', fontSize: 11 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickFormatter={formatYAxis}
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              />
              <Tooltip
                cursor={{ fill: '#f1f5f9' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const item = payload[0].payload as MonthlySummary;
                  return (
                    <div className="bg-slate-900 text-white rounded-lg px-3.5 py-2.5 text-xs shadow-lg border border-slate-800 space-y-1">
                      <div className="font-semibold text-white">
                        {item.label} · {item.receiptCount}{' '}
                        {item.receiptCount === 1 ? 'receipt' : 'receipts'}
                      </div>
                      <div className="flex items-center justify-between gap-6 font-mono tabular-nums text-slate-300">
                        <span>Gross</span>
                        <span>{formatCurrency(item.grossAmount, currency)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-6 font-mono tabular-nums text-emerald-400 font-medium">
                        <span>Deductible</span>
                        <span>{formatCurrency(item.deductibleAmount, currency)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-6 font-mono tabular-nums text-slate-300 pt-1 border-t border-slate-700">
                        <span>Est. Savings</span>
                        <span>{formatCurrency(item.estimatedSavings, currency)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="deductibleAmount"
                stackId="a"
                radius={[0, 0, 0, 0]}
                className="cursor-pointer"
              >
                {chartData.map((entry) => {
                  const isDimmed = selectedMonth !== null && selectedMonth !== entry.month;
                  return (
                    <Cell
                      key={`ded-${entry.month}`}
                      fill="#059669"
                      fillOpacity={isDimmed ? 0.3 : 1}
                    />
                  );
                })}
              </Bar>
              <Bar
                dataKey="nonDeductibleAmount"
                stackId="a"
                radius={[4, 4, 0, 0]}
                className="cursor-pointer"
              >
                {chartData.map((entry) => {
                  const isDimmed = selectedMonth !== null && selectedMonth !== entry.month;
                  return (
                    <Cell
                      key={`nonded-${entry.month}`}
                      fill="#bfdbfe"
                      fillOpacity={isDimmed ? 0.3 : 1}
                    />
                  );
                })}
              </Bar>
            </BarChart>
          ) : (
            <AreaChart
              data={chartData}
              margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
            >
              <defs>
                <linearGradient id="deductibleFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#059669" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="grossFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563eb" stopOpacity={0.16} />
                  <stop offset="95%" stopColor="#2563eb" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis
                dataKey="shortLabel"
                axisLine={false}
                tickLine={false}
                tick={{ fill: '#64748b', fontSize: 11 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickFormatter={formatYAxis}
                tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const item = payload[0].payload as MonthlySummary & {
                    cumulativeGross: number;
                    cumulativeDeductible: number;
                  };
                  return (
                    <div className="bg-slate-900 text-white rounded-lg px-3.5 py-2.5 text-xs shadow-lg border border-slate-800 space-y-1">
                      <div className="font-semibold">Through {item.label}</div>
                      <div className="flex items-center justify-between gap-6 font-mono tabular-nums text-slate-300">
                        <span>YTD Gross</span>
                        <span>{formatCurrency(item.cumulativeGross, currency)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-6 font-mono tabular-nums text-emerald-400 font-medium">
                        <span>YTD Deductible</span>
                        <span>{formatCurrency(item.cumulativeDeductible, currency)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="cumulativeGross"
                stroke="#2563eb"
                strokeWidth={2}
                fill="url(#grossFill)"
              />
              <Area
                type="monotone"
                dataKey="cumulativeDeductible"
                stroke="#059669"
                strokeWidth={2.5}
                fill="url(#deductibleFill)"
              />
            </AreaChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  );
}
