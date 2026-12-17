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
  /** Blocking issues must be fixed before a receipt can be confirmed. */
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
 * What still needs a human before a receipt can count. These drive the yellow highlighter
 * marks on the review slip and decide whether "Confirm" is enabled.
 */
export function reviewIssues(r: Checkable, country?: string): ReviewIssue[] {
  const issues: ReviewIssue[] = [];
  if (r.status === 'non_deductible') return issues;
  const home = r.convertedAmount ?? (Number(r.amount) || 0) * (Number(r.exchangeRate) || 1);
  const code = normalizeCountryCode(country);
  const cfg = getCountryTaxConfig(code);
  const threshold = getEquipmentThreshold(code);

  if (!r.vendor?.trim() || r.vendor === 'Unreadable receipt' || r.vendor === 'Receipt photo') {
    issues.push({ field: 'vendor', message: 'Who was this paid to?', blocking: true });
  }
  if (!(Number(r.amount) > 0)) {
    issues.push({ field: 'amount', message: 'Add the total paid', blocking: true });
  }
  if (!r.businessPurpose?.trim()) {
    issues.push({ field: 'businessPurpose', message: 'Say what it was for', blocking: true });
  }
  if (r.category === 'Business Meals' && !r.mealAttendees?.trim()) {
    issues.push({ field: 'mealAttendees', message: 'Who was at the meal?', blocking: true });
  }
  if (r.category === 'Equipment & Hardware') {
    if (!r.equipmentTreatment || r.equipmentTreatment === 'none') {
      issues.push({
        field: 'equipmentTreatment',
        message:
          home > threshold
            ? code === 'US'
              ? 'Over $2,500: pick Section 179, bonus or depreciation'
              : `Over ${cfg.defaultCurrency} ${threshold.toLocaleString()}: select capital depreciation`
            : 'Pick how to deduct this equipment',
        blocking: true,
      });
    } else if (r.equipmentTreatment !== 'de_minimis' && !r.inServiceDate) {
      issues.push({ field: 'inServiceDate', message: 'When did you start using it?', blocking: true });
    }
  }
  if (r.category === 'Vehicle & Mileage' && !r.vehicleCostType) {
    issues.push({ field: 'vehicleCostType', message: 'Fuel/repairs or parking/tolls?', blocking: false });
  }
  if (r.ocrConfidence === 'low') {
    issues.push({ field: 'amount', message: 'The scan was unsure. Check the numbers.', blocking: false });
    issues.push({ field: 'date', message: 'Check the date', blocking: false });
  }
  return issues;
}

export function canConfirm(r: Checkable, country?: string): boolean {
  return !reviewIssues(r, country).some((i) => i.blocking);
}

export function receiptToCheckable(r: Receipt): Checkable {
  return r;
}
