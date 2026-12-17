import {
  coerceEquipmentTreatment,
  equipmentFirstYearPercent,
  guessVehicleCostType,
  usesBusinessUsePercent,
} from '../lib/taxRules';
import {
  getCountryMileageRateCents,
  getCountryTaxConfig,
  type TaxCountryCode,
} from '../lib/countryTaxRules';

export const TAX_CATEGORIES = [
  'Marketing & Advertising',
  'Vehicle & Mileage',
  'Commissions & Fees',
  'Contract Labor (1099)',
  'Equipment & Hardware',
  'Business Insurance',
  'Business Interest',
  'Legal & Professional Services',
  'Office Supplies',
  'Rent & Lease',
  'Repairs & Maintenance',
  'Supplies & Materials',
  'Taxes & Licenses',
  'Travel & Lodging',
  'Business Meals',
  'Wages & Payroll',
  'Software & Cloud',
  'Local Rides & Transit',
  'Education & Training',
  'Other Business Expense',
  'Home Office & Utilities',
  'Entertainment',
] as const;

export type TaxCategory = (typeof TAX_CATEGORIES)[number];

export type ReceiptStatus = 'verified' | 'needs_review' | 'non_deductible';
export type OcrConfidence = 'high' | 'medium' | 'low' | 'manual';
export type EquipmentTreatment = 'none' | 'de_minimis' | 'section_179' | 'bonus' | 'depreciate';
export type VehicleCostType = 'operating' | 'parking_tolls';
export type VehicleDeductionMethod = 'unset' | 'mileage' | 'actual';

export interface CategoryMeta {
  name: TaxCategory;
  taxLineCode: string;
  taxLineNumber: string;
  defaultDeductiblePercent: number;
  guidance: string;
}

export const CATEGORY_META: Record<TaxCategory, CategoryMeta> = {
  'Marketing & Advertising': {
    name: 'Marketing & Advertising',
    taxLineCode: 'Schedule C · Line 8',
    taxLineNumber: '8',
    defaultDeductiblePercent: 100,
    guidance: 'Online ads, print collateral, sponsorships, and promotional outreach.',
  },
  'Vehicle & Mileage': {
    name: 'Vehicle & Mileage',
    taxLineCode: 'Schedule C · Line 9',
    taxLineNumber: '9',
    defaultDeductiblePercent: 100,
    guidance: 'Standard mileage rate (plus parking and tolls) or actual fuel, repairs and insurance times business-use %. Never both.',
  },
  'Commissions & Fees': {
    name: 'Commissions & Fees',
    taxLineCode: 'Schedule C · Line 10',
    taxLineNumber: '10',
    defaultDeductiblePercent: 100,
    guidance: 'Payment processing fees, platform commissions, and referral fees.',
  },
  'Contract Labor (1099)': {
    name: 'Contract Labor (1099)',
    taxLineCode: 'Schedule C · Line 11',
    taxLineNumber: '11',
    defaultDeductiblePercent: 100,
    guidance: 'Independent contractors and freelancers (track payees >= $2,000 for 1099-NEC).',
  },
  'Equipment & Hardware': {
    name: 'Equipment & Hardware',
    taxLineCode: 'Schedule C · Line 13',
    taxLineNumber: '13',
    defaultDeductiblePercent: 100,
    guidance: 'Computers, monitors, cameras, and work gear. $2,500 or less can be expensed (de minimis, line 22); above that use Section 179, bonus or regular depreciation.',
  },
  'Business Insurance': {
    name: 'Business Insurance',
    taxLineCode: 'Schedule C · Line 15',
    taxLineNumber: '15',
    defaultDeductiblePercent: 100,
    guidance: 'General liability, E&O, cyber, and commercial business insurance.',
  },
  'Business Interest': {
    name: 'Business Interest',
    taxLineCode: 'Schedule C · Line 16',
    taxLineNumber: '16',
    defaultDeductiblePercent: 100,
    guidance: 'Business loan, line of credit, or commercial mortgage interest.',
  },
  'Legal & Professional Services': {
    name: 'Legal & Professional Services',
    taxLineCode: 'Schedule C · Line 17',
    taxLineNumber: '17',
    defaultDeductiblePercent: 100,
    guidance: 'CPA, tax preparation, legal counsel, and formal advisory fees.',
  },
  'Office Supplies': {
    name: 'Office Supplies',
    taxLineCode: 'Schedule C · Line 18',
    taxLineNumber: '18',
    defaultDeductiblePercent: 100,
    guidance: 'Stationery, postage, shipping labels, and workspace consumables.',
  },
  'Rent & Lease': {
    name: 'Rent & Lease',
    taxLineCode: 'Schedule C · Line 20',
    taxLineNumber: '20',
    defaultDeductiblePercent: 100,
    guidance: 'Coworking desk leases, studio rent, and leased equipment.',
  },
  'Repairs & Maintenance': {
    name: 'Repairs & Maintenance',
    taxLineCode: 'Schedule C · Line 21',
    taxLineNumber: '21',
    defaultDeductiblePercent: 100,
    guidance: 'Equipment repair, hardware servicing, and office upkeep.',
  },
  'Supplies & Materials': {
    name: 'Supplies & Materials',
    taxLineCode: 'Schedule C · Line 22',
    taxLineNumber: '22',
    defaultDeductiblePercent: 100,
    guidance: 'Project materials, packaging, and non-office job supplies.',
  },
  'Taxes & Licenses': {
    name: 'Taxes & Licenses',
    taxLineCode: 'Schedule C · Line 23',
    taxLineNumber: '23',
    defaultDeductiblePercent: 100,
    guidance: 'City business licenses, state filings, and regulatory permits.',
  },
  'Travel & Lodging': {
    name: 'Travel & Lodging',
    taxLineCode: 'Schedule C · Line 24a',
    taxLineNumber: '24a',
    defaultDeductiblePercent: 100,
    guidance: 'Out-of-town airfare, rail, and hotel lodging (split hotel meals/incidentals separately).',
  },
  'Business Meals': {
    name: 'Business Meals',
    taxLineCode: 'Schedule C · Line 24b',
    taxLineNumber: '24b',
    defaultDeductiblePercent: 50,
    guidance: 'Qualifying client or travel meals (50% deductible; requires attendees & purpose).',
  },
  'Wages & Payroll': {
    name: 'Wages & Payroll',
    taxLineCode: 'Schedule C · Line 26',
    taxLineNumber: '26',
    defaultDeductiblePercent: 100,
    guidance: 'W-2 employee wages and payroll salaries.',
  },
  'Software & Cloud': {
    name: 'Software & Cloud',
    taxLineCode: 'Schedule C · Part V / Line 27b',
    taxLineNumber: '27b',
    defaultDeductiblePercent: 100,
    guidance: 'SaaS subscriptions, cloud hosting, domains, and productivity apps.',
  },
  'Local Rides & Transit': {
    name: 'Local Rides & Transit',
    taxLineCode: 'Schedule C · Part V / Line 27b',
    taxLineNumber: '27b',
    defaultDeductiblePercent: 100,
    guidance: 'Local Uber/Lyft rides, taxis, subway fares, and work transit.',
  },
  'Education & Training': {
    name: 'Education & Training',
    taxLineCode: 'Schedule C · Part V / Line 27b',
    taxLineNumber: '27b',
    defaultDeductiblePercent: 100,
    guidance: 'Workshops, industry conferences, and skill-maintaining courses.',
  },
  'Other Business Expense': {
    name: 'Other Business Expense',
    taxLineCode: 'Schedule C · Part V / Line 27b',
    taxLineNumber: '27b',
    defaultDeductiblePercent: 100,
    guidance: 'Bank charges, coworking day passes, and miscellaneous business costs.',
  },
  'Home Office & Utilities': {
    name: 'Home Office & Utilities',
    taxLineCode: 'Schedule C · Line 30',
    taxLineNumber: '30',
    defaultDeductiblePercent: 100,
    guidance: 'Business internet, phone, and home office utilities (apply business-use %).',
  },
  Entertainment: {
    name: 'Entertainment',
    taxLineCode: 'Non-Deductible · 0%',
    taxLineNumber: 'N/A',
    defaultDeductiblePercent: 0,
    guidance: 'Client event tickets, golf, shows, and recreation (0% deductible under IRS rules).',
  },
};

export function normalizeTaxCategory(raw?: string): TaxCategory {
  if (raw && (TAX_CATEGORIES as readonly string[]).includes(raw)) {
    return raw as TaxCategory;
  }
  switch (raw) {
    case 'Meals & Entertainment':
      return 'Business Meals';
    case 'Professional Services':
      return 'Legal & Professional Services';
    case 'Utilities & Internet':
      return 'Home Office & Utilities';
    default:
      return 'Other Business Expense';
  }
}

export function getIrsMileageRateCents(dateIso: string, country?: string): number {
  return getCountryMileageRateCents(dateIso, country);
}

export interface Receipt {
  id: string;
  ownerId: string;
  vendor: string;
  date: string;
  taxYear: number;
  month: number;
  amount: number;
  taxAmount: number;
  tipAmount: number;
  /** True when the printed/written total already includes the tip. */
  tipIncludedInTotal?: boolean;
  currency: string;
  exchangeRate: number;
  homeCurrency: string;
  convertedAmount: number;
  category: TaxCategory;
  deductiblePercent: number;
  deductibleAmount: number;
  businessUsePercent: number;
  status: ReceiptStatus;
  paymentMethod: string;
  receiptNumber: string;
  businessPurpose: string;
  mealAttendees: string;
  contractorName: string;
  equipmentTreatment: EquipmentTreatment;
  inServiceDate: string;
  vehicleCostType?: VehicleCostType;
  notes: string;
  lineItemsSummary: string;
  ocrConfidence: OcrConfidence;
  hasLocalImage: boolean;
  cloudImageUrl: string;
  cloudImagePath: string;
  cloudImageSynced: boolean;
  isSample: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReceiptFormValues {
  vendor: string;
  date: string;
  amount: number;
  taxAmount: number;
  tipAmount?: number;
  tipIncludedInTotal?: boolean;
  currency: string;
  exchangeRate?: number;
  homeCurrency?: string;
  category: TaxCategory;
  deductiblePercent: number;
  businessUsePercent?: number;
  status: ReceiptStatus;
  paymentMethod: string;
  receiptNumber: string;
  businessPurpose?: string;
  mealAttendees?: string;
  contractorName?: string;
  equipmentTreatment?: EquipmentTreatment;
  inServiceDate?: string;
  vehicleCostType?: VehicleCostType;
  notes: string;
  lineItemsSummary: string;
  ocrConfidence: OcrConfidence;
  hasLocalImage: boolean;
  cloudImageUrl?: string;
  cloudImagePath?: string;
  cloudImageSynced?: boolean;
  isSample?: boolean;
}

export interface MileageLogEntry {
  id: string;
  ownerId: string;
  date: string;
  taxYear: number;
  month: number;
  origin: string;
  destination: string;
  purpose: string;
  miles: number;
  businessUsePercent: number;
  rateCentsPerMile: number;
  deductibleAmount: number;
  isSample: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MileageLogFormValues {
  date: string;
  origin: string;
  destination: string;
  purpose: string;
  miles: number;
  businessUsePercent: number;
  isSample?: boolean;
}

export type PlanTier = 'starter' | 'solo_pro' | 'business';
export type BillingCycle = 'monthly' | 'annual';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  businessName: string;
  country?: TaxCountryCode;
  defaultTaxRate: number;
  currency: string;
  seededSample: boolean;
  planTier?: PlanTier;
  billingCycle?: BillingCycle;
  ocrScansThisMonth?: number;
  ocrUsageMonth?: string;
  vehicleDeductionMethod?: VehicleDeductionMethod;
  vehicleBusinessUsePercent?: number;
  homeOfficeBusinessUsePercent?: number;
  stripeCustomerId?: string;
  stripeSubscriptionId?: string;
  subscriptionStatus?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MonthlySummary {
  month: number;
  label: string;
  shortLabel: string;
  receiptCount: number;
  grossAmount: number;
  deductibleAmount: number;
  nonDeductibleAmount: number;
  taxPaid: number;
  estimatedSavings: number;
}

export interface CategorySummary {
  category: TaxCategory;
  taxLineCode: string;
  taxLineNumber: string;
  receiptCount: number;
  grossAmount: number;
  deductibleAmount: number;
  estimatedSavings: number;
  shareOfDeductible: number;
}

export const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;

export function sanitizeReceiptPayload(
  ownerId: string,
  form: ReceiptFormValues,
  country?: string
): Omit<Receipt, 'id' | 'createdAt' | 'updatedAt'> {
  const safeDate = DATE_PATTERN.test(form.date)
    ? form.date
    : new Date().toISOString().slice(0, 10);

  const parsedYear = Number(safeDate.slice(0, 4));
  const parsedMonth = Number(safeDate.slice(5, 7));
  const taxYear =
    Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : new Date().getFullYear();
  const month =
    Number.isInteger(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : 1;

  const amount = Math.max(
    0,
    Math.min(10_000_000, Math.round((Number(form.amount) || 0) * 100) / 100)
  );
  const taxAmount = Math.max(
    0,
    Math.min(10_000_000, Math.round((Number(form.taxAmount) || 0) * 100) / 100)
  );
  const tipAmount = Math.max(
    0,
    Math.min(10_000_000, Math.round((Number(form.tipAmount) || 0) * 100) / 100)
  );

  const currency = (form.currency || 'USD').trim().toUpperCase().slice(0, 10) || 'USD';
  const homeCurrency = (form.homeCurrency || 'USD').trim().toUpperCase().slice(0, 10) || 'USD';
  const rawRate = Number(form.exchangeRate);
  const exchangeRate =
    currency === homeCurrency
      ? 1
      : Number.isFinite(rawRate) && rawRate > 0 && rawRate <= 10000
        ? Math.round(rawRate * 10000) / 10000
        : 1;
  // A tip written on after the total was printed is part of what was paid, so it is deductible too.
  const tipIncludedInTotal = form.tipIncludedInTotal !== false;
  const paidAmount = tipIncludedInTotal ? amount : amount + tipAmount;
  const convertedAmount = Math.round(paidAmount * exchangeRate * 100) / 100;

  const category = normalizeTaxCategory(form.category);

  const status: ReceiptStatus = ['verified', 'needs_review', 'non_deductible'].includes(form.status)
    ? form.status
    : 'needs_review';

  const businessUsePercent = Math.max(
    0,
    Math.min(100, Math.round(Number(form.businessUsePercent ?? 100) || 0))
  );

  // Equipment treatment must be legal for the item's cost and selected country's threshold.
  const equipmentTreatment: EquipmentTreatment =
    category === 'Equipment & Hardware'
      ? coerceEquipmentTreatment(form.equipmentTreatment, convertedAmount, country)
      : 'none';

  const countryCfg = getCountryTaxConfig(country);
  let deductiblePercent: number;
  if (status === 'non_deductible' || category === 'Entertainment') {
    deductiblePercent = countryCfg.entertainmentDeductiblePercent;
  } else if (category === 'Equipment & Hardware') {
    deductiblePercent = Math.round(
      businessUsePercent * (equipmentFirstYearPercent(equipmentTreatment, country) / 100)
    );
  } else if (usesBusinessUsePercent(category)) {
    deductiblePercent = businessUsePercent;
  } else {
    deductiblePercent = Math.max(0, Math.min(100, Math.round(Number(form.deductiblePercent) || 0)));
  }

  const deductibleAmount = Math.round(convertedAmount * (deductiblePercent / 100) * 100) / 100;

  const vehicleCostType: VehicleCostType | undefined =
    category === 'Vehicle & Mileage'
      ? form.vehicleCostType === 'parking_tolls' || form.vehicleCostType === 'operating'
        ? form.vehicleCostType
        : guessVehicleCostType(form.vendor || '', form.lineItemsSummary || '', form.notes || '')
      : undefined;

  const ocrConfidence: OcrConfidence = ['high', 'medium', 'low', 'manual'].includes(form.ocrConfidence)
    ? form.ocrConfidence
    : 'manual';

  const inServiceDate =
    form.inServiceDate && DATE_PATTERN.test(form.inServiceDate) ? form.inServiceDate : '';

  const vendor = (form.vendor || 'Unnamed Vendor').trim().slice(0, 140) || 'Unnamed Vendor';
  const businessPurpose = (form.businessPurpose || form.notes || '').trim().slice(0, 300);
  const mealAttendees = (form.mealAttendees || '').trim().slice(0, 240);
  const contractorName =
    category === 'Contract Labor (1099)'
      ? (form.contractorName || vendor).trim().slice(0, 140)
      : (form.contractorName || '').trim().slice(0, 140);

  const cloudImageUrl =
    typeof form.cloudImageUrl === 'string' && /^https:\/\//i.test(form.cloudImageUrl.trim())
      ? form.cloudImageUrl.trim().slice(0, 1200)
      : '';
  const cloudImagePath = (form.cloudImagePath || '').trim().slice(0, 260);

  return {
    ownerId,
    vendor,
    date: safeDate,
    taxYear,
    month,
    amount,
    taxAmount,
    tipAmount,
    tipIncludedInTotal,
    currency,
    exchangeRate,
    homeCurrency,
    convertedAmount,
    category,
    deductiblePercent,
    deductibleAmount,
    businessUsePercent,
    status,
    paymentMethod: (form.paymentMethod || '').trim().slice(0, 50),
    receiptNumber: (form.receiptNumber || '').trim().slice(0, 60),
    businessPurpose,
    mealAttendees,
    contractorName,
    equipmentTreatment,
    inServiceDate,
    ...(vehicleCostType ? { vehicleCostType } : {}),
    notes: (form.notes || '').trim().slice(0, 500),
    lineItemsSummary: (form.lineItemsSummary || '').trim().slice(0, 400),
    ocrConfidence,
    hasLocalImage: Boolean(form.hasLocalImage),
    cloudImageUrl,
    cloudImagePath,
    cloudImageSynced: Boolean(form.cloudImageSynced && cloudImageUrl),
    isSample: Boolean(form.isSample),
  };
}

export function sanitizeMileageLogPayload(
  ownerId: string,
  form: MileageLogFormValues,
  country?: string
): Omit<MileageLogEntry, 'id' | 'createdAt' | 'updatedAt'> {
  const safeDate = DATE_PATTERN.test(form.date)
    ? form.date
    : new Date().toISOString().slice(0, 10);
  const parsedYear = Number(safeDate.slice(0, 4));
  const parsedMonth = Number(safeDate.slice(5, 7));
  const taxYear =
    Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : new Date().getFullYear();
  const month =
    Number.isInteger(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : 1;

  const miles = Math.max(0, Math.min(200_000, Math.round((Number(form.miles) || 0) * 10) / 10));
  const businessUsePercent = Math.max(
    0,
    Math.min(100, Math.round(Number(form.businessUsePercent ?? 100) || 0))
  );
  const rateCentsPerMile = getIrsMileageRateCents(safeDate, country);
  const deductibleAmount =
    Math.round(miles * (rateCentsPerMile / 100) * (businessUsePercent / 100) * 100) / 100;

  return {
    ownerId,
    date: safeDate,
    taxYear,
    month,
    origin: (form.origin || '').trim().slice(0, 120) || 'Home Office',
    destination: (form.destination || '').trim().slice(0, 120) || 'Client Site',
    purpose: (form.purpose || '').trim().slice(0, 240) || 'Business travel',
    miles,
    businessUsePercent,
    rateCentsPerMile,
    deductibleAmount,
    isSample: Boolean(form.isSample),
  };
}
