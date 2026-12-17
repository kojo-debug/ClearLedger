import type { BillingCycle, PlanTier } from '../types/receipt';

export interface ClearLedgerPlan {
  id: PlanTier;
  name: string;
  audience: string;
  monthlyPrice: number;
  annualMonthlyEquivalent: number;
  annualTotal: number;
  ocrLimitPerMonth: number;
  seats: number;
  recommended?: boolean;
  annualSavingsVsAvgCompetitor: number;
  estimatedAiAndCloudCostPerMonth: number;
  features: string[];
}

export const CLEARLEDGER_PLANS: ClearLedgerPlan[] = [
  {
    id: 'starter',
    name: 'Starter',
    audience: 'For freelancers testing receipt automation',
    monthlyPrice: 0,
    annualMonthlyEquivalent: 0,
    annualTotal: 0,
    ocrLimitPerMonth: 12,
    seats: 1,
    annualSavingsVsAvgCompetitor: 240,
    estimatedAiAndCloudCostPerMonth: 0.04,
    features: [
      '12 AI OCR receipt scans / month (6x QuickBooks free tier)',
      'Unlimited manual receipt entries & cloud storage',
      'Monthly cashflow bar chart & category pie chart',
      'Standard CSV receipt export & offline PWA access',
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
    seats: 1,
    recommended: true,
    annualSavingsVsAvgCompetitor: 144,
    estimatedAiAndCloudCostPerMonth: 0.38,
    features: [
      '250 AI OCR receipt scans / month with line-item extraction',
      'Schedule C PDF, CSV & JSON tax deduction packs',
      'Encrypted multi-year cloud archive & local receipt vault',
      'Custom marginal tax-rate savings modeling',
    ],
  },
  {
    id: 'business',
    name: 'Business & CPA',
    audience: 'For growing teams, LLCs & bookkeepers',
    monthlyPrice: 19.99,
    annualMonthlyEquivalent: 15.99,
    annualTotal: 191.88,
    ocrLimitPerMonth: 1000,
    seats: 5,
    annualSavingsVsAvgCompetitor: 192,
    estimatedAiAndCloudCostPerMonth: 1.15,
    features: [
      '1,000 AI OCR receipt scans / month across up to 5 seats',
      'Accountant-ready Schedule C & quarterly rollup bundles',
      'Multi-entity business profile & priority OCR queue',
      'Full JSON audit archive & batch verification workflow',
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
  multiSeatTeam: string;
  priceDifferenceNote: string;
  isClearLedger?: boolean;
}

export const COMPETITOR_BENCHMARKS: CompetitorBenchmark[] = [
  {
    name: 'Kepthat',
    tierLabel: 'Solo Pro / Business',
    monthlyPrice: 7.99,
    annualEquivalentMonthly: 6.49,
    monthlyScanLimit: '250 / mo (1,000 on Business)',
    scheduleCExports: 'Included (PDF, CSV, JSON)',
    multiSeatTeam: 'Up to 5 seats on $19.99/mo',
    priceDifferenceNote: 'Baseline — ~89% gross margin',
    isClearLedger: true,
  },
  {
    name: 'Shoeboxed',
    tierLabel: 'Starter / Pro',
    monthlyPrice: 9.0,
    annualEquivalentMonthly: 8.08,
    monthlyScanLimit: '50 / mo ($9) · 250 / mo ($29)',
    scheduleCExports: 'Included on $29/mo Pro',
    multiSeatTeam: 'Unlimited on paid plans',
    priceDifferenceNote: 'Kepthat saves $12–$252/yr',
  },
  {
    name: 'QuickBooks Solopreneur',
    tierLabel: 'Lite / Simple Start',
    monthlyPrice: 20.0,
    annualEquivalentMonthly: 20.0,
    monthlyScanLimit: '2 / mo Free · Unlimited ($20)',
    scheduleCExports: 'Schedule C checklist',
    multiSeatTeam: '1 user ($38/mo for accountant)',
    priceDifferenceNote: 'Kepthat saves $144/yr (60% less)',
  },
  {
    name: 'Keeper Tax',
    tierLabel: 'Deductions Only / Standard',
    monthlyPrice: 20.0,
    annualEquivalentMonthly: 16.58,
    monthlyScanLimit: 'Bank feed + receipt capture',
    scheduleCExports: 'Annual filing at $199/yr',
    multiSeatTeam: '1 user only',
    priceDifferenceNote: 'Kepthat saves $121–$144/yr',
  },
  {
    name: 'Dext Business',
    tierLabel: 'Business Base',
    monthlyPrice: 31.5,
    annualEquivalentMonthly: 25.21,
    monthlyScanLimit: '250 docs / mo base',
    scheduleCExports: 'Accounting sync & CSV',
    multiSeatTeam: 'Up to 5 users',
    priceDifferenceNote: 'Kepthat saves $224–$282/yr (74% less)',
  },
  {
    name: 'Expensify',
    tierLabel: 'Collect / Control',
    monthlyPrice: 9.0,
    annualEquivalentMonthly: 9.0,
    monthlyScanLimit: 'SmartScan ($5–$36/member)',
    scheduleCExports: 'Corporate expense reports',
    multiSeatTeam: 'Per-member billing ($5–$36/seat)',
    priceDifferenceNote: 'Flat team rate saves on 3+ seats',
  },
];

export function getPlanById(tier?: PlanTier | string): ClearLedgerPlan {
  const found = CLEARLEDGER_PLANS.find((p) => p.id === tier);
  return found ?? CLEARLEDGER_PLANS[0];
}

export function getCurrentUsageMonth(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function computeStripeFee(amountUsd: number): number {
  if (amountUsd <= 0) return 0;
  return Math.round((amountUsd * 0.029 + 0.3) * 100) / 100;
}

export function getPlanDisplayPrice(plan: ClearLedgerPlan, cycle: BillingCycle): number {
  return cycle === 'annual' ? plan.annualMonthlyEquivalent : plan.monthlyPrice;
}
