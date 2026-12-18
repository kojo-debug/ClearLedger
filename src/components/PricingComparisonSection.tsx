import { Check } from 'lucide-react';
import { KEPTHAT_PLANS, getPlanDisplayPrice, type KepThatPlan } from '../lib/pricingPlans';
import type { BillingCycle, PlanTier } from '../types/receipt';

interface PricingComparisonSectionProps {
  /** Kept for existing callers; both places that show pricing use the light look. */
  variant: 'dark' | 'light';
  billingCycle: BillingCycle;
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  currentPlanTier?: PlanTier;
  isBusyPlanId?: PlanTier | null;
  stripeConfigured?: boolean;
  onSelectPlan: (plan: KepThatPlan) => void;
}

/**
 * The three plans. Other apps' prices are deliberately not shown: they change without notice,
 * and a wrong price on our page is a liability. The plan for most 1099 work gets the blue outline
 * and the one solid blue button, so there's a single main action.
 */
export function PricingComparisonSection({
  billingCycle,
  onChangeBillingCycle,
  currentPlanTier,
  isBusyPlanId = null,
  onSelectPlan,
}: PricingComparisonSectionProps) {
  const cycleButton = (cycle: BillingCycle, label: string) => {
    const active = billingCycle === cycle;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={active}
        onClick={() => onChangeBillingCycle(cycle)}
        className={`min-h-[44px] px-4 rounded-lg text-[14px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
          active ? 'bg-slip text-ink shadow-[0_1px_2px_rgba(20,24,48,0.12)]' : 'text-ink-soft hover:text-ink'
        }`}
      >
        {label}
      </button>
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-ink [text-wrap:balance]">
            Free for 12 scans a month. $7.99 when you need more.
          </h2>
          <p className="text-[15px] leading-relaxed text-ink-soft [text-wrap:pretty]">
            Solo Pro gives you 250 scans a month and one file with every receipt photo for your accountant.
          </p>
        </div>

        <div role="radiogroup" aria-label="Billing" className="inline-flex items-center gap-1 p-1 rounded-xl bg-rule/60 self-start shrink-0">
          {cycleButton('monthly', 'Monthly')}
          {cycleButton('annual', 'Yearly, save 19%')}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {KEPTHAT_PLANS.map((plan) => {
          const price = getPlanDisplayPrice(plan, billingCycle);
          const isCurrent = currentPlanTier === plan.id;
          const isBusy = isBusyPlanId === plan.id;
          const main = Boolean(plan.recommended);

          let buttonLabel =
            plan.id === 'starter'
              ? currentPlanTier
                ? 'Switch to Starter'
                : 'Start free'
              : currentPlanTier
                ? `Switch to ${plan.name}`
                : `Get ${plan.name}`;
          if (isCurrent) buttonLabel = 'Your plan';
          else if (isBusy) buttonLabel = 'Connecting…';

          return (
            <div
              key={plan.id}
              className={`rounded-2xl bg-slip p-6 flex flex-col justify-between ${
                main ? 'border-2 border-carbon' : 'border border-rule'
              }`}
            >
              <div className="space-y-4">
                <div>
                  <h3 className="text-lg font-semibold text-ink">{plan.name}</h3>
                  <p className="text-[14px] mt-0.5 text-ink-soft">{plan.audience}</p>
                </div>

                <div className="pb-4 border-b border-rule">
                  <div className="flex items-baseline gap-1.5">
                    <span className="amount-wide text-3xl text-ink">${price.toFixed(price === 0 ? 0 : 2)}</span>
                    <span className="text-[14px] text-muted">a month</span>
                  </div>
                  <p className="text-[13px] mt-1 text-muted figures">
                    {plan.id === 'starter'
                      ? 'Free for good. No card needed.'
                      : billingCycle === 'annual'
                        ? `$${plan.annualTotal.toFixed(2)} billed once a year`
                        : `Or $${plan.annualMonthlyEquivalent.toFixed(2)} a month, billed yearly`}
                  </p>
                </div>

                <ul className="space-y-2.5">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-2.5 text-[14px] leading-snug text-ink-soft">
                      <Check className="w-4 h-4 text-sage shrink-0 mt-0.5" aria-hidden="true" />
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
                  className={`w-full min-h-[48px] px-4 text-[15px] font-semibold rounded-xl transition-colors cursor-pointer disabled:cursor-default ${
                    isCurrent
                      ? 'bg-sage-wash text-sage-ink'
                      : main
                        ? 'bg-carbon hover:bg-carbon-deep text-white disabled:opacity-60'
                        : 'border-[1.5px] border-rule bg-slip hover:bg-carbon-wash/50 text-ink disabled:opacity-60'
                  }`}
                >
                  {buttonLabel}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
