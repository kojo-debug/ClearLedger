import { useState } from 'react';
import { AlertCircle, CheckCircle2, CreditCard } from 'lucide-react';
import {
  KEPTHAT_PLANS,
  getCurrentUsageMonth,
  getPlanById,
  type KepThatPlan,
} from '../lib/pricingPlans';
import { KEPTHAT_DISCLAIMER } from '../lib/cpaPackage';
import type { BillingCycle, PlanTier, UserProfile } from '../types/receipt';
import { PricingComparisonSection } from './PricingComparisonSection';

interface BillingAndPlansViewProps {
  profile: UserProfile | null;
  stripeConfigured: boolean;
  billingNotice: { type: 'success' | 'error' | 'info'; message: string } | null;
  isBusyPlanId: PlanTier | null;
  onSelectPlan: (plan: KepThatPlan, cycle: BillingCycle) => Promise<void>;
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
    // Yearly is shown first, except to someone already paying monthly for a plan.
    profile?.billingCycle === 'monthly' && profile?.planTier && profile.planTier !== 'starter' ? 'monthly' : 'annual'
  );

  const activeTier: PlanTier = profile?.planTier || 'starter';
  const activePlan = getPlanById(activeTier);
  const currentMonth = getCurrentUsageMonth();
  const scansUsed =
    profile?.ocrUsageMonth === currentMonth ? Math.max(0, profile?.ocrScansThisMonth ?? 0) : 0;
  const usagePct = Math.min(100, Math.round((scansUsed / activePlan.ocrLimitPerMonth) * 100));

  return (
    <div className="space-y-6">
      <div className="rounded-xl kepthat-3d-hero text-white border border-slate-800 px-5 sm:px-6 py-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-emerald-400">
              Subscription &amp; Monthly OCR Quota (Synced via Stripe &amp; Firestore)
            </div>
            <div className="text-xl font-semibold text-white">
              {activePlan.name} Plan
              <span className="mx-2 text-slate-600">·</span>
              <span className="font-mono tabular-nums text-emerald-400">
                $
                {(profile?.billingCycle === 'annual'
                  ? activePlan.annualMonthlyEquivalent
                  : activePlan.monthlyPrice
                ).toFixed(activePlan.monthlyPrice === 0 ? 0 : 2)}
                /mo
              </span>
            </div>
            <p className="text-xs text-slate-400">
              {stripeConfigured
                ? 'Live Stripe Checkout connected · Plan status and monthly OCR scan limits persist in Firestore.'
                : 'Sandbox preview active · Add STRIPE_SECRET_KEY & STRIPE_WEBHOOK_SECRET in Secrets for live Stripe billing.'}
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

      <PricingComparisonSection
        variant="light"
        billingCycle={billingCycle}
        onChangeBillingCycle={setBillingCycle}
        currentPlanTier={activeTier}
        isBusyPlanId={isBusyPlanId}
        stripeConfigured={stripeConfigured}
        onSelectPlan={(plan) => void onSelectPlan(plan, billingCycle)}
      />

      <div className="bg-white border border-slate-200 rounded-xl p-4 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
        <span>
          Available tiers:{' '}
          {KEPTHAT_PLANS.map((p) => `${p.name} ($${p.monthlyPrice}/mo · ${p.ocrLimitPerMonth} OCR)`).join(' · ')}
        </span>
        <span>{KEPTHAT_DISCLAIMER}</span>
      </div>
    </div>
  );
}
