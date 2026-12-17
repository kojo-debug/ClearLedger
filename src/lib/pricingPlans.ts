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
    audience: 'For freelancers testing receipt capture & Schedule C sorting',
    monthlyPrice: 0,
    annualMonthlyEquivalent: 0,
    annualTotal: 0,
    ocrLimitPerMonth: 12,
    annualSavingsVsAvgCompetitor: 240,
    estimatedAiAndCloudCostPerMonth: 0.04,
    features: [
      '12 AI OCR receipt scans / month',
      'Unlimited manual entries & Firebase Cloud Storage photo backup',
      'Mobile Quick Capture & Needs Review inbox workflow',
      'Monthly & yearly Schedule C reports, CSV exports, mileage log & offline PWA support',
    ],
  },
  {
    id: 'solo_pro',
    name: 'Solo Pro',
    audience: 'For 1099 contractors, consultants & sole proprietors',
    monthlyPrice: 7.99,
    annualMonthlyEquivalent: 6.49,
    annualTotal: 77.88,
    ocrLimitPerMonth: 250,
    recommended: true,
    annualSavingsVsAvgCompetitor: 144,
    estimatedAiAndCloudCostPerMonth: 0.38,
    features: [
      '250 AI OCR receipt scans / month with line-item, tip & FX extraction',
      'One-click "Send to My CPA" HTML package with all receipt images',
      'Schedule C Lines 8–30 + Part V / 27b mapping & 1099-NEC $2,000+ tracker',
      'Equipment rules (de minimis up to $2,500, Section 179 above), hotel bill split & duplicate alerts',
    ],
  },
  {
    id: 'business',
    name: 'Business & CPA',
    audience: 'For high-volume solo practices & receipt-heavy operators',
    monthlyPrice: 19.99,
    annualMonthlyEquivalent: 15.99,
    annualTotal: 191.88,
    ocrLimitPerMonth: 1000,
    annualSavingsVsAvgCompetitor: 192,
    estimatedAiAndCloudCostPerMonth: 1.15,
    features: [
      '1,000 AI OCR receipt scans / month with full cloud photo storage',
      'Full-year & monthly JSON cloud archive alongside Schedule C CSV exports',
      'Shareable CPA review bundle with open questions & embedded images',
      'Live ECB foreign currency conversion & 2026 split-rate mileage logs',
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
    annualEquivalentMonthly: 6.49,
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
  const found = KEPTHAT_PLANS.find((p) => p.id === tier);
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
  summary_csv: 'business',
  json_backup: 'business',
};

const TIER_RANK: Record<PlanTier, number> = { starter: 0, solo_pro: 1, business: 2 };

/** Which plan a feature needs, matching what the pricing cards promise. */
export function requiredPlanFor(feature: PaidFeature): KepThatPlan {
  return getPlanById(FEATURE_MIN_TIER[feature]);
}

export function planAllows(tier: PlanTier | undefined, feature: PaidFeature): boolean {
  return TIER_RANK[tier ?? 'starter'] >= TIER_RANK[FEATURE_MIN_TIER[feature]];
}
