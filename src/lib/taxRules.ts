/**
 * Central tax rules that more than one screen depends on. Keeping them here means the
 * capture form, review inbox, dashboard and every export agree on the same numbers.
 */
import type {
  EquipmentTreatment,
  MileageLogEntry,
  Receipt,
  TaxCategory,
  UserProfile,
  VehicleCostType,
  VehicleDeductionMethod,
} from '../types/receipt';

import { getCountryTaxConfig, normalizeCountryCode } from './countryTaxRules';

/** Treas. Reg. §1.263(a)-1(f) de minimis safe harbor limit for US taxpayers without an AFS. */
export const DE_MINIMIS_LIMIT = 2500;

/** First-year rate for US 5-year MACRS property, half-year convention (computers, cameras, etc.). */
export const MACRS_5YR_FIRST_YEAR_PERCENT = 20;

export const EQUIPMENT_TREATMENT_LABELS: Record<Exclude<EquipmentTreatment, 'none'>, string> = {
  de_minimis: 'Expense now ($2,500 de minimis safe harbor)',
  section_179: 'Section 179 expensing (Form 4562)',
  bonus: 'Bonus depreciation (Form 4562)',
  depreciate: 'Regular depreciation over 5 years (MACRS)',
};

export function getEquipmentTreatmentLabel(
  treatment: Exclude<EquipmentTreatment, 'none'>,
  country?: string
): string {
  const cfg = getCountryTaxConfig(country);
  if (treatment === 'de_minimis') return cfg.instantExpenseLabel;
  if (cfg.code === 'US') return EQUIPMENT_TREATMENT_LABELS[treatment];
  if (treatment === 'depreciate') {
    return `Capital depreciation / allowance (${cfg.depreciationFirstYearPercent}% Year 1)`;
  }
  if (treatment === 'section_179') return 'Accelerated first-year write-off';
  return 'Special first-year allowance';
}

export function getEquipmentThreshold(country?: string): number {
  return getCountryTaxConfig(country).equipmentThreshold;
}

/**
 * Which equipment choices are legal for a given item cost and country.
 * Instant write-off / de minimis is only offered at or below the country's threshold.
 */
export function equipmentTreatmentOptions(
  itemCost: number,
  country?: string
): Exclude<EquipmentTreatment, 'none'>[] {
  const code = normalizeCountryCode(country);
  const limit = getEquipmentThreshold(code);
  if (code === 'US') {
    if (itemCost > limit) return ['section_179', 'bonus', 'depreciate'];
    return ['de_minimis', 'section_179', 'depreciate'];
  }
  if (itemCost > limit) return ['depreciate'];
  return ['de_minimis', 'depreciate'];
}

export function defaultEquipmentTreatment(itemCost: number, country?: string): EquipmentTreatment {
  const code = normalizeCountryCode(country);
  const limit = getEquipmentThreshold(code);
  if (itemCost <= limit) return 'de_minimis';
  return code === 'US' ? 'section_179' : 'depreciate';
}

/** Keeps a stored treatment valid for the item's cost and country. */
export function coerceEquipmentTreatment(
  treatment: EquipmentTreatment | undefined,
  itemCost: number,
  country?: string
): EquipmentTreatment {
  if (!treatment || treatment === 'none') return defaultEquipmentTreatment(itemCost, country);
  return (equipmentTreatmentOptions(itemCost, country) as EquipmentTreatment[]).includes(treatment)
    ? treatment
    : 'none';
}

/** Share of the cost deducted this year for equipment, before business-use %. */
export function equipmentFirstYearPercent(treatment: EquipmentTreatment, country?: string): number {
  if (treatment === 'depreciate') {
    return getCountryTaxConfig(country).depreciationFirstYearPercent;
  }
  return 100;
}

/** Categories whose deductible % simply equals the business-use %. */
export function usesBusinessUsePercent(category: TaxCategory): boolean {
  return (
    category === 'Vehicle & Mileage' ||
    category === 'Home Office & Utilities' ||
    category === 'Equipment & Hardware'
  );
}

/** Business-use % a new receipt in this category should start with, from the user's saved settings. */
export function defaultBusinessUsePercent(
  category: TaxCategory,
  profile: Pick<UserProfile, 'homeOfficeBusinessUsePercent' | 'vehicleBusinessUsePercent'> | null | undefined
): number {
  if (category === 'Home Office & Utilities') return clampPct(profile?.homeOfficeBusinessUsePercent ?? 25);
  if (category === 'Vehicle & Mileage') return clampPct(profile?.vehicleBusinessUsePercent ?? 100);
  if (category === 'Entertainment') return 0;
  return 100;
}

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
}

const PARKING_TOLL_PATTERN =
  /\b(park(ing)?|garage|meter|toll|tolls|e-?z ?pass|fastrak|sunpass|turnpike|parkmobile|spothero|laz|impark)\b/i;

/** Parking and tolls stay deductible under the standard mileage rate; fuel, repairs, insurance do not. */
export function guessVehicleCostType(vendor: string, lineItems = '', notes = ''): VehicleCostType {
  return PARKING_TOLL_PATTERN.test(`${vendor} ${lineItems} ${notes}`) ? 'parking_tolls' : 'operating';
}

export function vehicleCostTypeOf(r: Pick<Receipt, 'vehicleCostType' | 'vendor' | 'lineItemsSummary' | 'notes'>): VehicleCostType {
  if (r.vehicleCostType === 'parking_tolls' || r.vehicleCostType === 'operating') return r.vehicleCostType;
  return guessVehicleCostType(r.vendor, r.lineItemsSummary, r.notes);
}

/**
 * The vehicle method that totals should use. When the user hasn't chosen yet, we pick the one
 * their records point to (a mileage log means standard mileage) so line 9 is never counted twice.
 */
export function effectiveVehicleMethod(
  chosen: VehicleDeductionMethod | undefined,
  mileageLogs: MileageLogEntry[]
): Exclude<VehicleDeductionMethod, 'unset'> {
  if (chosen === 'mileage' || chosen === 'actual') return chosen;
  return mileageLogs.some((m) => !m.isSample) ? 'mileage' : 'actual';
}

export interface VehicleAdjustedReceipt extends Receipt {
  /** Set when the receipt is kept for records but drops out of line 9 under the standard mileage rate. */
  excludedByMileageMethod?: boolean;
}

/**
 * Applies the vehicle election to the data every total is built from:
 *  - Standard mileage: mileage log counts; fuel/repairs/insurance receipts drop to $0; parking & tolls stay.
 *  - Actual expenses: vehicle receipts count; mileage-log dollar amounts do not (the log still proves business use %).
 */
export function applyVehicleMethod(
  receipts: Receipt[],
  mileageLogs: MileageLogEntry[],
  chosen: VehicleDeductionMethod | undefined
): { receipts: VehicleAdjustedReceipt[]; countedMileageLogs: MileageLogEntry[]; method: 'mileage' | 'actual' } {
  const method = effectiveVehicleMethod(chosen, mileageLogs);
  const adjusted = receipts.map((r): VehicleAdjustedReceipt => {
    if (method !== 'mileage' || r.category !== 'Vehicle & Mileage') return r;
    if (vehicleCostTypeOf(r) === 'parking_tolls') return r;
    return { ...r, deductibleAmount: 0, excludedByMileageMethod: true };
  });
  return {
    receipts: adjusted,
    countedMileageLogs: method === 'mileage' ? mileageLogs : [],
    method,
  };
}

/** Schedule C line a receipt actually lands on (de minimis equipment is expensed as supplies, line 22). */
export function reportingCategory(r: Pick<Receipt, 'category' | 'equipmentTreatment'>): TaxCategory {
  if (r.category === 'Equipment & Hardware' && r.equipmentTreatment === 'de_minimis') {
    return 'Supplies & Materials';
  }
  return r.category;
}
