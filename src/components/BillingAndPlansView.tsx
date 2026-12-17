import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, CreditCard, ShieldCheck, TrendingUp } from 'lucide-react';
import {
  CLEARLEDGER_PLANS,
  computeStripeFee,
  getCurrentUsageMonth,
  getPlanById,
  type ClearLedgerPlan,
} from '../lib/pricingPlans';
import type { BillingCycle, PlanTier, UserProfile } from '../types/receipt';
import { PricingComparisonSection } from './PricingComparisonSection';

interface BillingAndPlansViewProps {
  profile: UserProfile | null;
  stripeConfigured: boolean;
  billingNotice: { type: 'success' | 'error' | 'info'; message: string } | null;
  isBusyPlanId: PlanTier | null;
  onSelectPlan: (plan: ClearLedgerPlan, cycle: BillingCycle) => Promise<void>;
  onDismissNotice: () => void;
}

export function BillingAndPlansView({
  profile,
  stripeConfigured,
  billingNotice,
  isBusyPlanId,
  onSelectPlan,
  onDismissNotice,
}: BillingAndPlansViewProps) {
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(
    profile?.billingCycle === 'annual' ? 'annual' : 'monthly'
  );
  const [soloSubs, setSoloSubs] = useState(350);
  const [businessSubs, setBusinessSubs] = useState(65);

  const activeTier: PlanTier = profile?.planTier || 'starter';
  const activePlan = getPlanById(activeTier);
  const currentMonth = getCurrentUsageMonth();
  const scansUsed =
    profile?.ocrUsageMonth === currentMonth ? Math.max(0, profile?.ocrScansThisMonth ?? 0) : 0;
  const usagePct = Math.min(100, Math.round((scansUsed / activePlan.ocrLimitPerMonth) * 100));

  const economics = useMemo(() => {
    const soloPlan = getPlanById('solo_pro');
    const bizPlan = getPlanById('business');
    const soloPrice = billingCycle === 'annual' ? soloPlan.annualMonthlyEquivalent : soloPlan.monthlyPrice;
    const bizPrice = billingCycle === 'annual' ? bizPlan.annualMonthlyEquivalent : bizPlan.monthlyPrice;

    const grossRevenue = soloSubs * soloPrice + businessSubs * bizPrice;
    const stripeFees =
      soloSubs * computeStripeFee(soloPrice) + businessSubs * computeStripeFee(bizPrice);
    const aiCloudCost =
      soloSubs * soloPlan.estimatedAiAndCloudCostPerMonth +
      businessSubs * bizPlan.estimatedAiAndCloudCostPerMonth;
    const netProfit = Math.max(0, grossRevenue - stripeFees - aiCloudCost);
    const marginPct = grossRevenue > 0 ? Math.round((netProfit / grossRevenue) * 1000) / 10 : 0;

    return {
      grossRevenue,
      stripeFees,
      aiCloudCost,
      netProfit,
      marginPct,
      totalPaidSubs: soloSubs + businessSubs,
    };
  }, [soloSubs, businessSubs, billingCycle]);

  return (
    <div className="space-y-6">
      {/* Deep-Navy Active Plan & OCR Scan Usage Strip */}
      <div className="rounded-xl clearledger-3d-hero text-white border border-slate-800 px-5 sm:px-6 py-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-emerald-400">
              Subscription &amp; Monthly OCR Quota
            </div>
            <div className="text-xl font-semibold text-white">
              {activePlan.name} Plan
              <span className="mx-2 text-slate-600">·</span>
              <span className="font-mono tabular-nums text-emerald-400">
                ${(profile?.billingCycle === 'annual'
                  ? activePlan.annualMonthlyEquivalent
                  : activePlan.monthlyPrice
                ).toFixed(activePlan.monthlyPrice === 0 ? 0 : 2)}
                /mo
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {stripeConfigured
                ? 'Live Stripe Checkout connected · Payments verified on server before activating paid tiers.'
                : 'Sandbox preview active · Add STRIPE_SECRET_KEY in Settings → Secrets to accept live credit card payments.'}
            </p>
          </div>

          <div className="w-full lg:w-80 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">AI Receipt Scans ({currentMonth})</span>
              <span className="font-mono tabular-nums font-semibold text-white">
                {scansUsed} / {activePlan.ocrLimitPerMonth.toLocaleString()}
              </span>
            </div>
            <div className="w-full h-2.5 bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all ${
                  usagePct >= 90 ? 'bg-amber-400' : 'bg-emerald-500'
                }`}
                style={{ width: `${usagePct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>{Math.max(0, activePlan.ocrLimitPerMonth - scansUsed)} scans remaining</span>
              <span>Manual entries always unlimited</span>
            </div>
          </div>
        </div>
      </div>

      {/* Billing Status Notice */}
      {billingNotice && (
        <div
          className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 text-xs ${
            billingNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : billingNotice.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {billingNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            ) : billingNotice.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
            ) : (
              <CreditCard className="w-4 h-4 text-blue-700 shrink-0" />
            )}
            <span>{billingNotice.message}</span>
          </div>
          <button
            type="button"
            onClick={onDismissNotice}
            className="font-semibold underline underline-offset-2 shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Plans + Competitor Comparison Table */}
      <PricingComparisonSection
        variant="light"
        billingCycle={billingCycle}
        onChangeBillingCycle={setBillingCycle}
        currentPlanTier={activeTier}
        isBusyPlanId={isBusyPlanId}
        stripeConfigured={stripeConfigured}
        onSelectPlan={(plan) => void onSelectPlan(plan, billingCycle)}
      />

      {/* Owner Unit Economics & Profitability Estimator */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <TrendingUp className="w-4 h-4" />
              Unit Economics &amp; Margin Model
            </div>
            <h3 className="text-base font-semibold text-slate-900 mt-1">
              Why Kepthat Remains Highly Profitable at 60% Below Market Rates
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Gemini vision OCR (~$0.0015/receipt) and Firestore cost under $0.40/user/mo on Solo Pro, leaving ~89% net margin after Stripe fees.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            2.9% + $0.30 Stripe fee modeled
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
              <label htmlFor="sim-solo-subs">Solo Pro Subscribers ($7.99/mo)</label>
              <span className="font-mono tabular-nums text-slate-900">{soloSubs.toLocaleString()} users</span>
            </div>
            <input
              id="sim-solo-subs"
              type="range"
              min={0}
              max={2500}
              step={25}
              value={soloSubs}
              onChange={(e) => setSoloSubs(Number(e.target.value))}
              className="w-full accent-emerald-600 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-1.5">
              <label htmlFor="sim-biz-subs">Business &amp; CPA Subscribers ($19.99/mo)</label>
              <span className="font-mono tabular-nums text-slate-900">{businessSubs.toLocaleString()} teams</span>
            </div>
            <input
              id="sim-biz-subs"
              type="range"
              min={0}
              max={1000}
              step={10}
              value={businessSubs}
              onChange={(e) => setBusinessSubs(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-[11px] text-slate-500">Monthly Gross Revenue</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
              ${economics.grossRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
              {economics.totalPaidSubs.toLocaleString()} paid accounts
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-[11px] text-slate-500">Stripe Processing Fees</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-700 mt-1">
              -${economics.stripeFees.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">2.9% + $0.30 / transaction</div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4">
            <div className="text-[11px] text-slate-500">AI OCR &amp; Cloud Hosting</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-slate-700 mt-1">
              -${economics.aiCloudCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Est. Gemini Vision + Firestore</div>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="text-[11px] text-emerald-800 font-medium">Net Monthly Profit</div>
            <div className="text-xl font-semibold font-mono tabular-nums text-emerald-700 mt-1">
              ${economics.netProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-emerald-700 mt-0.5 font-mono tabular-nums">
              {economics.marginPct}% gross margin · ${(economics.netProfit * 12).toLocaleString(undefined, { maximumFractionDigits: 0 })}/yr
            </div>
          </div>
        </div>

        {/* Plan Quick-Reference Row */}
        <div className="text-[11px] text-slate-500 pt-1">
          Included benchmarks: {CLEARLEDGER_PLANS.map((p) => `${p.name} ($${p.monthlyPrice}/mo · ${p.ocrLimitPerMonth} OCR scans)`).join(' · ')}
        </div>
      </div>
    </div>
  );
}
