import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import type { CategorySummary } from '../types/receipt';
import { formatCurrency } from '../lib/exportReports';

interface CategoryDonutChartProps {
  year: number;
  currency: string;
  categories: CategorySummary[];
  onViewAll: () => void;
}

const SLICE_COLORS = [
  '#059669',
  '#2563eb',
  '#0891b2',
  '#4f46e5',
  '#d97706',
  '#64748b',
];

export function CategoryDonutChart({
  year,
  currency,
  categories,
  onViewAll,
}: CategoryDonutChartProps) {
  const active = categories.filter((c) => c.deductibleAmount > 0);
  const topFive = active.slice(0, 5);
  const otherTotal = active.slice(5).reduce((sum, c) => sum + c.deductibleAmount, 0);
  const otherCount = active.slice(5).reduce((sum, c) => sum + c.receiptCount, 0);
  const totalDeductible = active.reduce((sum, c) => sum + c.deductibleAmount, 0);

  const chartSlices = [
    ...topFive.map((c) => ({
      name: c.category,
      value: c.deductibleAmount,
      count: c.receiptCount,
      share: c.shareOfDeductible,
    })),
    ...(otherTotal > 0
      ? [
          {
            name: 'Other Categories',
            value: Math.round(otherTotal * 100) / 100,
            count: otherCount,
            share:
              totalDeductible > 0
                ? Math.round((otherTotal / totalDeductible) * 1000) / 10
                : 0,
          },
        ]
      : []),
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col h-full">
      <div className="flex items-center justify-between pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Deduction Mix</h2>
          <p className="text-xs text-slate-500 mt-0.5">{year} top categories</p>
        </div>
        <button
          type="button"
          onClick={onViewAll}
          className="text-xs font-medium text-emerald-700 hover:text-emerald-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          View lines ↓
        </button>
      </div>

      {chartSlices.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-12 text-xs text-slate-400">
          No deductible expenses for {year} yet.
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-between pt-3">
          <div className="relative h-44 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartSlices}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={72}
                  paddingAngle={2}
                  stroke="none"
                >
                  {chartSlices.map((entry, idx) => (
                    <Cell
                      key={entry.name}
                      fill={SLICE_COLORS[idx % SLICE_COLORS.length]}
                    />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active: isActive, payload }) => {
                    if (!isActive || !payload?.length) return null;
                    const item = payload[0].payload as {
                      name: string;
                      value: number;
                      share: number;
                    };
                    return (
                      <div className="bg-slate-900 text-white rounded-lg px-3 py-2 text-xs shadow-lg">
                        <div className="font-medium">{item.name}</div>
                        <div className="font-mono tabular-nums text-emerald-400 mt-0.5">
                          {formatCurrency(item.value, currency)} ({item.share.toFixed(1)}%)
                        </div>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[10px] text-slate-400">Deductible</span>
              <span className="text-sm font-semibold font-mono tabular-nums text-slate-900">
                {formatCurrency(totalDeductible, currency)}
              </span>
            </div>
          </div>

          <div className="divide-y divide-slate-100 mt-2">
            {chartSlices.map((slice, idx) => (
              <div key={slice.name} className="py-2 flex items-center justify-between text-xs gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: SLICE_COLORS[idx % SLICE_COLORS.length] }}
                    aria-hidden="true"
                  />
                  <span className="text-slate-700 truncate">{slice.name}</span>
                </div>
                <div className="flex items-center gap-2 font-mono tabular-nums shrink-0">
                  <span className="text-slate-900 font-medium">
                    {formatCurrency(slice.value, currency)}
                  </span>
                  <span className="text-slate-400 w-10 text-right">
                    {slice.share.toFixed(0)}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
