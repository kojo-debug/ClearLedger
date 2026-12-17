import { Check } from 'lucide-react';
import {
  COMPETITOR_BENCHMARKS,
  COMPETITOR_PRICES_CHECKED_DATE,
  KEPTHAT_PLANS,
  getPlanDisplayPrice,
  type KepThatPlan,
} from '../lib/pricingPlans';
import type { BillingCycle, PlanTier } from '../types/receipt';

interface PricingComparisonSectionProps {
  variant: 'dark' | 'light';
  billingCycle: BillingCycle;
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  currentPlanTier?: PlanTier;
  isBusyPlanId?: PlanTier | null;
  stripeConfigured?: boolean;
  onSelectPlan: (plan: KepThatPlan) => void;
}

export function PricingComparisonSection({
  variant,
  billingCycle,
  onChangeBillingCycle,
  currentPlanTier,
  isBusyPlanId = null,
  stripeConfigured = false,
  onSelectPlan,
}: PricingComparisonSectionProps) {
  const isDark = variant === 'dark';

  const headingText = isDark ? 'text-white' : 'text-slate-900';
  const mutedText = isDark ? 'text-[#94A3B8]' : 'text-slate-600';
  const subText = isDark ? 'text-slate-400' : 'text-slate-500';
  const cardSurface = isDark
    ? 'bg-slate-900/65 border-slate-800/90'
    : 'bg-white border-slate-200';
  const highlightSurface = isDark
    ? 'bg-slate-900/90 border-emerald-500/70'
    : 'bg-white border-emerald-600';
  const tableSurface = isDark
    ? 'bg-slate-900/55 border-slate-800/90'
    : 'bg-white border-slate-200';
  const tableHeadBg = isDark ? 'bg-slate-900/90 border-slate-800' : 'bg-slate-50 border-slate-200';
  const dividerColor = isDark ? 'divide-slate-800/80' : 'divide-slate-100';

  return (
    <div className="space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-medium tracking-[0.14em] uppercase text-emerald-500">
            Transparent Pricing &amp; Market Comparison
          </p>
          <h2 className={`text-2xl sm:text-3xl font-semibold tracking-tight [text-wrap:balance] ${headingText}`}>
            Simple solo pricing with built-in OCR &amp; CPA preparation packs.
          </h2>
          <p className={`text-sm leading-relaxed ${mutedText}`}>
            Start with 12 free AI receipt scans every month, or upgrade to Solo Pro ($7.99/mo) for
            250 scans, Cloud Storage photo backup, and one-click CPA review packages.
          </p>
        </div>

        <div
          className={`inline-flex items-center gap-1 p-1 rounded-lg border self-start shrink-0 ${
            isDark ? 'bg-slate-900 border-slate-800' : 'bg-slate-100 border-slate-200'
          }`}
          role="group"
          aria-label="Billing interval"
        >
          <button
            type="button"
            onClick={() => onChangeBillingCycle('monthly')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              billingCycle === 'monthly'
                ? isDark
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white text-slate-900 shadow-xs'
                : isDark
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => onChangeBillingCycle('annual')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              billingCycle === 'annual'
                ? isDark
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white text-slate-900 shadow-xs'
                : isDark
                  ? 'text-slate-300 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Annual · Save ~19%
          </button>
        </div>
      </div>

      {/* 3-Column KepThat Plan Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        {KEPTHAT_PLANS.map((plan) => {
          const price = getPlanDisplayPrice(plan, billingCycle);
          const isCurrent = currentPlanTier === plan.id;
          const isBusy = isBusyPlanId === plan.id;

          let buttonLabel =
            plan.id === 'starter'
              ? currentPlanTier
                ? 'Switch to Starter'
                : 'Start Free (12 Scans/mo)'
              : stripeConfigured
                ? `Upgrade to ${plan.name}`
                : currentPlanTier
                  ? `Select ${plan.name}`
                  : `Get ${plan.name}`;

          if (isCurrent) buttonLabel = 'Active Plan';
          else if (isBusy) buttonLabel = 'Connecting...';

          return (
            <div
              key={plan.id}
              className={`rounded-xl border p-6 flex flex-col justify-between transition-colors ${
                plan.recommended ? highlightSurface : cardSurface
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-3">
                  <div>
                    <h3 className={`text-lg font-semibold ${headingText}`}>{plan.name}</h3>
                    <p className={`text-xs mt-0.5 ${subText}`}>{plan.audience}</p>
                  </div>
                  {plan.recommended && (
                    <span className="text-[11px] font-semibold text-emerald-500 whitespace-nowrap shrink-0">
                      Most Popular
                    </span>
                  )}
                </div>

                <div className="pt-1 pb-3 border-b border-slate-500/15">
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-3xl font-semibold font-mono tabular-nums ${headingText}`}>
                      ${price.toFixed(price === 0 ? 0 : 2)}
                    </span>
                    <span className={`text-xs ${subText}`}>/ month</span>
                  </div>
                  <div className={`text-xs mt-1 font-mono tabular-nums ${subText}`}>
                    {plan.id === 'starter'
                      ? 'Free forever · No credit card required'
                      : billingCycle === 'annual'
                        ? `$${plan.annualTotal.toFixed(2)} billed yearly`
                        : `Or $${plan.annualMonthlyEquivalent.toFixed(2)}/mo billed annually`}
                  </div>
                </div>

                <div className={`text-xs font-medium ${isDark ? 'text-slate-200' : 'text-slate-800'}`}>
                  <span className="font-mono tabular-nums">{plan.ocrLimitPerMonth.toLocaleString()}</span>{' '}
                  AI OCR scans / month · 1 user account
                </div>

                <ul className="space-y-2.5 pt-1">
                  {plan.features.map((feature) => (
                    <li key={feature} className={`flex items-start gap-2.5 text-xs leading-relaxed ${mutedText}`}>
                      <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-6">
                <button
                  type="button"
                  disabled={isCurrent || isBusy}
                  onClick={() => onSelectPlan(plan)}
                  className={`w-full py-2.5 min-h-[44px] px-4 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-default ${
                    isCurrent
                      ? isDark
                        ? 'bg-slate-800 text-emerald-400 border border-slate-700'
                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : plan.recommended
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : isDark
                          ? 'bg-slate-800 hover:bg-slate-700 text-white border border-slate-700'
                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                  }`}
                >
                  {buttonLabel}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Competitor Comparison (Mobile Cards < md + Desktop Table >= md) */}
      <div className={`rounded-xl border overflow-hidden ${tableSurface}`}>
        <div
          className={`px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${
            isDark ? 'border-slate-800' : 'border-slate-200'
          }`}
        >
          <div>
            <h3 className={`text-base font-semibold ${headingText}`}>
              How KepThat Compares Against Receipt &amp; Tax Apps
            </h3>
            <p className={`text-xs mt-0.5 ${subText}`}>
              Prices checked on {COMPETITOR_PRICES_CHECKED_DATE}. Features reflect published solo &amp; entry tiers.
            </p>
          </div>
          <div className="text-xs font-medium text-emerald-500 font-mono tabular-nums">
            KepThat Solo Pro: $7.99/mo ($6.49/mo annual)
          </div>
        </div>

        {/* Mobile Cards (< md) */}
        <div className={`md:hidden divide-y ${dividerColor}`}>
          {COMPETITOR_BENCHMARKS.map((row) => (
            <div
              key={row.name}
              className={`p-4 space-y-1.5 ${
                row.isKepThat ? (isDark ? 'bg-emerald-950/35' : 'bg-emerald-50/70') : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className={`text-sm font-semibold ${row.isKepThat ? 'text-emerald-500' : headingText}`}>
                    {row.sourceUrl ? (
                      <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                        {row.name}
                      </a>
                    ) : (
                      row.name
                    )}
                  </div>
                  <div className={`text-[11px] ${subText}`}>{row.tierLabel}</div>
                </div>
                <div className={`text-sm font-mono tabular-nums font-semibold ${headingText}`}>
                  ${row.monthlyPrice.toFixed(2)}/mo
                </div>
              </div>
              <div className={`text-xs ${mutedText}`}>{row.seatInfo} · {row.monthlyScanLimit}</div>
              <div className={`text-xs ${mutedText}`}>{row.scheduleCExports}</div>
              <div className={`text-xs font-medium ${row.isKepThat ? 'text-emerald-500' : isDark ? 'text-blue-400' : 'text-blue-700'}`}>
                {row.priceDifferenceNote}
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className={`border-b text-[11px] font-medium ${tableHeadBg} ${subText}`}>
                <th className="py-3 px-6">Platform</th>
                <th className="py-3 px-4 text-right">Published Rate</th>
                <th className="py-3 px-4">Seats Included</th>
                <th className="py-3 px-4">Monthly Receipt Limit</th>
                <th className="py-3 px-4">Tax / Schedule C / Filing</th>
                <th className="py-3 px-6">Notes</th>
              </tr>
            </thead>
            <tbody className={`divide-y text-xs ${dividerColor}`}>
              {COMPETITOR_BENCHMARKS.map((row) => (
                <tr
                  key={row.name}
                  className={
                    row.isKepThat
                      ? isDark
                        ? 'bg-emerald-950/35'
                        : 'bg-emerald-50/70'
                      : isDark
                        ? 'hover:bg-slate-800/35'
                        : 'hover:bg-slate-50'
                  }
                >
                  <td className="py-3 px-6">
                    <div className={`font-semibold ${row.isKepThat ? 'text-emerald-500' : headingText}`}>
                      {row.sourceUrl ? (
                        <a href={row.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                          {row.name}
                        </a>
                      ) : (
                        row.name
                      )}
                    </div>
                    <div className={`text-[11px] ${subText}`}>{row.tierLabel}</div>
                  </td>
                  <td className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${headingText}`}>
                    ${row.monthlyPrice.toFixed(2)}/mo
                  </td>
                  <td className={`py-3 px-4 ${mutedText}`}>{row.seatInfo}</td>
                  <td className={`py-3 px-4 ${mutedText}`}>{row.monthlyScanLimit}</td>
                  <td className={`py-3 px-4 ${mutedText}`}>{row.scheduleCExports}</td>
                  <td
                    className={`py-3 px-6 font-medium ${
                      row.isKepThat ? 'text-emerald-500' : isDark ? 'text-blue-400' : 'text-blue-700'
                    }`}
                  >
                    {row.priceDifferenceNote}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
