import {
  normalizeTaxCategory,
  type MileageLogEntry,
  type MonthlySummary,
  type Receipt,
  type TaxCategory,
  type UserProfile,
} from '../types/receipt';
import {
  computeCategorySummaries,
  computeMonthlySummaries,
  filterMileageByPeriod,
  filterReceiptsByPeriod,
  formatCurrency,
  getReceiptHomeGross,
  isValidExportMonth,
} from './exportReports';
import {
  getCountryTaxConfig,
  normalizeCountryCode,
  type TaxCountryCode,
} from './countryTaxRules';
import {
  applyVehicleMethod,
  getEquipmentThreshold,
  vehicleCostTypeOf,
} from './taxRules';
import { computeContractorSummaries, findPotentialDuplicates } from './cpaPackage';

export interface VendorSpendSummary {
  vendor: string;
  receiptCount: number;
  grossAmount: number;
  deductibleAmount: number;
  shareOfGross: number;
}

export interface TaxInsightItem {
  id: string;
  tone: 'savings' | 'review' | 'alert' | 'info';
  title: string;
  detail: string;
  action?: 'review' | 'mileage' | 'settings';
  actionLabel?: string;
}

export interface CategoryAnalysisItem {
  category: TaxCategory;
  taxLineCode: string;
  taxLineNumber: string;
  receiptCount: number;
  grossAmount: number;
  deductibleAmount: number;
  estimatedSavings: number;
  shareOfDeductible: number;
}

export interface ExpenseAnalysisResult {
  country: TaxCountryCode;
  currency: string;
  taxRatePercent: number;
  isSamplePreview: boolean;
  periodLabel: string;
  grossTotal: number;
  deductibleTotal: number;
  nonDeductibleTotal: number;
  deductionEfficiencyPercent: number;
  estimatedTaxSavings: number;
  confirmedCount: number;
  pendingCount: number;
  nonDeductibleCount: number;
  pendingGross: number;
  pendingDeductible: number;
  pendingSavings: number;
  averageReceipt: number;
  foreignCurrencyCount: number;
  mileageDistanceTotal: number;
  mileageRateTotal: number;
  actualVehicleTotal: number;
  recommendedVehicleMethod: 'mileage' | 'actual' | null;
  vehicleMethodDelta: number;
  monthlySeries: MonthlySummary[];
  peakMonth: MonthlySummary | null;
  activeMonthCount: number;
  monthlyAverageDeductible: number;
  latestMonthChangePercent: number | null;
  categories: CategoryAnalysisItem[];
  topVendors: VendorSpendSummary[];
  insights: TaxInsightItem[];
}

export function buildExpenseAnalysis(params: {
  receipts: Receipt[];
  mileageLogs: MileageLogEntry[];
  profile: UserProfile | null;
  year: number;
  month?: number | null;
}): ExpenseAnalysisResult {
  const { profile, year } = params;
  const activeMonth = isValidExportMonth(params.month) ? params.month : null;
  const country = normalizeCountryCode(profile?.country);
  const cfg = getCountryTaxConfig(country);
  const currency = profile?.currency || cfg.defaultCurrency;
  const taxRatePercent = profile?.defaultTaxRate ?? cfg.defaultTaxRate;
  const rate = Math.max(0, Math.min(100, taxRatePercent)) / 100;

  const nonSampleReceiptsAll = params.receipts.filter((r) => !r.isSample);
  const nonSampleMileageAll = params.mileageLogs.filter((m) => !m.isSample);
  const isSamplePreview =
    nonSampleReceiptsAll.length === 0 &&
    nonSampleMileageAll.length === 0 &&
    (params.receipts.some((r) => r.isSample) || params.mileageLogs.some((m) => m.isSample));

  const yearReceiptsPool = isSamplePreview ? params.receipts : nonSampleReceiptsAll;
  const yearMileagePool = isSamplePreview ? params.mileageLogs : nonSampleMileageAll;

  const scopedRawReceipts = filterReceiptsByPeriod(yearReceiptsPool, activeMonth);
  const scopedRawMileage = filterMileageByPeriod(yearMileagePool, activeMonth);

  const vehicleYear = applyVehicleMethod(yearReceiptsPool, yearMileagePool, profile?.vehicleDeductionMethod);
  const vehicleScoped = applyVehicleMethod(scopedRawReceipts, scopedRawMileage, profile?.vehicleDeductionMethod);

  const confirmed = vehicleScoped.receipts.filter((r) => r.status === 'verified');
  const pending = vehicleScoped.receipts.filter((r) => r.status === 'needs_review');
  const nonDeductible = vehicleScoped.receipts.filter((r) => r.status === 'non_deductible');

  const mileageDeductible = vehicleScoped.countedMileageLogs.reduce((s, m) => s + m.deductibleAmount, 0);
  const mileageDistanceTotal =
    Math.round(scopedRawMileage.reduce((s, m) => s + m.miles, 0) * 10) / 10;

  const grossReceipts = confirmed.reduce((s, r) => s + getReceiptHomeGross(r), 0);
  const grossTotal = Math.round((grossReceipts + mileageDeductible) * 100) / 100;
  const deductibleTotal =
    Math.round((confirmed.reduce((s, r) => s + r.deductibleAmount, 0) + mileageDeductible) * 100) / 100;
  const nonDeductibleTotal = Math.max(0, Math.round((grossTotal - deductibleTotal) * 100) / 100);
  const deductionEfficiencyPercent =
    grossTotal > 0 ? Math.min(100, Math.round((deductibleTotal / grossTotal) * 1000) / 10) : 0;
  const estimatedTaxSavings = Math.round(deductibleTotal * rate * 100) / 100;

  const pendingGross = Math.round(pending.reduce((s, r) => s + getReceiptHomeGross(r), 0) * 100) / 100;
  const pendingDeductible = Math.round(pending.reduce((s, r) => s + r.deductibleAmount, 0) * 100) / 100;
  const pendingSavings = Math.round(pendingDeductible * rate * 100) / 100;
  const averageReceipt = confirmed.length > 0 ? Math.round((grossReceipts / confirmed.length) * 100) / 100 : 0;

  const monthlySeries = computeMonthlySummaries(vehicleYear.receipts, taxRatePercent, {
    mileageLogs: vehicleYear.countedMileageLogs,
    excludeUnconfirmed: true,
    excludeSamples: !isSamplePreview,
  });

  const activeMonths = monthlySeries.filter((m) => m.deductibleAmount > 0 || m.grossAmount > 0);
  const peakMonth =
    activeMonths.length > 0
      ? activeMonths.reduce((best, m) => (m.deductibleAmount > best.deductibleAmount ? m : best), activeMonths[0])
      : null;
  const monthlyAverageDeductible =
    activeMonths.length > 0
      ? Math.round(
          (activeMonths.reduce((s, m) => s + m.deductibleAmount, 0) / activeMonths.length) * 100
        ) / 100
      : 0;

  let latestMonthChangePercent: number | null = null;
  if (activeMonths.length >= 2) {
    const prev = activeMonths[activeMonths.length - 2];
    const curr = activeMonths[activeMonths.length - 1];
    if (prev.deductibleAmount > 0) {
      latestMonthChangePercent = Math.round(
        ((curr.deductibleAmount - prev.deductibleAmount) / prev.deductibleAmount) * 100
      );
    }
  }

  const rawCategories = computeCategorySummaries(vehicleScoped.receipts, taxRatePercent, {
    mileageLogs: vehicleScoped.countedMileageLogs,
    excludeUnconfirmed: true,
    excludeSamples: !isSamplePreview,
    country,
  }).filter((c) => c.receiptCount > 0 || c.deductibleAmount > 0);

  const categories: CategoryAnalysisItem[] = rawCategories.map((c) => ({
    category: normalizeTaxCategory(c.category),
    taxLineCode: c.taxLineCode,
    taxLineNumber: c.taxLineNumber,
    receiptCount: c.receiptCount,
    grossAmount: c.grossAmount,
    deductibleAmount: c.deductibleAmount,
    estimatedSavings: c.estimatedSavings,
    shareOfDeductible: c.shareOfDeductible,
  }));

  // Top vendors by gross spend (confirmed receipts in period)
  const vendorMap = new Map<string, VendorSpendSummary>();
  for (const r of confirmed) {
    const label = (r.vendor || 'Unknown').trim();
    const key = label.toLowerCase();
    const gross = getReceiptHomeGross(r);
    const existing = vendorMap.get(key) ?? {
      vendor: label,
      receiptCount: 0,
      grossAmount: 0,
      deductibleAmount: 0,
      shareOfGross: 0,
    };
    existing.receiptCount += 1;
    existing.grossAmount += gross;
    existing.deductibleAmount += r.deductibleAmount;
    vendorMap.set(key, existing);
  }
  const topVendors = Array.from(vendorMap.values())
    .map((v) => ({
      ...v,
      grossAmount: Math.round(v.grossAmount * 100) / 100,
      deductibleAmount: Math.round(v.deductibleAmount * 100) / 100,
      shareOfGross:
        grossReceipts > 0 ? Math.round((v.grossAmount / grossReceipts) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.grossAmount - a.grossAmount)
    .slice(0, 5);

  // Vehicle method comparison (Standard distance rate vs. Actual vehicle costs)
  const parkingTollsTotal = scopedRawReceipts
    .filter((r) => r.status === 'verified' && normalizeTaxCategory(r.category) === 'Vehicle & Mileage' && vehicleCostTypeOf(r) === 'parking_tolls')
    .reduce((s, r) => s + r.deductibleAmount, 0);
  const mileageRateTotal =
    Math.round((scopedRawMileage.reduce((s, m) => s + m.deductibleAmount, 0) + parkingTollsTotal) * 100) / 100;
  const actualVehicleTotal =
    Math.round(
      scopedRawReceipts
        .filter((r) => r.status === 'verified' && normalizeTaxCategory(r.category) === 'Vehicle & Mileage')
        .reduce((s, r) => s + r.deductibleAmount, 0) * 100
    ) / 100;

  let recommendedVehicleMethod: 'mileage' | 'actual' | null = null;
  let vehicleMethodDelta = 0;
  if (mileageRateTotal > 0 || actualVehicleTotal > 0) {
    if (mileageRateTotal > actualVehicleTotal) {
      recommendedVehicleMethod = 'mileage';
      vehicleMethodDelta = Math.round((mileageRateTotal - actualVehicleTotal) * 100) / 100;
    } else if (actualVehicleTotal > mileageRateTotal) {
      recommendedVehicleMethod = 'actual';
      vehicleMethodDelta = Math.round((actualVehicleTotal - mileageRateTotal) * 100) / 100;
    }
  }

  const foreignCurrencyCount = confirmed.filter(
    (r) => r.currency && r.currency.toUpperCase() !== currency.toUpperCase()
  ).length;

  // Country-aware actionable insights
  const insights: TaxInsightItem[] = [];

  if (pending.length > 0 && pendingDeductible > 0) {
    insights.push({
      id: 'pending-savings',
      tone: 'review',
      title: `${formatCurrency(pendingSavings, currency)} in tax savings waiting for review`,
      detail: `${pending.length} unconfirmed receipt${pending.length === 1 ? '' : 's'} (${formatCurrency(pendingDeductible, currency)} deductible) won’t count toward your ${cfg.formShortName} report until confirmed.`,
      action: 'review',
      actionLabel: 'Check receipts',
    });
  }

  if (scopedRawMileage.length > 0 && actualVehicleTotal > 0 && vehicleMethodDelta > 1) {
    const betterLabel =
      recommendedVehicleMethod === 'mileage'
        ? `standard distance rate (${cfg.distanceUnit})`
        : 'actual vehicle expenses';
    insights.push({
      id: 'vehicle-comparison',
      tone: 'savings',
      title: `${betterLabel === 'actual vehicle expenses' ? 'Actual costs' : 'Distance rate'} leads by ${formatCurrency(vehicleMethodDelta, currency)}`,
      detail: `Distance rate (+ parking/tolls): ${formatCurrency(mileageRateTotal, currency)} vs. Actual receipts: ${formatCurrency(actualVehicleTotal, currency)}. Review your ${cfg.formShortName} vehicle method before filing.`,
      action: 'mileage',
      actionLabel: 'Open mileage log',
    });
  }

  const contractors = computeContractorSummaries(scopedRawReceipts, cfg.contractorThreshold);
  const flaggedContractors = contractors.filter((c) => c.requires1099Nec);
  if (flaggedContractors.length > 0) {
    const names = flaggedContractors.slice(0, 2).map((c) => c.contractorName).join(', ');
    insights.push({
      id: 'contractor-threshold',
      tone: 'alert',
      title: `${flaggedContractors.length} contractor${flaggedContractors.length === 1 ? '' : 's'} reached ${cfg.contractorFormName} threshold`,
      detail: `${names}${flaggedContractors.length > 2 ? ` +${flaggedContractors.length - 2} more` : ''} passed ${formatCurrency(cfg.contractorThreshold, cfg.defaultCurrency)}. Collect tax forms early.`,
    });
  }

  const eqThreshold = getEquipmentThreshold(country);
  const highEquipment = confirmed.filter(
    (r) =>
      normalizeTaxCategory(r.category) === 'Equipment & Hardware' &&
      getReceiptHomeGross(r) > eqThreshold &&
      r.equipmentTreatment === 'none'
  );
  if (highEquipment.length > 0) {
    insights.push({
      id: 'equipment-threshold',
      tone: 'alert',
      title: `${highEquipment.length} equipment item${highEquipment.length === 1 ? '' : 's'} over ${formatCurrency(eqThreshold, cfg.defaultCurrency)}`,
      detail: cfg.equipmentAboveThresholdNote,
      action: 'review',
      actionLabel: 'Review items',
    });
  }

  const mealTotal = categories.find((c) => c.category === 'Business Meals')?.grossAmount ?? 0;
  if (mealTotal > 0) {
    insights.push({
      id: 'country-meals-rule',
      tone: 'info',
      title: `IRS Business Meals deducted at ${cfg.mealsDeductiblePercent}%`,
      detail: cfg.mealsNote,
      action: 'settings',
      actionLabel: 'Tax settings',
    });
  }

  let duplicatePairs = 0;
  const seenPairs = new Set<string>();
  for (const r of scopedRawReceipts) {
    const matches = findPotentialDuplicates(
      { id: r.id, vendor: r.vendor, date: r.date, amount: r.amount, receiptNumber: r.receiptNumber },
      scopedRawReceipts
    );
    for (const m of matches) {
      const pair = [r.id, m.existingReceipt.id].sort().join(':');
      if (!seenPairs.has(pair)) {
        seenPairs.add(pair);
        duplicatePairs += 1;
      }
    }
  }
  if (duplicatePairs > 0) {
    insights.push({
      id: 'duplicate-check',
      tone: 'alert',
      title: `${duplicatePairs} possible duplicate receipt${duplicatePairs === 1 ? '' : 's'} spotted`,
      detail: 'Matching vendor, date, or receipt number found. Check duplicates so totals are not double-counted.',
      action: 'review',
      actionLabel: 'Check inbox',
    });
  }

  if (foreignCurrencyCount > 0) {
    insights.push({
      id: 'fx-exposure',
      tone: 'info',
      title: `${foreignCurrencyCount} foreign-currency receipt${foreignCurrencyCount === 1 ? '' : 's'} converted to ${currency}`,
      detail: 'Exchange rates are locked per transaction and included in your accountant pack.',
    });
  }

  const periodLabel = activeMonth
    ? `${monthlySeries[activeMonth - 1]?.label ?? ''} ${year}`
    : `${year}`;

  return {
    country,
    currency,
    taxRatePercent,
    isSamplePreview,
    periodLabel,
    grossTotal,
    deductibleTotal,
    nonDeductibleTotal,
    deductionEfficiencyPercent,
    estimatedTaxSavings,
    confirmedCount: confirmed.length,
    pendingCount: pending.length,
    nonDeductibleCount: nonDeductible.length,
    pendingGross,
    pendingDeductible,
    pendingSavings,
    averageReceipt,
    foreignCurrencyCount,
    mileageDistanceTotal,
    mileageRateTotal,
    actualVehicleTotal,
    recommendedVehicleMethod,
    vehicleMethodDelta,
    monthlySeries,
    peakMonth,
    activeMonthCount: activeMonths.length,
    monthlyAverageDeductible,
    latestMonthChangePercent,
    categories,
    topVendors,
    insights,
  };
}
