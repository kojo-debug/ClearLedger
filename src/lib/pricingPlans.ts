import type { BillingCycle, PlanTier } from '../types/receipt';

export interface KepThatPlan {
  id: PlanTier;
  name: string;
  audience: string;
  monthlyPrice: number;
  annualMonthlyEquivalent: number;
  annualTotal: number;
  ocrLimitPerMonth: number;
  recommended?: boolean;
  annualSavingsVsAvgCompetitor: number;
  estimatedAiAndCloudCostPerMonth: number;
  features: string[];
}

export const COMPETITOR_PRICES_CHECKED_DATE = 'December 16, 2026';

export const KEPTHAT_PLANS: KepThatPlan[] = [
  {
    id: 'starter',
    name: 'Starter',
    audience: 'For freelancers trying KepThat out',
    monthlyPrice: 0,
    annualMonthlyEquivalent: 0,
    annualTotal: 0,
    ocrLimitPerMonth: 12,
    annualSavingsVsAvgCompetitor: 240,
    estimatedAiAndCloudCostPerMonth: 0.04,
    features: [
      '12 AI receipt scans a month',
      'Type in as many receipts as you like, with every photo backed up',
      'A Check screen that shows what each receipt is missing',
      'Monthly and yearly Schedule C reports, spreadsheets and a mileage log. Works offline.',
    ],
  },
  {
    id: 'solo_pro',
    name: 'Solo Pro',
    audience: 'For 1099 contractors, consultants and sole proprietors',
    monthlyPrice: 7.99,
    // $69 a year: a round number that saves $26.88 (28%) on twelve monthly payments.
    annualMonthlyEquivalent: 5.75,
    annualTotal: 69,
    ocrLimitPerMonth: 250,
    recommended: true,
    annualSavingsVsAvgCompetitor: 144,
    estimatedAiAndCloudCostPerMonth: 0.38,
    features: [
      '250 AI receipt scans a month that also read tips and foreign currencies',
      'Send your accountant one file with every receipt photo',
      'Every Schedule C line covered, plus a list of contractors you paid $2,000 or more',
      'Equipment rules, hotel bill splitting and duplicate alerts',
      'A full backup of your year and month by month spreadsheets',
    ],
  },
];

/**
 * Business & CPA is no longer sold (Dec 2026): new customers choose between Starter and Solo Pro.
 * It stays defined so anyone already paying for it keeps their 1,000 scans and sees their plan.
 */
export const RETIRED_PLANS: KepThatPlan[] = [
  {
    id: 'business',
    name: 'Business & CPA',
    audience: 'For busy solo practices with lots of receipts',
    monthlyPrice: 19.99,
    annualMonthlyEquivalent: 15.99,
    annualTotal: 191.88,
    ocrLimitPerMonth: 1000,
    annualSavingsVsAvgCompetitor: 192,
    estimatedAiAndCloudCostPerMonth: 1.15,
    features: [
      '1,000 AI receipt scans a month',
      'A full backup of your year to download, as well as spreadsheets',
      'A review file for your accountant with open questions and photos',
      'Foreign receipts converted at that day’s rate, and mileage at the IRS rate',
    ],
  },
];

export interface CompetitorBenchmark {
  name: string;
  tierLabel: string;
  monthlyPrice: number;
  annualEquivalentMonthly: number;
  monthlyScanLimit: string;
  scheduleCExports: string;
  seatInfo: string;
  priceDifferenceNote: string;
  sourceUrl?: string;
  isKepThat?: boolean;
}

export const COMPETITOR_BENCHMARKS: CompetitorBenchmark[] = [
  {
    name: 'KepThat',
    tierLabel: 'Solo Pro / Business & CPA',
    monthlyPrice: 7.99,
    annualEquivalentMonthly: 5.75,
    monthlyScanLimit: '250 / mo (1,000 on Business)',
    scheduleCExports: 'Schedule C CSV, JSON & CPA Image Package',
    seatInfo: '1 user account',
    priceDifferenceNote: 'Baseline — transparent flat pricing',
    isKepThat: true,
  },
  {
    name: 'Shoeboxed',
    sourceUrl: 'https://www.shoeboxed.com/pricing',
    tierLabel: 'Starter ($9) / Pro ($29) / Plus ($79)',
    monthlyPrice: 29.0,
    annualEquivalentMonthly: 29.0,
    monthlyScanLimit: '50 / 250 / 1,000 docs per month',
    scheduleCExports: 'Expense reports & accounting exports',
    seatInfo: 'Varies by plan',
    priceDifferenceNote: 'Pro is $29/mo for 250 docs; KepThat Solo Pro is $7.99 for 250 scans',
  },
  {
    name: 'QuickBooks Online',
    sourceUrl: 'https://quickbooks.intuit.com/pricing/',
    tierLabel: 'Lite ($20) / Simple Start ($38)',
    monthlyPrice: 38.0,
    annualEquivalentMonthly: 38.0,
    monthlyScanLimit: 'Receipt capture included',
    scheduleCExports: 'Schedule C reports (Simple Start $38/mo)',
    seatInfo: '1 user (+ accountant access)',
    priceDifferenceNote: 'KepThat saves $144–$360/yr vs. QB plans',
  },
  {
    name: 'Keeper Tax',
    sourceUrl: 'https://www.keepertax.com/pricing',
    tierLabel: 'Deductions Only / Standard',
    monthlyPrice: 20.0,
    annualEquivalentMonthly: 16.58,
    monthlyScanLimit: 'Bank feed + receipt capture',
    scheduleCExports: 'Standard plan ($199/yr) includes tax filing',
    seatInfo: '1 user only',
    priceDifferenceNote: 'KepThat is $121–$144/yr less (prep tool, not filing)',
  },
  {
    name: 'Dext',
    sourceUrl: 'https://dext.com/us/pricing',
    tierLabel: 'Business Base',
    monthlyPrice: 31.5,
    annualEquivalentMonthly: 25.21,
    monthlyScanLimit: '250 docs / mo base',
    scheduleCExports: 'Accounting sync & CSV',
    seatInfo: '5 seats included',
    priceDifferenceNote: 'KepThat saves $224–$282/yr for solo operators',
  },
  {
    name: 'Expensify',
    sourceUrl: 'https://www.expensify.com/pricing',
    tierLabel: 'Collect ($5/member) / Control ($9/member)',
    monthlyPrice: 5.0,
    annualEquivalentMonthly: 5.0,
    monthlyScanLimit: 'SmartScan on paid Collect ($5/member)',
    scheduleCExports: 'Expense reports & accounting sync',
    seatInfo: 'Per-member billing ($5/member Collect)',
    priceDifferenceNote: 'Collect is $5/member; KepThat includes CPA bundle',
  },
];

export function getPlanById(tier?: PlanTier | string): KepThatPlan {
  const found = [...KEPTHAT_PLANS, ...RETIRED_PLANS].find((p) => p.id === tier);
  return found ?? KEPTHAT_PLANS[0];
}

export function getCurrentUsageMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function computeStripeFee(amountUsd: number): number {
  if (amountUsd <= 0) return 0;
  return Math.round((amountUsd * 0.029 + 0.3) * 100) / 100;
}

export function getPlanDisplayPrice(plan: KepThatPlan, cycle: BillingCycle): number {
  return cycle === 'annual' ? plan.annualMonthlyEquivalent : plan.monthlyPrice;
}

export type PaidFeature = 'cpa_package' | 'summary_csv' | 'json_backup';

const FEATURE_MIN_TIER: Record<PaidFeature, PlanTier> = {
  cpa_package: 'solo_pro',
  summary_csv: 'solo_pro',
  json_backup: 'solo_pro',
};

const TIER_RANK: Record<PlanTier, number> = { starter: 0, solo_pro: 1, business: 2 };

/** Which plan a feature needs, matching what the pricing cards promise. */
export function requiredPlanFor(feature: PaidFeature): KepThatPlan {
  return getPlanById(FEATURE_MIN_TIER[feature]);
}

export function planAllows(tier: PlanTier | undefined, feature: PaidFeature): boolean {
  return TIER_RANK[tier ?? 'starter'] >= TIER_RANK[FEATURE_MIN_TIER[feature]];
}
