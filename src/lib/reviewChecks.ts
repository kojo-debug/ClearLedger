import type { Receipt, ReceiptFormValues } from '../types/receipt';
import { getCountryTaxConfig, normalizeCountryCode } from './countryTaxRules';
import { getEquipmentThreshold } from './taxRules';

export type ReviewField =
  | 'vendor'
  | 'amount'
  | 'date'
  | 'category'
  | 'businessPurpose'
  | 'mealAttendees'
  | 'equipmentTreatment'
  | 'inServiceDate'
  | 'vehicleCostType';

export interface ReviewIssue {
  field: ReviewField;
  message: string;
  /** Blocking issues prevent saving as verified (only unreadable vendor or zero total). */
  blocking: boolean;
}

type Checkable = Pick<
  ReceiptFormValues,
  | 'vendor'
  | 'amount'
  | 'date'
  | 'category'
  | 'businessPurpose'
  | 'mealAttendees'
  | 'equipmentTreatment'
  | 'inServiceDate'
  | 'vehicleCostType'
  | 'ocrConfidence'
  | 'status'
> & { convertedAmount?: number; exchangeRate?: number };

/**
 * Only truly missing core receipt data (vendor or positive total) blocks saving as verified.
 * Business purpose, meal attendees, and equipment choices are automatically inferred or optional.
 */
export function reviewIssues(r: Checkable, country?: string): ReviewIssue[] {
  const issues: ReviewIssue[] = [];
  if (r.status === 'non_deductible') return issues;
  const home = r.convertedAmount ?? (Number(r.amount) || 0) * (Number(r.exchangeRate) || 1);
  const code = normalizeCountryCode(country);
  const cfg = getCountryTaxConfig(code);
  const threshold = getEquipmentThreshold(code);

  if (!r.vendor?.trim() || r.vendor === 'Unreadable receipt' || r.vendor === 'Receipt photo') {
    issues.push({ field: 'vendor', message: 'Merchant name missing', blocking: true });
  }
  if (!(Number(r.amount) > 0)) {
    issues.push({ field: 'amount', message: 'Total amount missing', blocking: true });
  }
  if (r.category === 'Equipment & Hardware' && (!r.equipmentTreatment || r.equipmentTreatment === 'none')) {
    issues.push({
      field: 'equipmentTreatment',
      message:
        home > threshold
          ? code === 'US'
            ? 'Over $2,500: pick Section 179, bonus or depreciation'
            : `Over ${cfg.defaultCurrency} ${threshold.toLocaleString()}: select capital depreciation`
          : 'Pick how to deduct this equipment',
      blocking: false,
    });
  }
  if (r.ocrConfidence === 'low') {
    issues.push({ field: 'amount', message: 'Low photo clarity — verify total if needed', blocking: false });
  }
  return issues;
}

export function canConfirm(r: Checkable, country?: string): boolean {
  return !reviewIssues(r, country).some((i) => i.blocking);
}

export function receiptToCheckable(r: Receipt): Checkable {
  return r;
}
